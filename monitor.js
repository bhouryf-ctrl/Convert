/**
 * Surveillance continue des opportunités d'arbitrage (côté serveur).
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
 * Fichiers (dossier data/) :
 *  - config.json          vos réglages (frais, seuil, intervalle…)
 *  - minutes.jsonl        une ligne par minute : nombre de relevés, meilleur gain
 *  - opportunities.jsonl  une ligne par opportunité terminée
 */
'use strict';
const fs = require('fs');
const path = require('path');
const A = require('./arbitrage.js');
const { ASSETS, PLATFORMS } = require('./platforms.js');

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

const readJsonl = (file) => {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch (e) {
    return [];
  }
};

class Monitor {
  constructor({ dataDir, fetchQuotes }) {
    this.dir = dataDir;
    this.fetchQuotes = fetchQuotes;
    fs.mkdirSync(dataDir, { recursive: true });
    this.files = {
      config: path.join(dataDir, 'config.json'),
      minutes: path.join(dataDir, 'minutes.jsonl'),
      opps: path.join(dataDir, 'opportunities.jsonl'),
    };
    this.config = { ...DEFAULTS };
    try {
      const saved = JSON.parse(fs.readFileSync(this.files.config, 'utf8'));
      this.config = this.validate(saved, DEFAULTS);
    } catch (e) { /* première exécution */ }

    this.minutes = readJsonl(this.files.minutes);   // historique par minute
    this.history = readJsonl(this.files.opps);      // opportunités terminées
    this.bucket = null;                             // minute en cours
    this.open = new Map();                          // opportunités en cours, par clé
    this.last = null;                               // dernier relevé
    this.startedAt = Date.now();
    this.lastError = null;
    this.timer = null;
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
    fs.writeFileSync(this.files.config, JSON.stringify(this.config, null, 2));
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

  async tick() {
    const t = Date.now();
    let snap;
    try {
      snap = await this.fetchQuotes();
    } catch (e) {
      this.lastError = e.message;
      return;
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
    fs.appendFile(this.files.opps, JSON.stringify(o) + '\n', () => {});
  }

  closeAll() {
    for (const [key, o] of this.open) this.close(key, o);
  }

  /** Agrège les relevés par minute (meilleur gain et nombre de relevés gagnants). */
  record(t, result) {
    const m = Math.floor(t / 60000) * 60000;
    if (this.bucket && this.bucket.t !== m) {
      this.minutes.push(this.bucket);
      fs.appendFile(this.files.minutes, JSON.stringify(this.bucket) + '\n', () => {});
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

module.exports = { Monitor, DEFAULTS };
