// Bibliothèque et sauvegardes, dans le dossier de données du logiciel :
//   bibliotheque.json, reglages.json
//   parties/<jeu>/jeu.sav        sauvegarde de la cartouche
//   parties/<jeu>/auto.etat      là où le jeu s'est arrêté
//   parties/<jeu>/1.etat … 4.etat, avec 1.png … 4.png
//   parties/<jeu>/pochette.png   dernière image du jeu, ou image choisie
//   parties/<jeu>/synchro.json   version en ligne d'où vient la partie (src/synchro.js)
//   *.ancien                     ce que la dernière écriture a remplacé
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('./cartouches');

const EMPLACEMENTS = ['auto', '1', '2', '3', '4'];
const REGLAGES = {
  volume: 80,
  image: 'nette', // nette | lisse
  entier: false, // agrandissement par nombres entiers
  ecransDS: 'auto', // auto | dessus | cote | haut | bas
  reprise: true, // reprendre là où le jeu s'est arrêté
  synchro: true, // partager les sauvegardes entre les appareils du compte
  acceleration: 3,
  tactile: 'auto', // auto | oui | non
  vibrations: true,
  clavier: {},
  manette: {},
};

let base;
let biblio = { dossiers: [], jeux: {} };
let reglages = { ...REGLAGES };

function lireJson(nom, defaut) {
  for (const f of [nom, nom + '.ancien']) {
    try {
      return JSON.parse(fs.readFileSync(path.join(base, f), 'utf8'));
    } catch {
      /* absent ou abîmé */
    }
  }
  return defaut;
}
// Écrit à côté puis remplace : une coupure ne laisse jamais un fichier à moitié écrit
function ecrire(fichier, donnees, garderAncien) {
  fs.writeFileSync(fichier + '.tmp', donnees);
  if (garderAncien && fs.existsSync(fichier)) fs.copyFileSync(fichier, fichier + '.ancien');
  fs.renameSync(fichier + '.tmp', fichier);
}
const garder = () => ecrire(path.join(base, 'bibliotheque.json'), JSON.stringify(biblio), true);

function init(dossier) {
  base = dossier;
  fs.mkdirSync(path.join(base, 'parties'), { recursive: true });
  const b = lireJson('bibliotheque.json', null);
  if (b && b.jeux) biblio = { dossiers: b.dossiers || [], jeux: b.jeux };
  reglages = { ...REGLAGES, ...lireJson('reglages.json', {}) };
}

