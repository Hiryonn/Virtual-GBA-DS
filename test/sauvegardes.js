// Vérifie que la sauvegarde d'une cartouche survit à la fermeture : chaque jeu d'essai
// (test/ n'en contient pas) ajoute 1 à un compteur à chaque démarrage.
//   node test/sauvegardes.js sav.gb sav.gba sav.nds
'use strict';
const fs = require('fs');
const path = require('path');
const { Moteur } = require('../renderer/moteur.js');
(async () => {
  for (const f of process.argv.slice(2)) {
    const ext = path.extname(f).slice(1);
    const nom = ext === 'nds' ? 'melonds' : 'mgba';
    const valeurs = [];
    let sav = null;
    for (let i = 0; i < 3; i++) {
      const m = await Moteur.creer(nom, require(`../moteurs/${nom}.js`), fs.readFileSync(path.join(__dirname, '..', 'moteurs', nom + '.wasm')));
      m.charger(new Uint8Array(fs.readFileSync(f)), ext, sav);
      for (let k = 0; k < 120; k++) m.avancer();
      m.viderSauvegarde();
      sav = m.lireSauvegarde();
      valeurs.push(sav ? `${String.fromCharCode(sav[0])}${sav[1]}` : 'rien');
    }
    const ok = valeurs.join() === 'E1,E2,E3';
    console.log(ok ? 'ok ' : 'NON', path.basename(f), valeurs.join(' '), sav && sav.length);
    if (!ok) process.exitCode = 1;
  }
})();
