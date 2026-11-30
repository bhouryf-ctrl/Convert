// Tests du moteur : node test.js
const assert = require('assert');
const A = require('./arbitrage.js');

// 0=EUR 1=USD 2=GBP. Marché cohérent : aucun gain possible.
const fair = [
  [0, 1.10, 0.85],
  [1 / 1.10, 0, 0.85 / 1.10],
  [1 / 0.85, 1.10 / 0.85, 0],
];
const c0 = A.bestCycleFrom(fair, 0, 4);
assert.ok(Math.abs(c0.factor - 1) < 1e-9, 'marché cohérent => facteur 1');
assert.strictEqual(A.bellmanFordNegativeCycle(fair), null, 'pas de cycle négatif');

// On rend GBP→USD légèrement trop généreux : EUR→GBP→USD→EUR rapporte.
const skew = fair.map((r) => r.slice());
skew[2][1] *= 1.002;
const c1 = A.bestCycleFrom(skew, 0, 4);
assert.deepStrictEqual(c1.path, [0, 2, 1, 0]);
assert.ok(c1.factor > 1.0019 && c1.factor < 1.0021);
const sim = A.simulate(skew, c1.path, 1);
assert.ok(sim.profit > 0.0019);

const bf = A.bellmanFordNegativeCycle(skew);
assert.ok(bf && bf.factor > 1, 'Bellman-Ford trouve le cycle');

// Avec 0,1 % de frais par conversion (3 conversions ≈ 0,3 %) le gain disparaît.
const withFees = A.applyFees(skew, 0.1);
assert.ok(A.bestCycleFrom(withFees, 0, 4).factor < 1);
assert.strictEqual(A.bellmanFordNegativeCycle(withFees), null);

// --- Graphe à partir de cotations bid/ask de plusieurs plateformes ---
const quotes = [
  { platform: 'p1', base: 'EUR', quote: 'USD', bid: 1.0990, ask: 1.1010 },
  { platform: 'p2', base: 'EUR', quote: 'USD', bid: 1.1000, ask: 1.1020 },
  { platform: 'p1', base: 'GBP', quote: 'USD', bid: 1.2990, ask: 1.3010 },
];
const m = A.buildMarket(quotes, { fees: { p1: 0, p2: 0.1 }, assets: ['EUR', 'USD', 'GBP'] });
// EUR→USD : on vend l'EUR au bid. p2 paie 1,1 mais prend 0,1 % : 1,0989 < 1,0990 → p1 gagne.
assert.strictEqual(m.info[0][1].platform, 'p1');
assert.strictEqual(m.info[0][1].side, 'sell');
assert.ok(Math.abs(m.rates[0][1] - 1.0990) < 1e-12);
// USD→EUR : on achète l'EUR à l'ask, 1/1,1010 chez p1.
assert.ok(Math.abs(m.rates[1][0] - 1 / 1.1010) < 1e-12);
assert.strictEqual(m.info[1][0].side, 'buy');
// Pas de cotation directe EUR↔GBP.
assert.strictEqual(m.rates[0][2], 0);
// Un aller-retour sur une même paire perd toujours l'écart achat/vente.
assert.ok(m.rates[0][1] * m.rates[1][0] < 1);
// Filtre par plateforme.
const only2 = A.buildMarket(quotes, { enabled: ['p2'], assets: ['EUR', 'USD', 'GBP'] });
assert.strictEqual(only2.info[0][1].platform, 'p2');
assert.strictEqual(only2.rates[2][1], 0);

console.log('OK - tous les tests passent');
