// Sauvegardes partagées entre les appareils d'un même compte Ednid (Supabase Storage, espace privé « saves »).
//
// Chaque envoi crée un nouveau fichier, jamais remplacé, dont le nom dit de quelle version il part :
//   <compte>/virtual-gba-ds/<jeu>.<date>.<version>.<parents>.<appareil>.<somme>.zip        sauvegarde de la cartouche
//   <compte>/virtual-gba-ds/<jeu>.<date>.<version>.<parents>.<appareil>.<somme>.etat.zip   reprise exacte (plus lourde)
//   <compte>/virtual-gba-ds/<même nom>.ecartee.zip                                          partie non choisie, hors de la suite
// Une version que personne ne continue est une « tête ». Une seule tête : c'est la partie à jour.
// Deux têtes : deux appareils ont avancé chacun de leur côté. Rien n'est écrasé, le joueur choisit.
// <jeu> est l'empreinte du fichier entier : deux versions modifiées d'un même jeu ne se mélangent pas.
'use strict';
const crypto = require('crypto');
const Zip = require('./petit-zip');

const ESPACE = 'virtual-gba-ds';
const VERSIONS = 5; // gardées par jeu, en plus des têtes
const REPRISES = 2; // reprises exactes gardées par jeu, en plus des têtes
const ECARTEES = 3; // parties non choisies gardées par jeu
const DUREE_ECARTEES = 30 * 86400000;
const REPRISES_EN_TOUT = 20; // par compte : l'espace en ligne est partagé par tous les logiciels Ednid
const NOM = /^([0-9a-f]{20})\.(\d+)\.([0-9a-f]{8})\.([0-9a-f-]+)\.(pc|mac|telephone)\.([0-9a-f]{12})(\.etat|\.ecartee)?\.zip$/;

let B; // bibliotheque.js
let donnerCompte;
let empreinteMoteur;
let appareil;
let prevenir = () => {};
let bilan = { etat: 'attente', date: 0, erreur: '', conflits: [] };

function init(o) {
  ({ bibliotheque: B, compte: donnerCompte, moteur: empreinteMoteur, appareil } = o);
  if (o.prevenir) prevenir = o.prevenir;
}
function noter(patch) {
  bilan = { ...bilan, ...patch };
  prevenir(bilan);
}

/* ------------------------------------- En ligne ------------------------------------- */
class HorsLigne extends Error {}

async function connexion() {
  const a = await donnerCompte();
  if (!a || !a.signedIn || !a.user || !a.supabase || !a.supabase.accessToken) return null;
  return { id: a.user.id, url: a.supabase.url, entetes: { Authorization: `Bearer ${a.supabase.accessToken}`, apikey: a.supabase.anonKey } };
}
async function demander(c, chemin, { delai = 60000, entetes, ...o } = {}) {
  const arret = new AbortController();
  const t = setTimeout(() => arret.abort(), delai);
  try {
    const r = await fetch(`${c.url}/storage/v1/object/${chemin}`, { ...o, headers: { ...c.entetes, ...entetes }, signal: arret.signal });
    const corps = Buffer.from(await r.arrayBuffer()); // lu ici : le délai couvre aussi le téléchargement
    if (!r.ok) throw new Error(`Sauvegardes en ligne : le serveur a répondu ${r.status}.`);
    return corps;
  } catch (e) {
    if (arret.signal.aborted || e instanceof TypeError) throw new HorsLigne('Pas de connexion aux sauvegardes en ligne.');
    throw e;
  } finally {
    clearTimeout(t);
  }
}
const adresse = (c, nom) => `saves/${c.id}/${ESPACE}/${nom}`;
const telecharger = async (c, nom) => Zip.lire(await demander(c, 'authenticated/' + adresse(c, nom)));
const envoyer = (c, nom, fichiers) => demander(c, adresse(c, nom), { method: 'POST', body: Zip.creer(fichiers), entetes: { 'Content-Type': 'application/zip' } });

