# Virtual GBA / NDS

L'émulateur d'Ednid Factory : jeux Game Boy, Game Boy Color, Game Boy Advance et Nintendo DS, sur Windows, Mac et Android.

Aucun jeu ni BIOS n'est fourni. Ajoute les copies de tes propres cartouches (`.gb`, `.gbc`, `.gba`, `.nds` ou `.zip`).

- Bibliothèque : fichiers ou dossiers suivis, recherche, temps de jeu, dernière image de chaque jeu
- Reprise automatique là où le jeu s'est arrêté, et 4 sauvegardes rapides par jeu
- Partie partagée entre PC, Mac et téléphone avec le compte Ednid (sauvegarde et reprise exacte) ; si deux appareils ont avancé chacun de leur côté, les deux parties sont gardées et tu choisis
- Sauvegardes de cartouche au format `.sav`, à importer ou exporter
- Clavier, manette et boutons à l'écran ; toutes les touches se changent
- Vitesse accélérée, captures d'écran, écrans DS disposés de cinq façons, stylet à la souris ou au doigt

Pas encore : échanges et combats entre deux consoles, micro de la DS, codes de triche, jeux réservés à la DSi.

## Lancer et construire

`lancer.bat` ouvre le logiciel, `construire-exe.bat` fabrique les `.exe`. Version Android, depuis `ednid-factory` : `node scripts/android-app.js ../Virtual-GBA-DS`.

## Organisation

| Fichier | Rôle |
| --- | --- |
| `src/cartouches.js` | reconnaît les fichiers de jeu, lit les `.zip` et les icônes DS |
| `src/bibliotheque.js` | bibliothèque, réglages et sauvegardes sur le disque |
| `src/synchro.js` | partage des parties en ligne, dans l'espace privé « saves » créé par `supabase/atelier.sql` d'`ednid-factory` |
| `src/ouverture.js` | jeu demandé par ROM Library |
| `renderer/moteur.js` | pilote d'un moteur libretro en WebAssembly |
| `renderer/console.js` | Worker où tourne le jeu ; `son.js` est la sortie audio |
| `renderer/jeu.js`, `commandes.js`, `app.js` | écran de jeu, commandes, bibliothèque et réglages |
| `moteurs/` | mGBA et melonDS compilés par `outils/compiler-moteurs.sh` |

Tests : `npm test`, puis avec tes propres jeux d'essai `node test/moteurs.js`, `node test/sauvegardes.js` `electron test/captures.js` et `node test/deux-appareils.js` (le logiciel ouvert deux fois, avec un faux serveur).

## Licences

Virtual GBA / NDS est distribué sous licence GPL 3 ou ultérieure, parce qu'il contient melonDS. Moteurs : [mGBA](https://github.com/libretro/mgba) (MPL 2.0) et [melonDS](https://github.com/libretro/melonds) (GPL 3), sources aux versions indiquées dans `outils/compiler-moteurs.sh`. Textes complets dans `licences/`.

Game Boy, Game Boy Advance et Nintendo DS sont des marques de Nintendo, qui n'est pas lié à ce logiciel.
