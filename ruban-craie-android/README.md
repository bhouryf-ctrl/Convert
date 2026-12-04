# Faty Habilleur — application Android

Le site « Faty Habilleur » empaqueté en application Android (WebView).
Tout est embarqué dans l'APK : pages, étoffes, polices (Bodoni Moda, Jost, Great Vibes) et les photos de l'aperçu.
L'application fonctionne donc sans connexion.

- APK prêt à installer : `dist/FatyHabilleur-1.7.apk` (Android 7.0 et plus)
- Le site lui-même : `app/src/main/assets/www/index.html`

## Installer sur un téléphone
Copier l'APK sur le téléphone, l'ouvrir, et autoriser « installer des applications inconnues » si Android le demande.

## Recompiler
Prérequis : JDK 17+, SDK Android (platform 35, build-tools 35).

```
echo "sdk.dir=/chemin/vers/android-sdk" > local.properties
./gradlew assembleRelease
```

Pour signer la version release, créer `keystore.properties` (non versionné) :

```
storeFile=/chemin/vers/rubancraie-release.jks
storePassword=...
keyAlias=rubancraie
keyPassword=...
```

Garder ce fichier de clé : il faut la même clé pour publier des mises à jour de l'application.

## Aperçu photo du configurateur

Le configurateur montre une vraie photo du vêtement ; l'étoffe choisie est posée
sur le vêtement photographié, à son échelle réelle, en gardant les plis et la lumière
de la photo (`app/src/main/assets/www/vendor/atelierphoto.js`).

Chaque scène de `app/src/main/assets/www/scenes/` est faite de :
- `<scène>.jpg` : la photo (720×900) ;
- `<scène>.png` : la carte du vêtement (canal R = ombrage, canal A = masque) ;
- `scenes.json` : l'échelle du tissu (pixels par mètre) de chaque scène.

Elles sont fabriquées à partir des photos de `photostudio/src/` :

```
pip install numpy scipy pillow
python3 photostudio/build.py --preview /tmp/masques   # --preview : contrôle visuel des masques
```

Pour changer une photo : remplacer `photostudio/src/<scène>.jpg`, régler sa règle de
sélection dans `photostudio/build.py` (teinte, saturation, valeur du vêtement), relancer.
Vues : « Porté » (photo de la famille choisie) et « Étoffe » (gros plan du tissu).
Les finitions (revers, boutons, poches) ne changent pas la photo : elles sont décrites
dans le récapitulatif.

## Patrons de pantalon (espace tailleur)

Dans l'espace tailleur, le bouton « Patron du pantalon » d'une commande (ou « Nouveau patron
de pantalon ») trace un patron sur mesure : devant, dos et ceinture, valeurs de couture comprises.

- Mesures : tour de taille, tour de bassin, longueur de pantalon, entrejambe ; le tour de cuisse
  sert de contrôle (la fourche est élargie si l'aisance de cuisse est trop faible).
- Options : pinces (0, 1, 2), revers, tour du bas, hauteur de ceinture, valeurs de couture.
- Contrôles affichés : aisances au bassin et à la cuisse, longueurs des coutures de côté et d'entrejambe.
- Impression : PDF vectoriel à l'échelle 1:1, en pages A4 ou A3 à assembler (page de garde avec
  carré de contrôle de 10 cm et plan d'assemblage). Dans l'application, le PDF part directement dans
  la fenêtre d'impression Android (choisir l'imprimante ou « Enregistrer au format PDF »).

Deux modes :
- **Tracé pas à pas** : pour tracer à la main sur papier patron. Chaque pièce (devant, dos, ceinture)
  est découpée en étapes ; chaque étape a son schéma et ses cotes nommées par des lettres (a, b, c…),
  calculées pour le client. Un récapitulatif donne toutes les cotes, et une « fiche de cotes »
  (une page A4 par pièce) s'imprime pour la table de coupe.
- **Patron à imprimer** : le patron complet à l'échelle 1:1, décrit ci-dessus.

Code : `app/src/main/assets/www/vendor/patron.js`. Construction classique de tailleur, à valider
par une toile avant la coupe.

## Photos des collections

`app/src/main/assets/www/photos/` contient de vraies photos libres de droits (CC0, voir `PHOTOS.md`).
Pour les remplacer par de vraies photos, remplacer ces fichiers (800×1000, JPEG)
ou les téléverser depuis l'espace tailleur de l'application.
