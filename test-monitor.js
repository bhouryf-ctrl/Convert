// Tests de la surveillance avec des cotations factices : node test-monitor.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Monitor } = require('./monitor.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'convert-'));
const fair = [
  { platform: 'kraken', base: 'EUR', quote: 'USD', bid: 1.0999, ask: 1.1001 },
  { platform: 'kraken', base: 'GBP', quote: 'USD', bid: 1.2999, ask: 1.3001 },
  { platform: 'kraken', base: 'EUR', quote: 'GBP', bid: 0.84607, ask: 0.84623 },
];
// GBP/USD trop haut de 1 % : EUR → GBP → USD → EUR rapporte ~0,97 % avant frais.
const skewed = fair.map((q) => (q.base === 'GBP' ? { ...q, bid: q.bid * 1.01, ask: q.ask * 1.01 } : q));
let current = fair;
const snap = () => ({ assets: ['EUR', 'USD', 'GBP'], quotes: current,
  platforms: [{ id: 'kraken', name: 'Kraken', ok: true, count: 3 }] });

(async () => {
  console.log = () => {}; // silence des alertes console
  const m = new Monitor({ dataDir: dir, fetchQuotes: async () => snap() });
  m.setConfig({ fees: { kraken: 0.1 }, minGainPct: 0.2 });

  await m.tick();
  assert.strictEqual(m.status().open.length, 0, 'marché cohérent : rien');

  current = skewed;
  await m.tick();
  await m.tick();
  let st = m.status();
  assert.strictEqual(st.open.length, 2, 'une opportunité par type (une plateforme et mélangée)');
  const o = st.open.find((x) => x.type === 'single');
  assert.deepStrictEqual(o.route, ['EUR', 'GBP', 'USD', 'EUR']);
  assert.strictEqual(o.ticks, 2, 'la même opportunité est suivie sur 2 relevés');
  assert.ok(o.maxGainPct > 0.6 && o.maxGainPct < 0.7, `gain net ~0,67 % (${o.maxGainPct})`);

  current = fair;
  await m.tick();
  st = m.status();
  assert.strictEqual(st.open.length, 0, 'disparue : clôturée');
  assert.strictEqual(st.history.length, 2);
  assert.strictEqual(st.stats.ticks, 4);
  assert.strictEqual(st.stats.winSingle, 2);
  assert.ok(st.stats.bestSingle > 0.6);

  // Seuil au-dessus du gain : plus d'opportunité comptée.
  m.setConfig({ minGainPct: 1 });
  current = skewed;
  await m.tick();
  assert.strictEqual(m.status().open.length, 0);

  // Valeurs absurdes refusées.
  const c = m.setConfig({ hops: 99, intervalSec: 1, fees: { kraken: -3 }, start: 'XXX' });
  assert.strictEqual(c.hops, 4); assert.strictEqual(c.intervalSec, 10);
  assert.strictEqual(c.fees.kraken, 0.1); assert.strictEqual(c.start, 'EUR');

  // Persistance : les opportunités et réglages sont relus au redémarrage.
  await new Promise((r) => setTimeout(r, 50));
  const m2 = new Monitor({ dataDir: dir, fetchQuotes: async () => snap() });
  assert.strictEqual(m2.status().history.length, 2);
  assert.strictEqual(m2.config.minGainPct, 1);

  fs.rmSync(dir, { recursive: true });
  process.stdout.write('OK - tests de surveillance passent\n');
})().catch((e) => { process.stdout.write(String(e.stack) + '\n'); process.exit(1); });
