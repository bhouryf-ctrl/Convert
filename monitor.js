/**
 * Surveillance continue des opportunités d'arbitrage.
 *
 * À chaque relevé (toutes les `intervalSec` secondes) :
 *  - on récupère les cotations de toutes les plateformes ;
 *  - on calcule le meilleur tour depuis la devise de départ, avec VOS frais,
 *    de deux façons : sur une seule plateforme (réaliste) et en mélangeant
 *    les plateformes (suppose des fonds déjà présents sur chacune) ;
 *  - une « opportunité » est une période continue pendant laquelle au moins un
 *    tour rapporte plus que le seuil, frais déduits. Le meilleur tour change
 *    souvent d'un relevé à l'autre ; on garde celui qui a le plus rapporté.
 *    On mesure ainsi combien de temps dure une fenêtre de gain.
 *
 * Stockage : sous Node, dossier data/ (fileStorage) ; dans l'application
 * Android, le stockage de la page (voir mobile.js). Trois entrées :
 *  - config          vos réglages (frais, seuil, intervalle…)
 *  - minutes         une ligne par minute : nombre de relevés, meilleur gain
 *  - opportunities   une ligne par opportunité terminée
 *
 * Fonctionne dans Node (module.exports) et dans une page (window.ConvertMonitor).
 */
