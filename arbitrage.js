/**
 * Moteur d'arbitrage de devises.
 *
 * Le marché est un graphe orienté : chaque devise est un sommet, chaque taux
 * de change r(u→v) est une arête. Un tour EUR → A → B → EUR rapporte
 * r(EUR→A) · r(A→B) · r(B→EUR). On gagne si ce produit est > 1.
 *
 * En posant poids(u→v) = -ln(r(u→v)), un produit > 1 devient une somme < 0 :
 * chercher un gain revient à chercher un cycle de poids négatif, ce que fait
 * l'algorithme de plus court chemin de Bellman-Ford.
 *
 * Fonctionne dans le navigateur (window.Arbitrage) et dans Node (module.exports).
 */
(function (root) {
  'use strict';

  /**
   * Applique les frais/spread à une matrice de taux bruts.
   * rates[i][j] = combien d'unités de j pour 1 unité de i (0 ou NaN = pas d'arête).
   */
  function applyFees(rates, feePct) {
    const k = 1 - feePct / 100;
    return rates.map((row, i) =>
      row.map((r, j) => (i === j || !(r > 0) ? 0 : r * k))
    );
  }

  /**
   * Meilleur cycle partant de `start` et y revenant en au plus `maxHops`
   * conversions. C'est Bellman-Ford « en produit » limité à maxHops itérations :
   * best[k][v] = meilleur montant obtenu sur v en exactement k conversions.
   *
   * Retourne { path: [indices...], factor } avec path[0] = path[fin] = start,
   * ou null si aucun cycle n'existe.
   */
  function bestCycleFrom(rates, start, maxHops) {
    const n = rates.length;
    let best = new Array(n).fill(0);
    best[start] = 1;
    const parents = []; // parents[k][v] = sommet précédent au pas k
    let result = null;

    for (let k = 1; k <= maxHops; k++) {
      const next = new Array(n).fill(0);
      const par = new Array(n).fill(-1);
      for (let u = 0; u < n; u++) {
        if (best[u] <= 0) continue;
        for (let v = 0; v < n; v++) {
          const r = rates[u][v];
          if (!(r > 0)) continue;
          // On ne repasse pas par le départ avant la fin du cycle.
          if (v === start && k < 2) continue;
          if (u === start && k > 1) continue;
          const amount = best[u] * r;
          if (amount > next[v]) {
            next[v] = amount;
            par[v] = u;
          }
        }
      }
      parents.push(par);
      if (k >= 2 && next[start] > 0 && (!result || next[start] > result.factor)) {
        // Reconstruction du chemin en remontant les parents.
        const path = [start];
        let v = start;
        for (let step = k - 1; step >= 0; step--) {
          v = parents[step][v];
          path.push(v);
        }
        path.reverse();
        result = { path, factor: next[start] };
      }
      best = next;
    }
    return result;
  }

  /**
   * Bellman-Ford classique sur -ln(taux) : détecte n'importe quel cycle
   * d'arbitrage (cycle négatif) dans tout le graphe.
   * Retourne { path, factor } ou null.
   */
  function bellmanFordNegativeCycle(rates) {
    const n = rates.length;
    const dist = new Array(n).fill(0); // source virtuelle reliée à tous
    const pred = new Array(n).fill(-1);
    const EPS = 1e-12;
    let updated = -1;

    for (let iter = 0; iter < n; iter++) {
      updated = -1;
      for (let u = 0; u < n; u++) {
        for (let v = 0; v < n; v++) {
          const r = rates[u][v];
          if (!(r > 0)) continue;
          const w = -Math.log(r);
          if (dist[u] + w < dist[v] - EPS) {
            dist[v] = dist[u] + w;
            pred[v] = u;
            updated = v;
          }
        }
      }
      if (updated === -1) return null; // convergé : pas de cycle négatif
    }

    // Une mise à jour à la n-ième itération => cycle négatif. On recule n fois
    // pour être sûr d'être dans le cycle, puis on le parcourt.
    let x = updated;
    for (let i = 0; i < n; i++) x = pred[x];
    const cycle = [x];
    for (let v = pred[x]; v !== x; v = pred[v]) cycle.push(v);
    cycle.push(x);
    cycle.reverse();

    let factor = 1;
    for (let i = 0; i + 1 < cycle.length; i++) factor *= rates[cycle[i]][cycle[i + 1]];
    return { path: cycle, factor };
  }

  /** Détail pas à pas d'un chemin pour un montant de départ. */
  function simulate(rates, path, amount) {
    const steps = [];
    let current = amount;
    for (let i = 0; i + 1 < path.length; i++) {
      const from = path[i], to = path[i + 1];
      const rate = rates[from][to];
      const out = current * rate;
      steps.push({ from, to, rate, amountIn: current, amountOut: out });
      current = out;
    }
    return { steps, final: current, profit: current - amount };
  }

  const api = { applyFees, bestCycleFrom, bellmanFordNegativeCycle, simulate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Arbitrage = api;
})(typeof window !== 'undefined' ? window : globalThis);
