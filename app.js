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
    const groups = el.cross.checked ? [enabled] : enabled.map((p) => [p]);
    let best = null;
    for (const g of groups) {
      const market = A.buildMarket(snapshot.quotes, { fees, enabled: g, assets });
      const cycle = A.bestCycleFrom(market.rates, start, hops);
      if (cycle && (!best || cycle.factor > best.cycle.factor)) best = { market, cycle, group: g };
    }
    // Sans cycle, on affiche quand même le marché fusionné.
    return best || { market: A.buildMarket(snapshot.quotes, { fees, enabled, assets }), cycle: null, group: enabled };
  }

  function compute() {
    if (!snapshot) return;
    const hops = parseInt(el.hops.value, 10);
    el.hopsVal.textContent = hops;
    const start = snapshot.assets.indexOf(el.start.value);
    const amount = parseFloat(el.amount.value) || 0;

    const { market, cycle, group } = findBest(start, hops);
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
      if (!prefs[p.id]) prefs[p.id] = { fee: p.fee, enabled: true };
      const pref = prefs[p.id];
      const row = document.createElement('div');
      row.className = 'plat';
      row.innerHTML = `<label><input type="checkbox" ${pref.enabled ? 'checked' : ''} ${p.ok ? '' : 'disabled'} />
        ${esc(p.name)} <small>${p.ok ? `${p.count} paires` : 'indisponible'}</small></label>
        <input type="number" min="0" max="5" step="0.01" value="${pref.fee}" title="Frais par ordre, en %" />
        ${p.ok ? '' : `<div class="err">${esc(p.error || 'erreur')}${/451/.test(p.error) ? ' : région non autorisée' : ''}</div>`}`;
      const [check, fee] = row.querySelectorAll('input');
      check.addEventListener('change', () => { pref.enabled = check.checked; compute(); });
      fee.addEventListener('input', () => { pref.fee = parseFloat(fee.value) || 0; compute(); });
      el.platforms.appendChild(row);
    }
  }

  function renderStartOptions() {
    const current = el.start.value || 'EUR';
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
  el.auto.addEventListener('change', () => {
    clearInterval(timer);
    if (el.auto.checked) timer = setInterval(refresh, 3000);
  });

  refresh();
})();
