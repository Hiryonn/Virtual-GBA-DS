// Reconnaît les fichiers de jeu (.gb, .gbc, .gba, .nds, ou un .zip qui en contient un) :
// console, titre, icône DS et empreinte qui relie le jeu à ses sauvegardes.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const CONSOLES = { gb: 'gb', gbc: 'gbc', gba: 'gba', nds: 'ds' };
const ACCEPTES = [...Object.keys(CONSOLES), 'zip'];
const MO = 1024 * 1024;

const extension = (f) => path.extname(f).slice(1).toLowerCase();

function lireMorceau(fichier, debut, n) {
  const fd = fs.openSync(fichier, 'r');
  try {
    const b = Buffer.alloc(n);
    return b.subarray(0, fs.readSync(fd, b, 0, n, debut));
  } finally {
    fs.closeSync(fd);
  }
}

/* ----------------------------------- Zip ----------------------------------- */
// Premier jeu trouvé dans l'archive : { nom, methode, debut, taille, tailleReelle } ou null
function jeuDansZip(fichier) {
  const total = fs.statSync(fichier).size;
  const fin = lireMorceau(fichier, Math.max(0, total - 65557), Math.min(total, 65557));
  const pos = fin.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (pos < 0 || pos + 22 > fin.length) return null;
  const liste = lireMorceau(fichier, fin.readUInt32LE(pos + 16), fin.readUInt32LE(pos + 12));
  for (let p = 0; p + 46 <= liste.length && liste.readUInt32LE(p) === 0x02014b50; ) {
    const longueurNom = liste.readUInt16LE(p + 28);
    const nom = liste.toString('utf8', p + 46, p + 46 + longueurNom);
    const ext = extension(nom);
    if (CONSOLES[ext] && !path.basename(nom).startsWith('.') && !(liste.readUInt16LE(p + 8) & 1)) {
      const entete = lireMorceau(fichier, liste.readUInt32LE(p + 42), 30);
      const debut = liste.readUInt32LE(p + 42) + 30 + entete.readUInt16LE(26) + entete.readUInt16LE(28);
      return { nom: path.basename(nom), methode: liste.readUInt16LE(p + 10), debut, taille: liste.readUInt32LE(p + 20), tailleReelle: liste.readUInt32LE(p + 24) };
    }
    p += 46 + longueurNom + liste.readUInt16LE(p + 30) + liste.readUInt16LE(p + 32);
  }
  return null;
}

function extraire(fichier, z) {
  if (z.tailleReelle > 600 * MO) throw new Error('Ce jeu est trop gros pour être lu dans un .zip.');
  const brut = lireMorceau(fichier, z.debut, z.taille);
  if (z.methode === 0) return brut;
  if (z.methode === 8) return zlib.inflateRawSync(brut);
  throw new Error("Ce .zip utilise une compression inconnue : décompresse-le d'abord.");
}

/* ---------------------------------- Jeux ---------------------------------- */
// Accès au contenu du jeu, qu'il soit dans un .zip ou non
function ouvrir(fichier) {
  if (extension(fichier) !== 'zip') {
    const taille = fs.statSync(fichier).size;
    return { nom: path.basename(fichier), ext: extension(fichier), taille, lire: (d, n) => lireMorceau(fichier, d, Math.max(0, Math.min(n, taille - d))) };
  }
  const z = jeuDansZip(fichier);
  if (!z) throw new Error('Aucun jeu GB, GBC, GBA ou DS dans ce .zip.');
  const contenu = extraire(fichier, z);
  return { nom: z.nom, ext: extension(z.nom), taille: contenu.length, lire: (d, n) => contenu.subarray(d, d + n) };
}

// Le début, la fin et la taille suffisent à distinguer deux jeux sans relire 256 Mo
function empreinte(jeu) {
  const h = crypto.createHash('sha1');
  h.update(jeu.lire(0, MO));
  if (jeu.taille > MO) h.update(jeu.lire(Math.max(MO, jeu.taille - MO), MO));
  h.update(String(jeu.taille));
  return h.digest('hex').slice(0, 20);
}

