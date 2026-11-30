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

console.log('OK - tous les tests passent');
