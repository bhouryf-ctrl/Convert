(function () {
  'use strict';
  const A = window.Arbitrage;
  const CURRENCIES = ['EUR', 'USD', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'CNY'];
  // Valeur approximative de 1 unité en EUR (base de la simulation).
  const REF_EUR = { EUR: 1, USD: 0.92, GBP: 1.17, JPY: 0.0061, CHF: 1.06, CAD: 0.66, AUD: 0.60, CNY: 0.127 };

  const $ = (id) => document.getElementById(id);
  const el = { amount: $('amount'), start: $('start'), mode: $('mode'), fee: $('fee'), feeVal: $('feeVal'),
    hops: $('hops'), hopsVal: $('hopsVal'), auto: $('auto'), run: $('run'), status: $('status'),
    verdict: $('verdict'), steps: $('steps'), graph: $('graph'), matrix: $('matrix') };

  let rawRates = null; // taux bruts de l'instant T (sans frais)
  let timer = null;

  CURRENCIES.forEach((c) => el.start.add(new Option(c, c)));

  // --- Sources de taux -------------------------------------------------------

  /** Chaque cotation est tirée indépendamment autour de sa valeur « juste »,
   *  comme si chaque paire venait d'un teneur de marché différent. */
  function simulatedRates() {
    const noise = () => 1 + (Math.random() - 0.5) * 0.006; // ±0,3 %
    return CURRENCIES.map((a) => CURRENCIES.map((b) =>
      a === b ? 0 : (REF_EUR[a] / REF_EUR[b]) * noise()));
  }

  async function liveRates() {
    const rows = await Promise.all(CURRENCIES.map(async (base) => {
      const res = await fetch(`https://open.er-api.com/v6/latest/${base}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.result !== 'success') throw new Error('réponse invalide');
      return CURRENCIES.map((q) => (q === base ? 0 : data.rates[q]));
    }));
    return rows;
  }

  // --- Calcul & affichage ----------------------------------------------------

  async function refresh() {
    el.run.disabled = true;
    try {
      if (el.mode.value === 'live') {
        el.status.textContent = 'Chargement des taux réels…';
        rawRates = await liveRates();
        el.status.textContent = `Taux réels chargés à ${new Date().toLocaleTimeString('fr-FR')}`;
      } else {
        rawRates = simulatedRates();
        el.status.textContent = `Instant T simulé : ${new Date().toLocaleTimeString('fr-FR')}`;
      }
    } catch (e) {
      rawRates = simulatedRates();
      el.status.textContent = `Taux réels indisponibles (${e.message}) : simulation utilisée.`;
    }
    el.run.disabled = false;
    compute();
  }

  function compute() {
    if (!rawRates) return;
    const fee = parseFloat(el.fee.value);
    const hops = parseInt(el.hops.value, 10);
    el.feeVal.textContent = `${fee.toFixed(2)} %`;
    el.hopsVal.textContent = hops;

    const rates = A.applyFees(rawRates, fee);
    const start = CURRENCIES.indexOf(el.start.value);
    const amount = parseFloat(el.amount.value) || 0;
    const cycle = A.bestCycleFrom(rates, start, hops);
    const sim = cycle ? A.simulate(rates, cycle.path, amount) : null;
    const profitable = cycle && cycle.factor > 1 + 1e-12;

    renderVerdict(sim, cycle, profitable, amount);
    renderSteps(sim, profitable);
    renderMatrix(rates, profitable ? cycle.path : []);
    renderGraph(profitable ? cycle.path : []);
  }

  const fmt = (x, d = 6) => x.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });

  function renderVerdict(sim, cycle, profitable, amount) {
    const cur = el.start.value;
    if (!sim) { el.verdict.textContent = 'Aucun cycle possible.'; return; }
    const pct = (cycle.factor - 1) * 100;
    const route = cycle.path.map((i) => CURRENCIES[i]).join(' → ');
    el.verdict.innerHTML = profitable
      ? `<span class="gain">Gagnant : ${fmt(amount, 2)} ${cur} → ${fmt(sim.final)} ${cur} (+${fmt(pct, 4)} %)</span><br><span class="muted">${route}</span>`
      : `<span class="loss">Pas d'arbitrage à cet instant.</span><br><span class="muted">Meilleur cycle : ${route}, ${fmt(amount, 2)} → ${fmt(sim.final)} ${cur} (${fmt(pct, 4)} %)</span>`;
  }

  function renderSteps(sim, profitable) {
    el.steps.innerHTML = '';
    if (!sim || !profitable) return;
    sim.steps.forEach((s) => {
      const li = document.createElement('li');
      li.textContent = `${fmt(s.amountIn)} ${CURRENCIES[s.from]} × ${fmt(s.rate)} = ${fmt(s.amountOut)} ${CURRENCIES[s.to]}`;
      el.steps.appendChild(li);
    });
  }

  function renderMatrix(rates, path) {
    const on = new Set();
    for (let i = 0; i + 1 < path.length; i++) on.add(`${path[i]},${path[i + 1]}`);
    let html = '<tr><th></th>' + CURRENCIES.map((c) => `<th>${c}</th>`).join('') + '</tr>';
    rates.forEach((row, i) => {
      html += `<tr><th>${CURRENCIES[i]}</th>` + row.map((r, j) =>
        `<td class="${on.has(`${i},${j}`) ? 'on' : ''}">${i === j ? '—' : r.toPrecision(6)}</td>`).join('') + '</tr>';
    });
    el.matrix.innerHTML = html;
  }

  function renderGraph(path) {
    const n = CURRENCIES.length, cx = 200, cy = 200, R = 150;
    const pos = CURRENCIES.map((_, i) => {
      const a = (2 * Math.PI * i) / n - Math.PI / 2;
      return [cx + R * Math.cos(a), cy + R * Math.sin(a)];
    });
    const ns = 'http://www.w3.org/2000/svg';
    const g = el.graph;
    g.innerHTML = `<defs><marker id="arr" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M0,0 L10,5 L0,10 z" fill="currentColor" style="color:var(--gain)"/></marker></defs>`;
    const add = (tag, attrs, text) => {
      const e = document.createElementNS(ns, tag);
      for (const k in attrs) e.setAttribute(k, attrs[k]);
      if (text != null) e.textContent = text;
      g.appendChild(e);
      return e;
    };
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++)
      add('line', { x1: pos[i][0], y1: pos[i][1], x2: pos[j][0], y2: pos[j][1] });

    const inCycle = new Set(path);
    for (let k = 0; k + 1 < path.length; k++) {
      const [x1, y1] = pos[path[k]], [x2, y2] = pos[path[k + 1]];
      const d = Math.hypot(x2 - x1, y2 - y1), r = 24 / d;
      add('line', { class: 'hot', 'marker-end': 'url(#arr)',
        x1: x1 + (x2 - x1) * r, y1: y1 + (y2 - y1) * r, x2: x2 - (x2 - x1) * r, y2: y2 - (y2 - y1) * r });
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      add('text', { class: 'n', x: mx + (cy - my) * 0.08, y: my + (mx - cx) * 0.08 }, k + 1);
    }
    pos.forEach(([x, y], i) => {
      add('circle', { cx: x, cy: y, r: 22, class: inCycle.has(i) ? 'on' : '' });
      add('text', { x, y }, CURRENCIES[i]);
    });
  }

  // --- Événements ------------------------------------------------------------

  el.run.addEventListener('click', refresh);
  el.mode.addEventListener('change', refresh);
  [el.fee, el.hops, el.amount, el.start].forEach((x) => x.addEventListener('input', compute));
  el.auto.addEventListener('change', () => {
    clearInterval(timer);
    if (el.auto.checked) timer = setInterval(refresh, 3000);
  });

  refresh();
})();