(function (root) {
'use strict';
const isNode = typeof module !== 'undefined' && module.exports;
const A = isNode ? require('./arbitrage.js') : root.Arbitrage;
const { ASSETS, PLATFORMS } = isNode ? require('./platforms.js') : root.Platforms;

/** Stockage dans des fichiers (Node). */
function fileStorage(dataDir) {
  const fs = require('fs');
  const path = require('path');
  fs.mkdirSync(dataDir, { recursive: true });
  const file = (name) => path.join(dataDir, name === 'config' ? 'config.json' : `${name}.jsonl`);
  return {
    readConfig: () => JSON.parse(fs.readFileSync(file('config'), 'utf8')),
    writeConfig: (c) => fs.writeFileSync(file('config'), JSON.stringify(c, null, 2)),
    readLines(name) {
      try {
        return fs.readFileSync(file(name), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
      } catch (e) {
        return [];
      }
    },
    appendLine: (name, obj) => fs.appendFile(file(name), JSON.stringify(obj) + '\n', () => {}),
  };
}

const TYPES = ['single', 'cross'];
const DEFAULTS = {
  start: 'EUR',
  hops: 4,
  amount: 1000,       // montant de référence pour exprimer les gains en €
  minGainPct: 0,      // seuil : gain net minimal pour compter une opportunité
  intervalSec: 10,
  fees: Object.fromEntries(Object.entries(PLATFORMS).map(([id, p]) => [id, p.fee])),
  enabled: Object.fromEntries(Object.entries(PLATFORMS).map(([id, p]) => [id, p.enabled])),
};

class Monitor {
  constructor({ dataDir, storage, fetchQuotes, onOpportunity }) {
    this.store = storage || fileStorage(dataDir);
    this.fetchQuotes = fetchQuotes;
    this.onOpportunity = onOpportunity || null;   // appelé à l'ouverture d'une opportunité
    this.config = { ...DEFAULTS };
    try {
      this.config = this.validate(this.store.readConfig(), DEFAULTS);
    } catch (e) { /* première exécution */ }

    this.minutes = this.store.readLines('minutes');        // historique par minute
    this.history = this.store.readLines('opportunities');  // opportunités terminées
    this.bucket = null;                             // minute en cours
    this.open = new Map();                          // opportunités en cours, par clé
    this.last = null;                               // dernier relevé
    this.startedAt = Date.now();
    this.lastError = null;
    this.timer = null;
    this.lastTickAt = 0;                            // début du dernier relevé
    this.busy = false;                              // relevé en cours
  }

  /** Fusionne et contrôle une configuration reçue (rejette les valeurs absurdes). */
  validate(input, base = this.config) {
    const c = { ...base, fees: { ...base.fees }, enabled: { ...base.enabled } };
    const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : undefined);
    if (ASSETS.includes(input.start)) c.start = input.start;
    if (num(input.hops, 2, 6) !== undefined) c.hops = Math.round(input.hops);
    if (num(input.amount, 0.01, 1e9) !== undefined) c.amount = input.amount;
    if (num(input.minGainPct, 0, 10) !== undefined) c.minGainPct = input.minGainPct;
    if (num(input.intervalSec, 5, 3600) !== undefined) c.intervalSec = Math.round(input.intervalSec);
    for (const id of Object.keys(PLATFORMS)) {
      if (input.fees && num(input.fees[id], 0, 5) !== undefined) c.fees[id] = input.fees[id];
      if (input.enabled && typeof input.enabled[id] === 'boolean') c.enabled[id] = input.enabled[id];
    }
    return c;
  }

  setConfig(input) {
    this.config = this.validate(input || {});
    this.store.writeConfig(this.config);
    // Les réglages changent la définition d'une opportunité : on clôt celles en cours.
    this.closeAll(Date.now());
    return this.config;
  }

  start() {
    const loop = async () => {
      await this.tick();
      this.timer = setTimeout(loop, this.config.intervalSec * 1000);
    };
    loop();
  }

  /** Relevé si le dernier date d'au moins un intervalle (réveil par l'application Android). */
  async tickIfDue() {
    if (this.busy || Date.now() - this.lastTickAt < this.config.intervalSec * 1000 - 500) return false;
    await this.tick();
    return true;
  }

  async tick() {
    const t = Date.now();
    this.lastTickAt = t;
    this.busy = true;
    let snap;
    try {
      snap = await this.fetchQuotes();
    } catch (e) {
      this.lastError = e.message;
      return;
    } finally {
      this.busy = false;
    }
    this.lastError = null;
    const c = this.config;
    const enabled = snap.platforms.filter((p) => p.ok && c.enabled[p.id] !== false).map((p) => p.id);
    const result = { t, platforms: snap.platforms };
    const seen = new Set();

    for (const type of TYPES) {
      const best = A.describe(A.bestOpportunity(snap.quotes, {
        assets: snap.assets, fees: c.fees, enabled, start: c.start, hops: c.hops, cross: type === 'cross' }));
      result[type] = best;
      if (best && best.gainPct > 0 && best.gainPct >= c.minGainPct) {
        const key = type;
        seen.add(key);
        const o = this.open.get(key);
        if (o) {
          o.lastSeen = t; o.ticks++;
          o.routes = [...new Set([...o.routes, best.route.join('>')])];
          if (best.gainPct > o.maxGainPct) {
            Object.assign(o, { maxGainPct: best.gainPct, route: best.route, platforms: best.platforms, legs: best.legs });
          }
        } else {
          this.open.set(key, { id: `${t}-${this.open.size}-${type}`, type, route: best.route,
            platforms: best.platforms, legs: best.legs, routes: [best.route.join('>')], firstSeen: t, lastSeen: t, ticks: 1,
            maxGainPct: best.gainPct, start: c.start, fees: { ...c.fees } });
          if (this.onOpportunity) this.onOpportunity(this.open.get(key), c);
          console.log(`[${new Date(t).toLocaleTimeString('fr-FR')}] Opportunité ${type === 'single' ? 'une plateforme' : 'mélangée'} : ` +
            `+${best.gainPct.toFixed(4)} % ${best.route.join(' → ')} (${best.platforms.join(', ')})`);
        }
      }
    }
    // Les opportunités absentes de ce relevé sont terminées.
    for (const [key, o] of this.open) if (!seen.has(key)) this.close(key, o);
    this.record(t, result);
    this.last = result;
  }

  close(key, o) {
    this.open.delete(key);
    this.history.push(o);
    this.store.appendLine('opportunities', o);
  }

  closeAll() {
    for (const [key, o] of this.open) this.close(key, o);
  }

  /** Agrège les relevés par minute (meilleur gain et nombre de relevés gagnants). */
  record(t, result) {
    const m = Math.floor(t / 60000) * 60000;
    if (this.bucket && this.bucket.t !== m) {
      this.minutes.push(this.bucket);
      this.store.appendLine('minutes', this.bucket);
      this.bucket = null;
    }
    if (!this.bucket) this.bucket = { t: m, n: 0, single: null, cross: null, winSingle: 0, winCross: 0 };
    const b = this.bucket;
    b.n++;
    for (const type of TYPES) {
      const r = result[type];
      if (!r) continue;
      if (b[type] === null || r.gainPct > b[type]) b[type] = r.gainPct;
      if (r.gainPct > 0 && r.gainPct >= this.config.minGainPct) b[type === 'single' ? 'winSingle' : 'winCross']++;
    }
  }

  status() {
    const all = this.bucket ? this.minutes.concat([this.bucket]) : this.minutes;
    const stats = { since: all.length ? all[0].t : this.startedAt, ticks: 0, winSingle: 0, winCross: 0,
      bestSingle: null, bestCross: null };
    for (const b of all) {
      stats.ticks += b.n; stats.winSingle += b.winSingle; stats.winCross += b.winCross;
      if (b.single !== null && (stats.bestSingle === null || b.single > stats.bestSingle)) stats.bestSingle = b.single;
      if (b.cross !== null && (stats.bestCross === null || b.cross > stats.bestCross)) stats.bestCross = b.cross;
    }
    stats.oppSingle = this.history.filter((o) => o.type === 'single').length;
    stats.oppCross = this.history.filter((o) => o.type === 'cross').length;
    const dayAgo = Date.now() - 24 * 3600 * 1000;
    return {
      config: this.config,
      startedAt: this.startedAt,
      lastError: this.lastError,
      last: this.last,
      stats,
      minutes: all.filter((b) => b.t >= dayAgo),
      open: [...this.open.values()],
      history: this.history.slice(-200).reverse(),
    };
  }
}

const api = { Monitor, DEFAULTS, fileStorage };
if (isNode) module.exports = api;
else root.ConvertMonitor = api;
})(typeof window !== 'undefined' ? window : globalThis);
