(function () {
  'use strict';
  const A = window.Arbitrage;

  // Simulation : valeur approximative de 1 unité en EUR.
  const REF_EUR = { EUR: 1, USD: 0.92, GBP: 1.17, JPY: 0.0061, CHF: 1.06, CAD: 0.66, AUD: 0.60, CNY: 0.127 };
  const SIM_ASSETS = Object.keys(REF_EUR);

  const $ = (id) => document.getElementById(id);
  const el = { amount: $('amount'), start: $('start'), mode: $('mode'), platforms: $('platforms'),
    cross: $('cross'), hops: $('hops'), hopsVal: $('hopsVal'), auto: $('auto'), run: $('run'),
    status: $('status'), verdict: $('verdict'), steps: $('steps'), graph: $('graph'), matrix: $('matrix') };

  // Données de l'instant T : { assets, quotes, platforms: [{id,name,fee,ok,error,count}] }
  let snapshot = null;
  // Réglages de l'utilisateur par plateforme (conservés d'un rafraîchissement à l'autre).
  const prefs = {};
  let timer = null;

  // --- Sources ---------------------------------------------------------------

  /** Une pseudo-plateforme dont chaque paire est cotée avec un léger décalage
   *  aléatoire (±0,3 %) et un petit écart achat/vente. */
  function simulatedSnapshot() {
    const quotes = [];
    for (let i = 0; i < SIM_ASSETS.length; i++) for (let j = i + 1; j < SIM_ASSETS.length; j++) {
      const b = SIM_ASSETS[i], q = SIM_ASSETS[j];
      const mid = (REF_EUR[b] / REF_EUR[q]) * (1 + (Math.random() - 0.5) * 0.006);
      quotes.push({ platform: 'simulation', base: b, quote: q, bid: mid * 0.9999, ask: mid * 1.0001 });
    }
    return { assets: SIM_ASSETS, quotes,
      platforms: [{ id: 'simulation', name: 'Simulation', short: 'Si', fee: 0.05, ok: true, count: quotes.length }] };
  }

  async function liveSnapshot() {
    const res = await fetch('api/quotes', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function refresh() {
    el.run.disabled = true;
    const time = () => new Date().toLocaleTimeString('fr-FR');
    if (el.mode.value === 'live') {
      el.status.textContent = 'Interrogation des plateformes…';
      try {
        snapshot = await liveSnapshot();
        const ok = snapshot.platforms.filter((p) => p.ok).length;
        el.status.textContent = `${snapshot.quotes.length} cotations de ${ok} plateforme(s) à ${time()}. ` +
          'Chaque plateforme est interrogée à un instant légèrement différent.';
      } catch (e) {
        el.mode.value = 'sim';
        snapshot = simulatedSnapshot();
        el.status.textContent = 'Serveur introuvable : lancez « node server.js » puis ouvrez ' +
          'http://localhost:3000. Simulation affichée en attendant.';
      }
    } else {
      snapshot = simulatedSnapshot();
      el.status.textContent = `Instant T simulé : ${time()}`;
    }
    el.run.disabled = false;
    renderPlatforms();
    renderStartOptions();
    compute();
  }

  // --- Calcul ----------------------------------------------------------------

  function settings() {
    const fees = {}, enabled = [];
    for (const p of snapshot.platforms) {
      const pref = prefs[p.id];
      fees[p.id] = pref.fee;
      if (pref.enabled && p.ok) enabled.push(p.id);
    }
    return { fees, enabled };
  }

  /** Meilleur cycle : tout le marché fusionné, ou plateforme par plateforme. */
  function findBest(start, hops) {
    const { fees, enabled } = settings();
    const assets = snapshot.assets;
    const best = A.bestOpportunity(snapshot.quotes, { assets, fees, enabled, start, hops, cross: el.cross.checked });
    // Sans cycle, on affiche quand même le marché fusionné.
    return best || { market: A.buildMarket(snapshot.quotes, { fees, enabled, assets }), cycle: null, group: enabled };
  }

  function compute() {
    if (!snapshot) return;
    const hops = parseInt(el.hops.value, 10);
    el.hopsVal.textContent = hops;
    const amount = parseFloat(el.amount.value) || 0;

    const { market, cycle, group } = findBest(el.start.value, hops);
    const sim = cycle ? A.simulate(market.rates, cycle.path, amount) : null;
    const profitable = !!cycle && cycle.factor > 1 + 1e-12;
    const path = cycle ? cycle.path : [];

    renderVerdict(market, sim, cycle, profitable, amount, group);
    renderSteps(market, sim);
    renderMatrix(market, path);
    renderGraph(market, path, profitable);
  }

  // --- Affichage -------------------------------------------------------------

  const fmt = (x) => x.toLocaleString('fr-FR', { minimumSignificantDigits: 8, maximumSignificantDigits: 8 });
  const fmtPct = (x) => (x >= 0 ? '+' : '') + x.toLocaleString('fr-FR', { minimumFractionDigits: 4, maximumFractionDigits: 4 }) + ' %';
  const platOf = (id) => snapshot.platforms.find((p) => p.id === id) || { name: id, short: id.slice(0, 2) };
  const platName = (id) => platOf(id).name;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function renderPlatforms() {
    el.platforms.innerHTML = '';
    for (const p of snapshot.platforms) {
      if (!prefs[p.id]) {
        const cfg = monitorCfg || { fees: {}, enabled: {} };
        prefs[p.id] = { fee: cfg.fees[p.id] ?? p.fee, enabled: cfg.enabled[p.id] ?? p.enabledByDefault ?? true };
      }
      const pref = prefs[p.id];
      const row = document.createElement('div');
      row.className = 'plat';
      row.innerHTML = `<label><input type="checkbox" ${pref.enabled ? 'checked' : ''} ${p.ok ? '' : 'disabled'} />
        ${esc(p.name)} <small>${p.ok ? `${p.count} paires` : 'indisponible'}</small></label>
        <input type="number" min="0" max="5" step="0.01" value="${pref.fee}" title="Frais par ordre, en %" />
        ${p.ok ? '' : `<div class="err">${esc(p.error || 'erreur')}${/451/.test(p.error) ? ' : région non autorisée' : ''}</div>`}`;
      const [check, fee] = row.querySelectorAll('input');
      check.addEventListener('change', () => { pref.enabled = check.checked; compute(); saveConfig(); });
      fee.addEventListener('input', () => { pref.fee = parseFloat(fee.value) || 0; compute(); saveConfig(); });
      el.platforms.appendChild(row);
    }
  }

  function renderStartOptions() {
    const current = el.start.value || (monitorCfg && monitorCfg.start) || 'EUR';
    el.start.innerHTML = '';
    snapshot.assets.forEach((a) => el.start.add(new Option(a, a)));
    el.start.value = snapshot.assets.includes(current) ? current : snapshot.assets[0];
  }

  function renderVerdict(market, sim, cycle, profitable, amount, group) {
    const cur = el.start.value;
    if (!sim) { el.verdict.innerHTML = '<span class="loss">Aucun cycle possible avec ces plateformes.</span>'; return; }
    const route = cycle.path.map((i) => market.assets[i]).join(' → ');
    const where = group.length === 1 ? ` · ${esc(platName(group[0]))}` : '';
    const pct = fmtPct((cycle.factor - 1) * 100);
    el.verdict.innerHTML = profitable
      ? `<span class="gain">Gagnant : ${fmt(amount)} ${cur} → ${fmt(sim.final)} ${cur} (${pct})</span><br><span class="muted">${route}${where}</span>`
      : `<span class="loss">Pas d'arbitrage à cet instant.</span><br><span class="muted">Meilleur tour : ${route}${where}, ${fmt(amount)} → ${fmt(sim.final)} ${cur} (${pct})</span>`;
  }

  function renderSteps(market, sim) {
    el.steps.innerHTML = '';
    if (!sim) return;
    const fees = settings().fees;
    for (const s of sim.steps) {
      const inf = market.info[s.from][s.to];
      const order = inf.side === 'sell' ? `vente ${inf.pair} au prix acheteur (bid) ${fmt(inf.price)}`
                                        : `achat ${inf.pair} au prix vendeur (ask) ${fmt(inf.price)}`;
      const li = document.createElement('li');
      li.innerHTML = `${fmt(s.amountIn)} ${market.assets[s.from]} → <b>${fmt(s.amountOut)} ${market.assets[s.to]}</b><br>` +
        `<small>${esc(platName(inf.platform))} : ${order}, frais ${fees[inf.platform].toLocaleString('fr-FR')} %</small>`;
      el.steps.appendChild(li);
    }
  }

  function renderMatrix(market, path) {
    const on = new Set();
    for (let i = 0; i + 1 < path.length; i++) on.add(`${path[i]},${path[i + 1]}`);
    const A_ = market.assets;
    let html = '<tr><th></th>' + A_.map((c) => `<th>${c}</th>`).join('') + '</tr>';
    market.rates.forEach((row, i) => {
      html += `<tr><th>${A_[i]}</th>` + row.map((r, j) => {
        if (i === j) return '<td>—</td>';
        if (!(r > 0)) return '<td class="muted">·</td>';
        const inf = market.info[i][j];
        const name = platName(inf.platform);
        return `<td class="${on.has(`${i},${j}`) ? 'on' : ''}" title="${esc(name)} — ${inf.side === 'sell' ? 'vente' : 'achat'} ${inf.pair}">` +
          `${r.toPrecision(6)}<small>${esc(platOf(inf.platform).short)}</small></td>`;
      }).join('') + '</tr>';
    });
    el.matrix.innerHTML = html;
  }

  function renderGraph(market, path, profitable) {
    const n = market.assets.length, cx = 200, cy = 200, R = 158, r0 = 20;
    const pos = market.assets.map((_, i) => {
      const a = (2 * Math.PI * i) / n - Math.PI / 2;
      return [cx + R * Math.cos(a), cy + R * Math.sin(a)];
    });
    const ns = 'http://www.w3.org/2000/svg';
    const g = el.graph;
    const color = profitable ? 'var(--gain)' : 'var(--loss)';
    g.innerHTML = `<defs><marker id="arr" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M0,0 L10,5 L0,10 z" style="fill:${color}"/></marker></defs>`;
    const add = (tag, attrs, text) => {
      const e = document.createElementNS(ns, tag);
      for (const k in attrs) e.setAttribute(k, attrs[k]);
      if (text != null) e.textContent = text;
      g.appendChild(e);
      return e;
    };
    // Arêtes existantes (au moins une plateforme cote la paire).
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++)
      if (market.rates[i][j] > 0 || market.rates[j][i] > 0)
        add('line', { x1: pos[i][0], y1: pos[i][1], x2: pos[j][0], y2: pos[j][1] });

    const inCycle = new Set(path);
    for (let k = 0; k + 1 < path.length; k++) {
      const [x1, y1] = pos[path[k]], [x2, y2] = pos[path[k + 1]];
      const d = Math.hypot(x2 - x1, y2 - y1), t = (r0 + 2) / d;
      add('line', { class: 'hot', style: `stroke:${color}`, 'marker-end': 'url(#arr)',
        x1: x1 + (x2 - x1) * t, y1: y1 + (y2 - y1) * t, x2: x2 - (x2 - x1) * t, y2: y2 - (y2 - y1) * t });
    }
    pos.forEach(([x, y], i) => {
      add('circle', { cx: x, cy: y, r: r0, class: inCycle.has(i) ? 'on' : '', style: inCycle.has(i) ? `stroke:${color}` : '' });
      add('text', { x, y, style: 'font-size:11px' }, market.assets[i]);
    });
  }

  // --- Événements ------------------------------------------------------------

  el.run.addEventListener('click', refresh);
  el.mode.addEventListener('change', refresh);
  [el.hops, el.amount, el.start, el.cross].forEach((x) => x.addEventListener('input', compute));
  el.cross.addEventListener('change', compute);
  [el.hops, el.start].forEach((x) => x.addEventListener('change', saveConfig));
  el.auto.addEventListener('change', () => {
    clearInterval(timer);
    if (el.auto.checked) timer = setInterval(refresh, 3000);
  });

  // --- Surveillance ----------------------------------------------------------

  const mon = { state: $('monState'), help: $('monHelp'), body: $('monBody'), min: $('monMin'),
    interval: $('monInterval'), amount: $('monAmount'), alerts: $('monAlerts'), kpis: $('monKpis'),
    chart: $('monChart'), tip: $('monTip'), table: $('monTable') };
  let monitorCfg = null;      // réglages enregistrés sur le serveur
  let monData = null;         // dernier état reçu
  let knownOpen = null;       // opportunités en cours déjà signalées
  let saveTimer = null;
  let alertsOn = localStorage.getItem('convert-alerts') === '1';

  async function loadMonitor() {
    try {
      const res = await fetch('api/monitor', { cache: 'no-store' });
      if (!res.ok) throw new Error();
      monData = await res.json();
    } catch (e) {
      monData = null;
      mon.body.hidden = true;
      mon.state.textContent = '';
      mon.help.textContent = 'La surveillance tourne dans le serveur : lancez « node server.js » puis ouvrez http://localhost:3000.';
      return false;
    }
    if (!monitorCfg) {
      monitorCfg = monData.config;
      // Les réglages enregistrés deviennent ceux de la page.
      mon.min.value = monitorCfg.minGainPct;
      mon.interval.value = monitorCfg.intervalSec;
      mon.amount.value = monitorCfg.amount;
      el.hops.value = monitorCfg.hops;
    }
    mon.body.hidden = false;
    renderMonitor();
    notifyNew();
    return true;
  }

  /** Envoie les réglages au serveur (en mode plateformes réelles uniquement). */
  function saveConfig() {
    if (!monitorCfg || el.mode.value !== 'live' || !snapshot) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const fees = {}, enabled = {};
      for (const id in prefs) if (id !== 'simulation') { fees[id] = prefs[id].fee; enabled[id] = prefs[id].enabled; }
      const body = { fees, enabled, start: el.start.value, hops: parseInt(el.hops.value, 10),
        minGainPct: parseFloat(mon.min.value) || 0, intervalSec: parseInt(mon.interval.value, 10) || 10,
        amount: parseFloat(mon.amount.value) || 1000 };
      try {
        const res = await fetch('api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body) });
        if (res.ok) { monitorCfg = await res.json(); mon.state.textContent = 'Réglages enregistrés.'; }
      } catch (e) { mon.state.textContent = 'Réglages non enregistrés : serveur injoignable.'; }
    }, 600);
  }
  [mon.min, mon.interval, mon.amount].forEach((x) => x.addEventListener('change', () => {
    if (el.mode.value !== 'live') { el.mode.value = 'live'; refresh(); }
    saveConfig();
  }));

  const fmtGain = (x) => (x === null || x === undefined ? '—'
    : (x >= 0 ? '+' : '−') + Math.abs(x).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' %');
  const fmtMoney = (x, cur) => x.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + cur;
  const fmtTime = (t) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const fmtDate = (t) => new Date(t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const fmtDur = (s) => (s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} h`);
  const nameOf = (id) => ((monData.last && monData.last.platforms || []).find((p) => p.id === id) || { name: id }).name;

  function renderMonitor() {
    const d = monData, c = d.config, st = d.stats;
    const ago = d.last ? Math.round((Date.now() - d.last.t) / 1000) : null;
    mon.state.textContent = d.lastError ? `Dernier relevé en échec : ${d.lastError}`
      : d.last ? `Actif · dernier relevé il y a ${ago} s · ${st.ticks.toLocaleString('fr-FR')} relevés depuis le ${fmtDate(st.since)}`
      : 'Premier relevé en cours…';
    mon.alerts.textContent = alertsOn ? 'Alertes activées ✓' : 'Activer les alertes';

    const card = (type, title, cls, note) => {
      const wins = type === 'single' ? st.winSingle : st.winCross;
      const opps = type === 'single' ? st.oppSingle : st.oppCross;
      const best = type === 'single' ? st.bestSingle : st.bestCross;
      const now = d.last && d.last[type];
      const open = d.open.filter((o) => o.type === type).length;
      const pct = st.ticks ? (100 * wins / st.ticks) : 0;
      return `<div class="kpi"><h4><i class="sw ${cls}"></i>${title}</h4>
        <div class="big">${opps + open}</div><p>opportunité(s) détectée(s)${open ? ` dont <b>${open} en cours</b>` : ''}</p>
        <p>Relevés gagnants : <b>${wins.toLocaleString('fr-FR')}</b> sur ${st.ticks.toLocaleString('fr-FR')} (${pct.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %)</p>
        <p>Meilleur gain net jamais vu : <b>${fmtGain(best)}</b></p>
        <p>Maintenant : <b>${now ? fmtGain(now.gainPct) : '—'}</b>${now ? ` · ${now.route.join(' → ')}` : ''}</p>
        ${now ? `<p>Soit ${fmtMoney(c.amount, c.start)} → <b>${fmtMoney(c.amount * now.factor, c.start)}</b></p>` : ''}
        <p>${note}</p></div>`;
    };
    mon.kpis.innerHTML =
      card('single', 'Une seule plateforme', 's1', 'Cas réaliste : tout se passe sur un même compte.') +
      card('cross', 'Plateformes mélangées', 's2', 'Suppose des fonds déjà répartis sur chaque plateforme.');
    renderChart();
    renderTable();
  }

  function renderChart() {
    const svg = mon.chart, pts = monData.minutes, thr = monData.config.minGainPct;
    const W = svg.clientWidth || 800, H = 240, m = { l: 56, r: 92, t: 10, b: 24 };
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    if (!pts.length) {
      svg.innerHTML = `<text class="ax" x="${W / 2}" y="${H / 2}" text-anchor="middle">Les premières minutes de relevés apparaîtront ici.</text>`;
      return;
    }
    const t1 = Date.now(), t0 = Math.min(pts[0].t, t1 - 10 * 60e3); // au moins 10 min affichées
    const vals = pts.flatMap((p) => [p.single, p.cross]).filter((v) => v !== null);
    let lo = Math.min(0, thr, ...vals), hi = Math.max(0, thr, ...vals);
    const pad = (hi - lo) * 0.08 || 0.1; lo -= pad; hi += pad;
    const x = (t) => m.l + (t - t0) / (t1 - t0) * (W - m.l - m.r);
    const y = (v) => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
    let html = '';
    // Grille horizontale (5 graduations « rondes »).
    const step = niceStep((hi - lo) / 4);
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      html += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>` +
        `<text class="ax" x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${fmtAxis(v)}</text>`;
    }
    // Axe du temps.
    const span = t1 - t0;
    const tStep = [5, 15, 30, 60, 180].map((mn) => mn * 60e3).find((st) => span / st <= 8) || 180 * 60e3;
    for (let t = Math.ceil(t0 / tStep) * tStep; t <= t1; t += tStep) {
      html += `<text class="ax" x="${x(t)}" y="${H - 6}" text-anchor="middle">${new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</text>`;
    }
    html += `<line class="zero" x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}"/>` +
      `<text class="ax" x="${W - m.r + 6}" y="${y(0) + 4}">0 %</text>`;
    if (thr > 0) html += `<line class="thr" x1="${m.l}" x2="${W - m.r}" y1="${y(thr)}" y2="${y(thr)}"/>` +
      `<text class="ax" x="${W - m.r + 6}" y="${y(thr) + 4}">seuil</text>`;
    // Courbes (coupées quand le serveur a été arrêté plus de 2 minutes).
    for (const [key, cls] of [['single', 'l1'], ['cross', 'l2']]) {
      let d = '', prev = null;
      for (const p of pts) {
        if (p[key] === null) { prev = null; continue; }
        d += `${prev && p.t - prev.t <= 120e3 ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p[key]).toFixed(1)}`;
        prev = p;
      }
      html += `<path class="${cls}" d="${d}"/>`;
    }
    // Étiquettes directes en bout de courbe.
    const last = pts[pts.length - 1];
    const labels = [['single', 'Une plateforme'], ['cross', 'Mélangées']].filter(([k]) => last[k] !== null)
      .map(([k, t]) => ({ y: y(last[k]), t }));
    if (labels.length === 2 && Math.abs(labels[0].y - labels[1].y) < 14) {
      const mid = (labels[0].y + labels[1].y) / 2, up = labels[0].y <= labels[1].y ? 0 : 1;
      labels[up].y = mid - 7; labels[1 - up].y = mid + 7;
    }
    labels.forEach((l) => { html += `<text class="lab" x="${x(last.t) + 6}" y="${l.y + 4}">${l.t}</text>`; });
    html += '<g id="hover"></g><rect id="hit" fill="transparent" x="' + m.l + '" y="0" width="' + (W - m.l - m.r) + '" height="' + H + '"/>';
    svg.innerHTML = html;

    // Survol : ligne verticale + infobulle sur la minute la plus proche.
    const hit = svg.querySelector('#hit'), hover = svg.querySelector('#hover');
    hit.addEventListener('mousemove', (ev) => {
      const r = svg.getBoundingClientRect();
      const px = (ev.clientX - r.left) * (W / r.width);
      const t = t0 + (px - m.l) / (W - m.l - m.r) * (t1 - t0);
      let p = pts[0];
      for (const q of pts) if (Math.abs(q.t - t) < Math.abs(p.t - t)) p = q;
      let h = `<line class="cross" x1="${x(p.t)}" x2="${x(p.t)}" y1="${m.t}" y2="${H - m.b}"/>`;
      if (p.single !== null) h += `<circle class="dot1" r="4.5" cx="${x(p.t)}" cy="${y(p.single)}"/>`;
      if (p.cross !== null) h += `<circle class="dot2" r="4.5" cx="${x(p.t)}" cy="${y(p.cross)}"/>`;
      hover.innerHTML = h;
      mon.tip.hidden = false;
      mon.tip.innerHTML = `<b>${new Date(p.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</b> · ${p.n} relevé(s)<br>` +
        `<i class="sw s1"></i>Une plateforme : <b>${fmtGain(p.single)}</b><br>` +
        `<i class="sw s2"></i>Mélangées : <b>${fmtGain(p.cross)}</b>`;
      const left = x(p.t) / W * r.width;
      mon.tip.style.left = `${Math.min(left + 12, r.width - mon.tip.offsetWidth - 4)}px`;
      mon.tip.style.top = '8px';
    });
    hit.addEventListener('mouseleave', () => { hover.innerHTML = ''; mon.tip.hidden = true; });
  }

  const fmtAxis = (v) => (Math.abs(v) < 1e-9 ? '0' : (v > 0 ? '+' : '−') +
    Math.abs(v).toLocaleString('fr-FR', { maximumFractionDigits: 3 })) + ' %';

  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }

  function renderTable() {
    const d = monData, c = d.config;
    const rows = d.open.map((o) => ({ ...o, live: true })).concat(d.history);
    if (!rows.length) {
      mon.table.innerHTML = `<tr><td class="muted">Aucune pour l'instant : aucun tour n'a dépassé ${fmtGain(c.minGainPct)} net de frais.</td></tr>`;
      return;
    }
    let html = '<tr><th>Début</th><th class="num">Durée</th><th>Type</th><th>Meilleur tour</th><th>Plateformes</th>' +
      `<th class="num">Gain net max</th><th class="num">Sur ${fmtMoney(c.amount, c.start)}</th><th>État</th></tr>`;
    for (const o of rows) {
      const dur = (o.lastSeen - o.firstSeen) / 1000 + c.intervalSec;
      html += `<tr class="${o.live ? 'live' : ''}"><td>${fmtDate(o.firstSeen)}</td>` +
        `<td class="num">~${fmtDur(dur)} <span class="muted">(${o.ticks} relevé${o.ticks > 1 ? 's' : ''})</span></td>` +
        `<td><span class="badge"><i class="sw ${o.type === 'single' ? 's1' : 's2'}"></i> ${o.type === 'single' ? 'une plateforme' : 'mélangées'}</span></td>` +
        `<td>${o.route.join(' → ')}${o.routes && o.routes.length > 1 ? ` <span class="muted">(+${o.routes.length - 1} autre${o.routes.length > 2 ? 's' : ''})</span>` : ''}</td><td>${o.platforms.map((p) => esc(nameOf(p))).join(', ')}</td>` +
        `<td class="num gain">${fmtGain(o.maxGainPct)}</td>` +
        `<td class="num">+${fmtMoney(c.amount * o.maxGainPct / 100, c.start)}</td>` +
        `<td>${o.live ? '<b>en cours</b>' : 'terminée'}</td></tr>`;
    }
    mon.table.innerHTML = html;
  }

  // --- Alertes ---------------------------------------------------------------

  mon.alerts.addEventListener('click', async () => {
    if (alertsOn) { alertsOn = false; }
    else {
      if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
      alertsOn = true;
      beep();
    }
    localStorage.setItem('convert-alerts', alertsOn ? '1' : '0');
    if (monData) renderMonitor();
  });

  function notifyNew() {
    const ids = new Set(monData.open.map((o) => o.id));
    if (knownOpen) {
      const fresh = monData.open.filter((o) => !knownOpen.has(o.id));
      if (fresh.length && alertsOn) {
        const o = fresh.sort((a, b) => b.maxGainPct - a.maxGainPct)[0];
        const c = monData.config;
        const title = `Opportunité ${fmtGain(o.maxGainPct)} (${o.type === 'single' ? 'une plateforme' : 'plateformes mélangées'})`;
        const body = `${o.route.join(' → ')} · ${o.platforms.map(nameOf).join(', ')}\n` +
          `${fmtMoney(c.amount, c.start)} → ${fmtMoney(c.amount * (1 + o.maxGainPct / 100), c.start)}`;
        if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body });
        beep();
      }
    }
    knownOpen = ids;
    document.title = (monData.open.length ? `(${monData.open.length}) ` : '') + 'Convert — arbitrage de devises';
  }

  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; g.gain.value = 0.08;
      o.connect(g); g.connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + 0.18);
    } catch (e) { /* son indisponible */ }
  }

  window.addEventListener('resize', () => monData && renderChart());

  loadMonitor().then((ok) => {
    refresh();
    if (ok) setInterval(loadMonitor, 5000);
  });
})();
