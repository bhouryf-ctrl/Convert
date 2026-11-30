# Convert — arbitrage de devises

Vous déposez 1 € ; l'application cherche, à l'instant T, une suite de conversions
EUR → … → EUR qui vous rend **plus** que ce que vous avez mis (ex. 1,0012 €).

## Lancer

Ouvrez `index.html` dans un navigateur (aucune installation).
Tests du moteur : `node test.js`.

## Principe

- Les devises sont les sommets d'un graphe, les taux de change sont les arêtes.
- Un tour rapporte le **produit** des taux. On gagne si ce produit est > 1.
- Avec le poids `-ln(taux)`, le produit devient une somme : un gain correspond
  à un **cycle de poids négatif**. C'est ce que détecte **Bellman-Ford**
  (l'algorithme de plus court chemin qui tolère les poids négatifs).
- `bestCycleFrom` fait Bellman-Ford limité à N conversions depuis votre devise
  de départ, et renvoie le cycle le plus rentable qui y revient.

## Sources de taux

- **Simulation** : chaque paire est cotée indépendamment avec un bruit de ±0,3 %,
  comme si plusieurs teneurs de marché se contredisaient. Des arbitrages apparaissent.
- **Taux réels** (open.er-api.com) : taux moyens d'une seule source, donc cohérents
  entre eux ; on n'y trouve en pratique aucun arbitrage une fois les frais comptés.

Le curseur « frais / spread » montre à quel point quelques centièmes de pourcent
par conversion suffisent à faire disparaître le gain.