/* ---------------------------------- Jeux ---------------------------------- */
function jeu(id) {
  const j = Object.prototype.hasOwnProperty.call(biblio.jeux, id) ? biblio.jeux[id] : null;
  if (!j) throw new Error("Ce jeu n'est plus dans la bibliothèque.");
  return j;
}
function dossierDe(id) {
  jeu(id);
  const d = path.join(base, 'parties', id);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
const dateDe = (f) => {
  const s = fs.statSync(f, { throwIfNoEntry: false });
  return s ? s.mtimeMs : 0;
};

function fiche(j) {
  const d = path.join(base, 'parties', j.id);
  return { ...j, pochette: dateDe(path.join(d, 'pochette.png')), present: fs.existsSync(j.fichier) };
}
const lister = () => ({ dossiers: biblio.dossiers, jeux: Object.values(biblio.jeux).map(fiche) });

// Renvoie { ajoutes, erreurs }. copier : garde une copie du jeu (téléphone, où l'accès au fichier peut se perdre)
function ajouter(fichiers, { copier = false } = {}) {
  const connus = new Map(Object.values(biblio.jeux).map((j) => [j.fichier, j]));
  let ajoutes = 0;
  const erreurs = [];
  for (const f of fichiers) {
    try {
      const deja = connus.get(f);
      const s = fs.statSync(f);
      if (deja && deja.date === s.mtimeMs && deja.octets === s.size) continue;
      const r = C.reconnaitre(f);
      const ancien = biblio.jeux[r.id];
      if (ancien && fs.existsSync(ancien.fichier)) continue;
      let fichier = f;
      if (copier) {
        fs.mkdirSync(path.join(base, 'jeux'), { recursive: true });
        fichier = path.join(base, 'jeux', `${r.id}.${C.extension(f)}`);
        fs.copyFileSync(f, fichier);
      }
      biblio.jeux[r.id] = { temps: 0, joue: 0, ajoute: Date.now(), ...ancien, ...r, complet: undefined, titre: (ancien && ancien.titre) || r.titre, fichier, date: s.mtimeMs, octets: s.size };
      ajoutes++;
    } catch (e) {
      erreurs.push(`${path.basename(f)} : ${e.message}`);
    }
  }
  garder();
  return { ajoutes, erreurs };
}
function ajouterDossier(d) {
  if (!biblio.dossiers.includes(d)) biblio.dossiers.push(d);
  return ajouter(C.chercher(d));
}
const actualiser = () => ajouter(biblio.dossiers.flatMap((d) => C.chercher(d)));
function oublierDossier(d) {
  biblio.dossiers = biblio.dossiers.filter((x) => x !== d);
  const dedans = (f) => f.startsWith(d.replace(/[\\/]+$/, '') + path.sep);
  for (const j of Object.values(biblio.jeux)) if (dedans(j.fichier)) delete biblio.jeux[j.id];
  garder();
}
// Les sauvegardes restent sur le disque : le jeu les retrouve si on l'ajoute à nouveau
function retirer(id) {
  const j = jeu(id);
  if (j.fichier.startsWith(path.join(base, 'jeux') + path.sep)) fs.rmSync(j.fichier, { force: true });
  delete biblio.jeux[id];
  garder();
}
function renommer(id, titre) {
  titre = String(titre || '').trim().slice(0, 120);
  if (titre) jeu(id).titre = titre;
  garder();
}
function compter(id, secondes) {
  const j = jeu(id);
  j.temps = (j.temps || 0) + Math.max(0, Math.min(3600, +secondes || 0));
  j.joue = Date.now();
  garder();
}

/* ------------------------------ Partie en cours ------------------------------ */
let enJeu = null; // jeu ouvert à l'écran : sa partie n'est jamais remplacée par la synchronisation
let ouvert = null; // { id, jeu } : évite de relire le .zip à chaque morceau
const repriseValable = (id) => {
  const d = dossierDe(id);
  const auto = path.join(d, 'auto.etat');
  return fs.existsSync(auto) && dateDe(auto) + 3000 >= dateDe(path.join(d, 'jeu.sav'));
};
function ouvrir(id) {
  const j = jeu(id);
  if (!fs.existsSync(j.fichier)) throw new Error("Le fichier du jeu est introuvable. Il a peut-être été déplacé.");
  const d = dossierDe(id);
  ouvert = { id, jeu: C.ouvrir(j.fichier) };
  const sav = path.join(d, 'jeu.sav');
  return {
    taille: ouvert.jeu.taille,
    ext: j.console === 'gbc' ? 'gbc' : ouvert.jeu.ext,
    sauvegarde: fs.existsSync(sav) ? fs.readFileSync(sav) : null,
    // Une sauvegarde plus récente (importée, par exemple) l'emporte sur la reprise automatique
    reprise: reglages.reprise && repriseValable(id),
  };
}
function morceau(id, debut, n) {
  if (!ouvert || ouvert.id !== id) ouvrir(id);
  return ouvert.jeu.lire(debut, n);
}
const fermer = () => { ouvert = null; };
// Empreinte du fichier entier (id n'en lit que le début et la fin), calculée une fois par jeu
async function completer(id) {
  const j = jeu(id);
  if (!j.complet) {
    const { fichier, date } = j;
    const e = await C.empreinteComplete(fichier);
    if (biblio.jeux[id] !== j || j.date !== date) return completer(id); // fichier changé entre-temps
    j.complet = e;
    garder();
  }
  return j.complet;
}

function ecrireSauvegarde(id, donnees) {
  if (!donnees || !donnees.length) return;
  ecrire(path.join(dossierDe(id), 'jeu.sav'), Buffer.from(donnees), true);
}
const lireSauvegarde = (id) => {
  const f = path.join(dossierDe(id), 'jeu.sav');
  return fs.existsSync(f) ? fs.readFileSync(f) : null;
};
function importerSauvegarde(id, fichier) {
  let d = fs.readFileSync(fichier);
  // .dsv de DeSmuME : la sauvegarde, suivie de 122 octets propres à ce logiciel
  if (d.length > 122 && d.toString('latin1', d.length - 16) === '|-DESMUME SAVE-|') d = d.subarray(0, d.length - 122);
  if (!d.length || d.length > 40 * 1024 * 1024) throw new Error("Ce fichier n'est pas une sauvegarde de jeu.");
  ecrireSauvegarde(id, d);
  fs.rmSync(path.join(dossierDe(id), 'auto.etat'), { force: true });
}

function emplacement(n) {
  n = String(n);
  if (!EMPLACEMENTS.includes(n)) throw new Error('Emplacement inconnu.');
  return n;
}
const octetsPng = (url) => (/^data:image\/png;base64,/.test(url || '') ? Buffer.from(url.split(',')[1], 'base64') : null);
function ecrireEtat(id, n, donnees, vignette) {
  n = emplacement(n);
  const d = dossierDe(id);
  ecrire(path.join(d, n + '.etat'), Buffer.from(donnees));
  const png = octetsPng(vignette);
  if (!png) return;
  if (n !== 'auto') ecrire(path.join(d, n + '.png'), png);
  else if (!jeu(id).pochetteChoisie) ecrire(path.join(d, 'pochette.png'), png);
}
const lireEtat = (id, n) => {
  const f = path.join(dossierDe(id), emplacement(n) + '.etat');
  return fs.existsSync(f) ? fs.readFileSync(f) : null;
};
const enUrl = (f) => (fs.existsSync(f) ? 'data:image/png;base64,' + fs.readFileSync(f).toString('base64') : '');
function etats(id) {
  const d = dossierDe(id);
  return EMPLACEMENTS.slice(1).map((n) => ({ n, date: dateDe(path.join(d, n + '.etat')), image: enUrl(path.join(d, n + '.png')) }));
}
const pochette = (id) => enUrl(path.join(dossierDe(id), 'pochette.png'));
function choisirPochette(id, url) {
  const j = jeu(id);
  const png = octetsPng(url);
  j.pochetteChoisie = !!png;
  if (png) ecrire(path.join(dossierDe(id), 'pochette.png'), png);
  else fs.rmSync(path.join(dossierDe(id), 'pochette.png'), { force: true });
  garder();
}

/* ----------------------------- Partie à synchroniser ----------------------------- */
const FICHIERS = ['jeu.sav', 'auto.etat'];
// Change dès que la sauvegarde ou la reprise change ; vide s'il n'y a rien
function datesPartie(id) {
  const s = FICHIERS.map((n) => fs.statSync(path.join(dossierDe(id), n), { throwIfNoEntry: false }));
  return s.some(Boolean) ? s.map((x) => (x ? `${Math.round(x.mtimeMs)}/${x.size}` : '-')).join(' ') : '';
}
function lirePartie(id) {
  const lire = (n) => {
    const f = path.join(dossierDe(id), n);
    return fs.existsSync(f) ? fs.readFileSync(f) : null;
  };
  const [sav, auto] = FICHIERS.map((n) => path.join(dossierDe(id), n));
  return { sav: lire('jeu.sav'), etat: repriseValable(id) ? lire('auto.etat') : null, image: jeu(id).pochetteChoisie ? null : lire('pochette.png'), date: Math.max(dateDe(sav), dateDe(auto)) };
}
function poserPartie(id, { sav, etat, image }) {
  const poser = (n, d) => {
    const f = path.join(dossierDe(id), n);
    if (d) ecrire(f, d, true);
    else if (fs.existsSync(f)) fs.renameSync(f, f + '.ancien');
  };
  poser('jeu.sav', sav);
  poser('auto.etat', etat);
  if (image && !jeu(id).pochetteChoisie) ecrire(path.join(dossierDe(id), 'pochette.png'), image);
}
function synchro(id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dossierDe(id), 'synchro.json'), 'utf8'));
  } catch {
    return null; // jamais synchronisé
  }
}
const noterSynchro = (id, memo) => ecrire(path.join(dossierDe(id), 'synchro.json'), JSON.stringify(memo));

/* --------------------------------- Réglages --------------------------------- */
function regler(patch) {
  for (const k of Object.keys(REGLAGES)) if (patch && Object.prototype.hasOwnProperty.call(patch, k)) reglages[k] = patch[k];
  ecrire(path.join(base, 'reglages.json'), JSON.stringify(reglages), true);
  return reglages;
}

module.exports = {
  init, lister, jeu, ajouter, ajouterDossier, actualiser, oublierDossier, retirer, renommer, compter,
  ouvrir, morceau, fermer, ecrireSauvegarde, lireSauvegarde, importerSauvegarde, ecrireEtat, lireEtat, etats, pochette, choisirPochette,
  datesPartie, lirePartie, poserPartie, synchro, noterSynchro, completer,
  regler, get reglages() { return reglages; }, get enJeu() { return enJeu; }, set enJeu(id) { enJeu = id; },
};
