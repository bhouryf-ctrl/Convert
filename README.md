# Convert — arbitrage de devises

Vous déposez 1 € ; l'application cherche, à l'instant T, une suite de conversions
EUR → … → EUR qui vous rend **plus** que ce que vous avez mis (ex. 1,0012 €).

## Lancer

```bash
node server.js          # Node 18 ou plus, aucune dépendance
```
puis ouvrez http://localhost:3000.

Sans serveur, `index.html` s'ouvre aussi directement, mais seulement en mode simulation.
Tests du moteur : `node test.js`.

## Données réelles : prix achat/vente de plusieurs plateformes

`server.js` interroge en parallèle les API publiques (sans clé) de :

| Plateforme | Paires suivies | Frais par défaut* |
|---|---|---|
| Kraken   | ~45 (EUR, USD, GBP, CHF, CAD, AUD, JPY, USDT, USDC, BTC, ETH) | 0,40 % |
| Coinbase | ~17 | 0,60 % |
| Bitstamp | ~18 | 0,40 % |
| Binance  | toutes celles entre ces devises (refusé depuis certaines régions, ex. USA) | 0,10 % |

\* Frais « taker » indicatifs du palier d'entrée : réglez-les selon votre compte dans l'interface.

Pour chaque paire BASE/QUOTE :
- **vendre** BASE se fait au prix acheteur (**bid**) : BASE → QUOTE = `bid × (1 − frais)` ;
- **acheter** BASE se fait au prix vendeur (**ask**) : QUOTE → BASE = `(1 / ask) × (1 − frais)`.

Si plusieurs plateformes proposent la même conversion, le graphe garde la meilleure.
Par défaut un cycle reste sur **une seule plateforme**. L'option « Mélanger les plateformes »
suppose que vous avez déjà des fonds sur chacune : un virement entre plateformes prend
du temps et coûte des frais, ce que l'application ne compte pas.

Plateformes, frais et devises suivies se modifient dans `platforms.js`.

## Principe de l'algorithme

- Les devises sont les sommets d'un graphe, les taux de change sont les arêtes.
- Un tour rapporte le **produit** des taux. On gagne si ce produit est > 1.
- Avec le poids `-ln(taux)`, le produit devient une somme : un gain correspond
  à un **cycle de poids négatif**. C'est ce que détecte **Bellman-Ford**
  (l'algorithme de plus court chemin qui tolère les poids négatifs).
- `bestCycleFrom` fait Bellman-Ford limité à N conversions depuis votre devise
  de départ, et renvoie le cycle le plus rentable qui y revient.

## Limites

- Les plateformes ne sont pas interrogées exactement au même instant.
- Seul le meilleur prix du carnet est utilisé : un gros montant épuiserait ce niveau
  et obtiendrait un prix moins bon. Les montants minimums d'ordre sont ignorés.
- Le temps d'exécution des ordres n'est pas modélisé : un écart affiché peut avoir
  disparu avant que vous ayez pu agir.

Outil pédagogique, pas un conseil d'investissement.
