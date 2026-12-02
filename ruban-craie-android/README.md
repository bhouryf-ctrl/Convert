# Ruban & Craie — application Android

Le site « Ruban & Craie, tailleur » empaqueté en application Android (WebView).
Tout est embarqué dans l'APK : pages, étoffes, polices (Bodoni Moda, Jost) et three.js pour l'aperçu 3D.
L'application fonctionne donc sans connexion.

- APK prêt à installer : `dist/RubanCraie-1.0.apk` (Android 7.0 et plus)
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