// Toutes les versions du compte, de la plus récente à la plus ancienne
async function lister(c) {
  const parNom = new Map();
  const reprises = [];
  const ecartees = [];
  for (let offset = 0; ; offset += 1000) {
    const page = JSON.parse(await demander(c, 'list/saves', { method: 'POST', delai: 10000, entetes: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: `${c.id}/${ESPACE}/`, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }) }));
    for (const f of page) {
      const m = NOM.exec(f.name);
      if (!m) continue;
      const nom = f.name.slice(0, -4);
      const v = { nom, jeu: m[1], date: +m[2], id: m[3], parents: m[4] === '0' ? [] : m[4].split('-'), appareil: m[5], somme: m[6], envoi: Date.parse(f.created_at) || 0, reprise: false };
      if (!m[7]) parNom.set(nom, v);
      else if (m[7] === '.etat') reprises.push(f);
      else ecartees.push({ ...v, ecartee: true });
    }
    if (page.length < 1000) break;
  }
  const seules = []; // envois coupés avant la fin
  for (const f of reprises) {
    const v = parNom.get(f.name.slice(0, -9));
    if (v) v.reprise = true;
    else if (Date.now() - Date.parse(f.created_at) > 86400000) seules.push(f.name);
  }
  const recentes = (a, b) => b.envoi - a.envoi;
  const versions = [...parNom.values()].sort(recentes);
  versions.seules = seules;
  versions.ecartees = ecartees.sort(recentes);
  return versions;
}
const duJeu = (versions, jeu) => versions.filter((v) => v.jeu === jeu);
function tetes(versions) {
  const continuees = new Set(versions.flatMap((v) => v.parents));
  return versions.filter((v) => !continuees.has(v.id));
}

// Ne supprime que les versions les plus anciennes : en ôter une au milieu ferait passer sa mère pour une tête
async function ranger(c, versions) {
  const trop = [...versions.seules];
  for (const v of versions.ecartees) if (Date.now() - v.envoi > DUREE_ECARTEES || duJeu(versions.ecartees, v.jeu).indexOf(v) >= ECARTEES) trop.push(v.nom + '.zip');
  const reprises = [];
  for (const jeu of new Set(versions.map((v) => v.jeu))) {
    const liste = duJeu(versions, jeu);
    const garder = new Set(tetes(liste));
    liste.forEach((v, n) => {
      if (n >= VERSIONS && !garder.has(v)) trop.push(v.nom + '.zip', ...(v.reprise ? [v.nom + '.etat.zip'] : []));
      else if (v.reprise && n >= REPRISES && !garder.has(v)) trop.push(v.nom + '.etat.zip');
      else if (v.reprise) reprises.push(v);
    });
  }
  reprises.sort((a, b) => b.envoi - a.envoi);
  trop.push(...reprises.slice(REPRISES_EN_TOUT).map((v) => v.nom + '.etat.zip'));
  if (trop.length) await demander(c, 'saves', { method: 'DELETE', entetes: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: trop.slice(0, 1000).map((n) => `${c.id}/${ESPACE}/${n}`) }) });
}

/* ------------------------------------- Un jeu ------------------------------------- */
const somme = (p) => {
  const h = crypto.createHash('sha1');
  h.update(p.sav || Buffer.alloc(0));
  h.update('|');
  h.update(p.etat || Buffer.alloc(0));
  return h.digest('hex').slice(0, 12);
};

const contenu = ({ meta, sav, image }) => ({ 'partie.json': Buffer.from(JSON.stringify(meta)), ...(sav ? { 'jeu.sav': sav } : {}), ...(image ? { 'image.png': image } : {}) });

