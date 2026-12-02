# Convert — arbitrage de devises

Vous déposez 1 € ; l'application cherche, à l'instant T, une suite de conversions
EUR → … → EUR qui vous rend **plus** que ce que vous avez mis (ex. 1,0012 €).

## Lancer

```bash
node server.js          # Node 18 ou plus, aucune dépendance
```
puis ouvrez http://localhost:3000.

Sans serveur, `index.html` s'ouvre aussi directement, mais seulement en mode simulation.
Tests : `node test.js && node test-monitor.js`.

## Application Android (.apk)

Le dossier `android/` emballe la même interface dans une application Android
(Android 8 ou plus). Le serveur Node n'y est pas nécessaire : le téléphone interroge
lui-même les plateformes et fait tourner la surveillance.

- **Construire** (JDK 17+ et SDK Android, plateforme 35) :
  ```bash
  cd android
  echo "sdk.dir=$HOME/Android/Sdk" > local.properties   # chemin de votre SDK
  ./gradlew assembleRelease
  ```
  L'APK est dans `android/app/build/outputs/apk/release/app-release.apk`.
- **Installer** : copiez l'APK sur le téléphone et ouvrez-le (autorisez
  « installer des applications inconnues »), ou `adb install app-release.apk`.
- **Fonctionnement** : la page web est chargée dans une WebView ; `mobile.js`
  remplace `server.js` (relais natif vers les API des plateformes, réglages et historique
  stockés dans le téléphone, 7 jours de minutes). Un service de premier plan garde la
  surveillance active écran éteint ou application fermée, avec une notification
  permanente et un bouton « Arrêter ». « Activer les alertes » envoie une notification
  Android à chaque nouvelle opportunité.
- **Limites** : la surveillance consomme de la batterie ; certains téléphones (Xiaomi,
  Huawei, Samsung…) arrêtent quand même les applications en arrière-plan : excluez Convert
  de l'optimisation de la batterie. L'APK est signé avec une clé de débogage : pour le
  mettre à jour depuis un autre ordinateur, il faudra désinstaller l'ancienne version
  (l'historique est alors perdu).

## Données réelles : prix achat/vente de plusieurs plateformes

`server.js` interroge en parallèle les API publiques (sans clé) de :

| Plateforme | Paires suivies | Frais par défaut* |
|---|---|---|
| Kraken   | ~45 (EUR, USD, GBP, CHF, CAD, AUD, JPY, USDT, USDC, BTC, ETH) | 0,80 % |
| Coinbase | ~17 | 1,20 % (stablecoins ≈ 0 %) |
| Bitstamp | ~18 | 0,40 % |
| Binance  | toutes celles entre ces devises | 0,10 %, désactivé : plus d'achat/vente en France depuis juillet 2026 |

\* Frais « taker » du palier d'entrée relevés en novembre 2026 : réglez-les selon votre compte dans l'interface.

Pour chaque paire BASE/QUOTE :
- **vendre** BASE se fait au prix acheteur (**bid**) : BASE → QUOTE = `bid × (1 − frais)` ;
- **acheter** BASE se fait au prix vendeur (**ask**) : QUOTE → BASE = `(1 / ask) × (1 − frais)`.

Si plusieurs plateformes proposent la même conversion, le graphe garde la meilleure.
Par défaut un cycle reste sur **une seule plateforme**. L'option « Mélanger les plateformes »
suppose que vous avez déjà des fonds sur chacune : un virement entre plateformes prend
du temps et coûte des frais, ce que l'application ne compte pas.

Plateformes, frais et devises suivies se modifient dans `platforms.js`.

## Surveillance continue

Tant que `node server.js` tourne, le serveur relève les prix toutes les 10 s (réglable),
**même si la page est fermée**, et calcule le meilleur tour avec **vos** frais, de deux façons :

- **une seule plateforme** : le cas réaliste, tout se passe sur un même compte ;
- **plateformes mélangées** : suppose des fonds déjà répartis sur chaque plateforme.

Une **opportunité** est une période continue pendant laquelle un tour rapporte plus que
le seuil choisi, frais déduits. La page affiche :

- le nombre d'opportunités et la part des relevés gagnants ;
- le meilleur gain net jamais vu, et celui de l'instant ;
- un graphique du meilleur gain net minute par minute sur 24 h ;
- l'historique : début, durée, meilleur tour, plateformes, gain sur le montant de référence.

**Alertes** : bouton « Activer les alertes » (notification du navigateur + bip) quand une
opportunité apparaît pendant que la page est ouverte. Le serveur l'écrit aussi dans sa console.

Les réglages du panneau de gauche (frais, plateformes, devise de départ, conversions max) et
ceux du panneau Surveillance sont enregistrés sur le serveur. Toutes les données sont dans
`data/` (ignoré par git) :

- `config.json` : vos réglages ;
- `minutes.jsonl` : par minute, le nombre de relevés et le meilleur gain ;
- `opportunities.jsonl` : une ligne par opportunité terminée.

Supprimez `data/` pour repartir de zéro. Après un changement de frais, les anciennes
opportunités ont été mesurées avec les anciens frais (chacune les garde dans le champ `fees`).

Le serveur n'écoute que sur cet ordinateur (`127.0.0.1`). Pour l'ouvrir au réseau local :
`HOST=0.0.0.0 node server.js` ; n'importe qui sur le réseau pourra alors modifier les réglages.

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
