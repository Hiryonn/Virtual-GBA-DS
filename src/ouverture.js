// Jeu à ouvrir, demandé par ROM Library (qui lance ensuite ce logiciel par Ednid Factory).
//   PC et Mac : ROM Library écrit a-ouvrir.json dans le dossier de données du logiciel : { fichier, id, date }
//   Android   : elle passe l'argument --ednid-ouvrir=<id>|<chemin du fichier>
// `id` est l'empreinte du jeu dans ROM Library : la même que dans Virtual GBA / NDS, inconnue des autres.
// Le fichier est effacé dès qu'il est lu : ROM Library sait ainsi que la demande est arrivée.
// Source unique : /mnt/project-files/ednid-roms/ouverture/ouverture.js
'use strict';
const fs = require('fs');
const path = require('path');

const NOM = 'a-ouvrir.json';
const DUREE = 3 * 60 * 1000; // une demande oubliée n'ouvre pas un jeu des jours plus tard

// Renvoie { fichier, id } ou null. À appeler au démarrage et à chaque « second-instance ».
function prendre(dossier, argv = []) {
  const a = argv.map(String).find((x) => x.startsWith('--ednid-ouvrir='));
  if (a) {
    const [, id, fichier] = /^--ednid-ouvrir=([^|]*)\|(.+)$/s.exec(a) || [];
    return fichier ? { id, fichier } : null;
  }
  const f = path.join(dossier, NOM);
  if (!fs.existsSync(f)) return null;
  let d = null;
  try {
    d = JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    /* demande abîmée */
  }
  fs.rmSync(f, { force: true });
  if (!d || typeof d.fichier !== 'string' || !(Math.abs(Date.now() - d.date) < DUREE)) return null;
  return { id: String(d.id || ''), fichier: d.fichier };
}

module.exports = { NOM, prendre };