async function publier(c, versions, jeu, parents, { meta, sav, etat, image }) {
  const s = somme({ sav, etat });
  const v = { jeu, date: meta.date, id: crypto.randomBytes(4).toString('hex'), parents, appareil: meta.appareil, somme: s, envoi: Date.now(), reprise: !!etat };
  v.nom = [v.jeu, v.date, v.id, parents.join('-') || '0', v.appareil, s].join('.');
  // La reprise d'abord : la version n'existe pour les autres appareils qu'avec le second envoi
  if (etat) await envoyer(c, v.nom + '.etat.zip', { 'auto.etat': etat });
  await envoyer(c, v.nom + '.zip', contenu({ meta, sav, image }));
  versions.unshift(v);
  return v;
}
async function recuperer(c, v) {
  const z = await telecharger(c, v.nom + '.zip');
  const etat = v.ecartee ? z['auto.etat'] || null : v.reprise ? (await telecharger(c, v.nom + '.etat.zip'))['auto.etat'] : null;
  return { meta: JSON.parse(z['partie.json'].toString('utf8')), sav: z['jeu.sav'] || null, image: z['image.png'] || null, etat };
}
// Renvoie null si le jeu a été ouvert entre-temps : sa partie n'est jamais remplacée sous ses pieds
function installer(c, id, jeu, v, p) {
  if (B.enJeu === id) return null;
  const etat = p.etat && p.meta.moteur === empreinteMoteur(B.jeu(id).console) ? p.etat : null;
  B.poserPartie(id, { ...p, etat });
  B.noterSynchro(id, { compte: c.id, jeu, version: v.id, somme: v.somme, dates: B.datesPartie(id) });
  return { sansReprise: !!p.etat && !etat };
}

async function synchroniser(c, versions, id) {
  const jeu = B.jeu(id).complet;
  if (!jeu) return { etat: 'inconnu' };
  const liste = duJeu(versions, jeu);
  const fins = tetes(liste);
  const dates = B.datesPartie(id); // vide si le jeu n'a pas encore de partie ici
  const memo = B.synchro(id);
  const connu = memo && memo.compte === c.id && memo.jeu === jeu ? memo : null;
  // Une partie déjà rattachée à un autre compte ou à un autre jeu ne part que si elle a changé depuis
  const local = dates && (!memo || memo.dates !== dates) ? B.lirePartie(id) : null; // { sav, etat, image, date }
  const change = local && (!memo || somme(local) !== memo.somme);
  if (local && !change) B.noterSynchro(id, { ...memo, dates });

  let resultat = { etat: 'ok' };
  if (change) {
    let v = fins.find((t) => t.somme === somme(local)); // déjà en ligne, à l'identique
    if (!v) {
      const base = connu && fins.some((t) => t.id === connu.version) ? [connu.version] : [];
      const meta = { v: 1, titre: B.jeu(id).titre, date: Math.round(local.date), appareil, moteur: empreinteMoteur(B.jeu(id).console) };
      v = await publier(c, versions, jeu, base, { ...local, meta });
      resultat = { etat: 'envoye' };
    }
    B.noterSynchro(id, { compte: c.id, jeu, version: v.id, somme: v.somme, dates });
  } else if (fins.length === 1 && (!dates || !connu || connu.version !== fins[0].id)) {
    const p = await recuperer(c, fins[0]);
    const pose = installer(c, id, jeu, fins[0], p);
    if (!pose) return { etat: 'occupe' };
    resultat = { etat: 'recu', appareil: fins[0].appareil, date: fins[0].date, ...pose };
  }
  return tetes(duJeu(versions, jeu)).length > 1 ? { etat: 'conflit' } : resultat;
}

/* ------------------------------------- Demandes ------------------------------------- */
// Une seule à la fois : deux échanges mêlés pourraient créer une fausse divergence
let file = Promise.resolve();
let enAttente = 0;
function aLaSuite(fn) {
  enAttente++;
  const r = file.then(fn).finally(() => { enAttente--; });
  file = r.catch(() => {});
  return r;
}
async function avecCompte(fn) {
  if (!B.reglages.synchro) {
    noter({ etat: 'coupee', erreur: '', conflits: [] });
    return { etat: 'coupee' };
  }
  try {
    const c = await connexion();
    if (!c) {
      noter({ etat: 'deconnecte', erreur: '', conflits: [] });
      return { etat: 'deconnecte' };
    }
    return await fn(c, await lister(c));
  } catch (e) {
    noter({ etat: e instanceof HorsLigne ? 'hors-ligne' : 'erreur', erreur: e.message });
    if (!(e instanceof HorsLigne)) console.warn(e);
    return { etat: bilan.etat, erreur: e.message };
  }
}
const conflitsDans = (versions) => B.lister().jeux.filter((j) => j.complet && tetes(duJeu(versions, j.complet)).length > 1).map((j) => j.id);
async function terminer(c, versions) {
  noter({ etat: 'ok', date: Date.now(), erreur: '', conflits: conflitsDans(versions) });
  await ranger(c, versions).catch((e) => console.warn('Rangement des sauvegardes en ligne', e));
}

