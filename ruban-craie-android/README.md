# Faty Habilleur — application Android

Le site « Faty Habilleur » empaqueté en application Android (WebView).
Tout est embarqué dans l'APK : pages, étoffes, polices (Bodoni Moda, Jost) et three.js pour l'aperçu 3D.
L'application fonctionne donc sans connexion.

- APK prêt à installer : `dist/FatyHabilleur-1.4.apk` (Android 7.0 et plus)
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

## Configurateur 3D

Le moteur 3D (`web3d/src/atelier3d.js`, basé sur three.js) est compilé dans
`app/src/main/assets/www/vendor/atelier3d.js` :

```
cd web3d && npm install && npm run build
```

Style « mannequin invisible » (vêtement seul), plans Silhouette / Buste / Détail / Dos.
`web3d/harness.html` sert à produire des rendus de test.

## Photos des collections

`app/src/main/assets/www/photos/` contient de vraies photos libres de droits (CC0, voir `PHOTOS.md`).
Pour les remplacer par de vraies photos, remplacer ces fichiers (800×1000, JPEG)
ou les téléverser depuis l'espace tailleur de l'application.