// Empreinte du jeu entier : elle seule distingue deux versions modifiées dont le début et la fin sont pareils
async function empreinteComplete(fichier) {
  const fin = (hexa) => hexa.slice(0, 20);
  if (extension(fichier) !== 'zip') {
    if (crypto.empreinteFichier) return fin(await crypto.empreinteFichier('SHA-1', fichier)); // Android : lu hors de la page
    const h = crypto.createHash('sha1');
    for await (const d of fs.createReadStream(fichier, { highWaterMark: MO })) h.update(d);
    return fin(h.digest('hex'));
  }
  const jeu = ouvrir(fichier);
  return fin(crypto.createHash('sha1').update(jeu.lire(0, jeu.taille)).digest('hex'));
}

// « Mon Jeu, The (France) (Rev 1) [!].gba » -> « The Mon Jeu »
function titreDuFichier(nom) {
  const t = nom.replace(/\.[^.]+$/, '').replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /^(.*), (The|Le|La|Les|A)( - .*)?$/.exec(t);
  return (m ? `${m[2]} ${m[1]}${m[3] || ''}` : t) || nom;
}

// Bannière d'un jeu DS : titre français et icône 32×32 (RGBA)
function banniereDS(jeu) {
  const debut = jeu.lire(0x68, 4).readUInt32LE(0);
  if (!debut || debut + 0x840 > jeu.taille) return {};
  const b = jeu.lire(debut, 0x840);
  const lignes = b.toString('utf16le', 0x440, 0x540).split('\0')[0].split('\n').map((l) => l.trim()).filter(Boolean);
  const icone = Buffer.alloc(32 * 32 * 4);
  let visible = false;
  for (let i = 0; i < 1024; i++) {
    const tuile = i >> 6;
    const x = (tuile & 3) * 8 + (i & 7);
    const y = (tuile >> 2) * 8 + ((i >> 3) & 7);
    const n = (b[0x20 + (i >> 1)] >> (i & 1 ? 4 : 0)) & 15;
    if (!n) continue;
    visible = true;
    const c = b.readUInt16LE(0x220 + n * 2);
    icone.set([(c & 31) << 3, ((c >> 5) & 31) << 3, ((c >> 10) & 31) << 3, 255], (y * 32 + x) * 4);
  }
  // Dernière ligne : l'éditeur
  return { titre: (lignes.length > 1 ? lignes.slice(0, -1) : lignes).join(' '), icone: visible ? icone.toString('base64') : null };
}

function reconnaitre(fichier) {
  const jeu = ouvrir(fichier);
  const c = CONSOLES[jeu.ext];
  if (!c) throw new Error("Ce fichier n'est pas un jeu GB, GBC, GBA ou DS.");
  if (jeu.taille < (c === 'gba' ? 0xc0 : c === 'ds' ? 0x200 : 0x150)) throw new Error('Ce fichier est vide ou abîmé.');
  const fiche = { id: empreinte(jeu), console: c, ext: jeu.ext, titre: titreDuFichier(jeu.nom), taille: jeu.taille };
  if (c === 'gb' && jeu.lire(0x143, 1)[0] & 0x80) fiche.console = 'gbc'; // jeu couleur rangé en .gb
  if (c === 'ds') {
    if (jeu.lire(0x12, 1)[0] === 3) throw new Error('Ce jeu est réservé à la DSi, il ne marche pas sur DS.');
    const b = banniereDS(jeu);
    if (b.icone) fiche.icone = b.icone;
    // Nom de fichier peu parlant (« 1234.nds ») : titre écrit dans le jeu
    if (b.titre && !/\p{L}{3}/u.test(fiche.titre)) fiche.titre = b.titre;
  }
  return fiche;
}

function chercher(dossier, profondeur = 5) {
  const trouves = [];
  let liste = [];
  try {
    liste = fs.readdirSync(dossier, { withFileTypes: true });
  } catch {
    return trouves;
  }
  for (const f of liste) {
    if (f.name.startsWith('.')) continue;
    const p = path.join(dossier, f.name);
    if (f.isDirectory()) {
      if (profondeur) trouves.push(...chercher(p, profondeur - 1));
    } else if (ACCEPTES.includes(extension(f.name))) trouves.push(p);
  }
  return trouves;
}

module.exports = { ACCEPTES, CONSOLES, ouvrir, empreinteComplete, reconnaitre, chercher, titreDuFichier, extension };
