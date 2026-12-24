// Fait tourner chaque jeu donné et vérifie image, son, sauvegarde rapide et vitesse :
//   node test/moteurs.js jeu.gb jeu.gba jeu.nds…   (dossier de sortie : EDNID_SORTIE)
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Moteur, BOUTONS } = require('../renderer/moteur.js');

const DOSSIER = path.join(__dirname, '..', 'moteurs');
function png(image) {
  const { largeur: l, hauteur: h, pixels } = image;
  const brut = Buffer.alloc((l * 4 + 1) * h);
  const src = Buffer.from(pixels.buffer);
  for (let y = 0; y < h; y++) src.copy(brut, y * (l * 4 + 1) + 1, y * l * 4, (y + 1) * l * 4);
  const bloc = (type, d) => {
    const t = Buffer.concat([Buffer.from(type), d]);
    const n = Buffer.alloc(4);
    n.writeUInt32BE(d.length);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(zlib.crc32(t));
    return Buffer.concat([n, t, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(l, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), bloc('IHDR', ihdr), bloc('IDAT', zlib.deflateSync(brut)), bloc('IEND', Buffer.alloc(0))]);
}

async function essayer(fichier) {
  const ext = path.extname(fichier).slice(1).toLowerCase();
  const nom = ext === 'nds' ? 'melonds' : 'mgba';
  const m = await Moteur.creer(nom, require(path.join(DOSSIER, nom + '.js')), fs.readFileSync(path.join(DOSSIER, nom + '.wasm')));
  m.charger(new Uint8Array(fs.readFileSync(fichier)), ext, null);
  const avancer = (n) => { for (let i = 0; i < n; i++) m.avancer(); };
  avancer(180);
  m.boutons = 1 << BOUTONS.start;
  if (ext === 'nds') m.stylet = { x: 0.5, y: 0.5 };
  avancer(8);
  m.boutons = 0;
  m.stylet = null;
  avancer(60);
  const etat = m.lireEtat();
  m.boutons = 1 << BOUTONS.droite;
  m.prendreSon();
  const t = performance.now();
  avancer(300);
  const ms = (performance.now() - t) / 300;
  const son = m.prendreSon();
  const premier = Buffer.from(m.image.pixels.buffer.slice(0));
  if (process.env.EDNID_SORTIE) fs.writeFileSync(path.join(process.env.EDNID_SORTIE, path.basename(fichier) + '.png'), png(m.image));
  m.remettreEtat(etat);
  avancer(300);
  const couleurs = new Set(m.image.pixels).size;
  const pareil = premier.equals(Buffer.from(m.image.pixels.buffer));
  const echantillons = son.reduce((n, s) => n + s.length / 2, 0);
  const attendu = (300 / m.ips) * m.frequence;
  const bruit = son.some((s) => s.some((v) => v));
  console.log(`${path.basename(fichier)} : ${m.image.largeur}×${m.image.hauteur}, ${couleurs} couleurs, ${m.ips.toFixed(2)} i/s, ${ms.toFixed(2)} ms par image, son ${m.frequence} Hz (${Math.round((echantillons / attendu) * 100)} % attendu, ${bruit ? 'audible' : 'silence'}), état ${Math.round(etat.length / 1024)} Ko, reprise identique : ${pareil ? 'oui' : 'NON'}`);
  if (couleurs < 2 || !pareil || Math.abs(echantillons / attendu - 1) > 0.05) process.exitCode = 1;
}
(async () => { for (const f of process.argv.slice(2)) await essayer(f); })();