const jeu = (id) => aLaSuite(() => avecCompte(async (c, versions) => {
  const r = await synchroniser(c, versions, id);
  await terminer(c, versions);
  return r;
}));
const tout = () => aLaSuite(() => avecCompte(async (c, versions) => {
  const recus = [];
  let echec = null;
  for (const j of B.lister().jeux) {
    if (B.enJeu === j.id || !j.present) continue;
    try {
      if ((await synchroniser(c, versions, j.id)).etat === 'recu') recus.push(j.id);
    } catch (e) {
      if (e instanceof HorsLigne) throw e;
      echec = e; // un jeu en échec n'empêche pas les autres
    }
  }
  await terminer(c, versions);
  if (echec) throw echec;
  return { etat: 'ok', recus };
}));

// Versions en ligne d'un jeu, avec leur image, pour choisir
const versions = (id) => aLaSuite(async () => {
  const c = await connexion();
  if (!c) throw new Error('Connecte-toi à ton compte dans Ednid Factory pour voir tes sauvegardes en ligne.');
  const enLigne = await lister(c);
  const complet = B.jeu(id).complet;
  const liste = duJeu(enLigne, complet);
  const fins = tetes(liste);
  const memo = B.synchro(id);
  return Promise.all([...liste, ...duJeu(enLigne.ecartees, complet).filter((e) => !liste.some((v) => v.somme === e.somme))].map(async (v) => {
    const z = await telecharger(c, v.nom + '.zip').catch(() => ({}));
    return {
      id: v.nom, date: v.date, appareil: v.appareil, tete: fins.includes(v), ici: !!memo && memo.compte === c.id && memo.version === v.id, reprise: v.reprise,
      image: z['image.png'] ? 'data:image/png;base64,' + z['image.png'].toString('base64') : '',
    };
  }));
});

// Continuer une version : elle devient la suite de toutes les têtes. Les parties non choisies sont mises de côté d'abord.
const choisir = (id, nom) => aLaSuite(async () => {
  const c = await connexion();
  if (!c) throw new Error('Connecte-toi à ton compte dans Ednid Factory.');
  const liste = await lister(c);
  if (B.enJeu !== id) await synchroniser(c, liste, id); // la partie de cet appareil est mise à l'abri d'abord
  const complet = B.jeu(id).complet;
  const v = [...liste, ...liste.ecartees].find((x) => x.jeu === complet && x.nom === nom);
  if (!v) throw new Error("Cette sauvegarde n'est plus en ligne.");
  const p = await recuperer(c, v);
  const fins = tetes(duJeu(liste, complet));
  for (const t of fins) {
    if (t.somme === v.somme || liste.ecartees.some((x) => x.somme === t.somme && x.jeu === complet)) continue;
    const q = await recuperer(c, t);
    await envoyer(c, t.nom + '.ecartee.zip', { ...contenu(q), ...(q.etat ? { 'auto.etat': q.etat } : {}) });
  }
  const nouvelle = fins.length === 1 && fins[0] === v ? v : await publier(c, liste, complet, fins.map((t) => t.id), p);
  if (!installer(c, id, complet, nouvelle, p)) throw new Error("Quitte d'abord ce jeu.");
  await terminer(c, liste);
});

module.exports = { init, jeu, tout, versions, choisir, get bilan() { return bilan; }, get occupee() { return enAttente > 0; }, finir: () => file };
