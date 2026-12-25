// Deux appareils et un faux serveur : la partie suit, et deux parties différentes ne s'écrasent jamais. npm test
'use strict';
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Zip = require('../src/petit-zip');

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'synchro-'));
const rom = path.join(dossier, 'jeu.gba');
fs.writeFileSync(rom, Buffer.alloc(4096, 3));

function appareil(nom, serveur, { compte = 'moi', moteur = 'm1', complet = 'a'.repeat(20) } = {}) {
  for (const m of ['bibliotheque', 'synchro']) delete require.cache[require.resolve('../src/' + m)];
  const B = require('../src/bibliotheque');
  const S = require('../src/synchro');
  const a = { B, S, compte };
  B.init(path.join(dossier, nom));
  B.ajouter([rom]);
  a.id = B.lister().jeux[0].id;
  Object.assign(B.jeu(a.id), { complet });
  S.init({ bibliotheque: B, moteur: () => moteur, appareil: nom.startsWith('tel') ? 'telephone' : 'pc', compte: async () => a.compte && { signedIn: true, user: { id: a.compte }, supabase: { url: serveur.url, anonKey: 'k', accessToken: 'jeton-' + a.compte } } });
  let t = Date.now() - 1e6;
  // Joue : le jeu écrit sa sauvegarde, puis la reprise automatique
  a.jouer = (sav, etat = 'etat ' + sav) => {
    if (sav) B.ecrireSauvegarde(a.id, Buffer.from(sav));
    B.ecrireEtat(a.id, 'auto', Buffer.from(etat));
    t += 5000;
    for (const f of ['jeu.sav', 'auto.etat']) {
      const p = path.join(dossier, nom, 'parties', a.id, f);
      if (fs.existsSync(p)) fs.utimesSync(p, t / 1000, t / 1000);
    }
  };
  a.sync = () => S.jeu(a.id);
  a.sav = () => String(B.lireSauvegarde(a.id));
  a.etat = () => String(B.lireEtat(a.id, 'auto'));
  return a;
}

(async () => {
  const z = { 'jeu.sav': crypto.randomBytes(3000), 'vide.bin': Buffer.alloc(0), 'é.txt': Buffer.alloc(9000, 65) };
  assert.deepEqual(Zip.lire(Zip.creer(z)), z);
  const casse = Zip.creer(z);
  casse[60] ^= 1;
  assert.throws(() => Zip.lire(casse), /abîmée/);
  assert.throws(() => Zip.lire(casse.subarray(0, 500)), /abîmée/);

  const serveur = await require('./faux-serveur').creer();
  const pc = appareil('pc', serveur);
  const tel = appareil('tel', serveur);

  // Aller-retour, avec la reprise exacte
  assert.equal((await tel.sync()).etat, 'ok');
  pc.jouer('un');
  assert.equal((await pc.sync()).etat, 'envoye');
  assert.equal((await pc.sync()).etat, 'ok');
  const r = await tel.sync();
  assert.deepEqual([r.etat, r.appareil, r.sansReprise], ['recu', 'pc', false]);
  assert.deepEqual([tel.sav(), tel.etat(), tel.B.ouvrir(tel.id).reprise], ['un', 'etat un', true]);
  assert.equal((await tel.sync()).etat, 'ok');
  // Rien de sauvegardé dans le jeu : la reprise suffit à faire suivre la partie
  tel.jouer(null, 'plus loin');
  assert.equal((await tel.sync()).etat, 'envoye');
  assert.equal((await pc.sync()).etat, 'recu');
  assert.deepEqual([pc.sav(), pc.etat()], ['un', 'plus loin']);

  // Hors ligne des deux côtés : deux parties, aucune perdue
  serveur.coupe = true;
  pc.jouer('pc');
  tel.jouer('tel');
  assert.equal((await pc.sync()).etat, 'hors-ligne');
  assert.equal(pc.S.bilan.etat, 'hors-ligne');
  serveur.coupe = false;
  assert.equal((await pc.sync()).etat, 'envoye');
  assert.equal((await tel.sync()).etat, 'conflit');
  assert.equal((await pc.sync()).etat, 'conflit');
  assert.deepEqual([pc.sav(), tel.sav()], ['pc', 'tel']);
  assert.deepEqual(pc.S.bilan.conflits, [pc.id]);
  // On peut continuer à jouer sans choisir
  tel.jouer('tel 2');
  assert.equal((await tel.sync()).etat, 'conflit');
  let v = await pc.S.versions(pc.id);
  assert.equal(v.filter((x) => x.tete).length, 2);
  // Le téléphone est choisi, depuis le PC
  await pc.S.choisir(pc.id, v.find((x) => x.tete && x.appareil === 'telephone').id);
  assert.equal(pc.sav(), 'tel 2');
  assert.equal((await tel.sync()).etat, 'recu');
  assert.equal(tel.sav(), 'tel 2');
  assert.deepEqual([pc.S.bilan.conflits, tel.S.bilan.conflits], [[], []]);
  // L'autre partie se retrouve
  v = await pc.S.versions(pc.id);
  for (let i = 0; i < 8; i++) { pc.jouer('suite ' + i); await pc.sync(); }
  const ecartee = (await pc.S.versions(pc.id)).find((x) => x.id.endsWith('.ecartee'));
  await pc.S.choisir(pc.id, ecartee.id);
  assert.deepEqual([pc.sav(), pc.etat()], ['pc', 'etat pc']);
  assert.deepEqual(pc.S.bilan.conflits, []);

  // Choisir avec une partie locale jamais envoyée : elle part d'abord
  await tel.sync();
  await pc.sync();
  tel.jouer('pas envoyée');
  v = await pc.S.versions(pc.id);
  await tel.S.choisir(tel.id, v[1].id);
  assert.ok([...serveur.fichiers].some(([n, f]) => !n.includes('.etat.') && String(Zip.lire(f.corps)['jeu.sav']) === 'pas envoyée'));
  assert.notEqual(tel.sav(), 'pas envoyée');

  // Un jeu ouvert n'est jamais remplacé
  await pc.sync();
  tel.jouer('pendant');
  await tel.sync();
  const avant = pc.sav();
  pc.B.enJeu = pc.id;
  assert.equal((await pc.sync()).etat, 'occupe');
  assert.equal((await pc.S.tout()).etat, 'ok');
  assert.equal(pc.sav(), avant);
  pc.B.enJeu = null;
  assert.equal((await pc.sync()).etat, 'recu');

  // Même partie des deux côtés, sans lien connu : pas de question
  const pc2 = appareil('pc2', serveur);
  pc2.jouer('pendant');
  assert.equal((await pc2.sync()).etat, 'ok');
  // Première synchronisation avec une autre partie : question
  const pc3 = appareil('pc3', serveur);
  pc3.jouer('ancienne');
  assert.equal((await pc3.sync()).etat, 'conflit');
  assert.equal(pc3.sav(), 'ancienne');
  await pc3.S.choisir(pc3.id, (await pc3.S.versions(pc3.id)).find((x) => x.appareil === 'telephone').id);

  // Autre moteur : la sauvegarde du jeu sans la reprise exacte
  const tel2 = appareil('tel2', serveur, { moteur: 'm2' });
  assert.deepEqual([(await tel2.sync()).sansReprise, tel2.sav(), tel2.B.ouvrir(tel2.id).reprise], [true, 'pendant', false]);
  assert.equal((await tel2.sync()).etat, 'ok');

  // Autre version du jeu, même identifiant local : rien ne se mélange
  const autre = appareil('autre', serveur, { complet: 'b'.repeat(20) });
  assert.equal((await autre.sync()).etat, 'ok');
  assert.equal(autre.B.lireSauvegarde(autre.id), null);

  // Changement de compte : la partie de l'un ne part pas chez l'autre
  const n = serveur.fichiers.size;
  pc2.compte = 'ami';
  assert.equal((await pc2.sync()).etat, 'ok');
  assert.equal(serveur.fichiers.size, n);
  pc2.compte = null;
  assert.equal((await pc2.sync()).etat, 'deconnecte');

  // Coupure entre les deux envois : la version n'existe pas pour les autres
  const envoi = serveur.fichiers.set;
  await tel.sync();
  await pc.sync();
  tel.jouer('coupée');
  serveur.fichiers.set = function (k, x) { envoi.call(this, k, x); serveur.coupe = true; return this; };
  assert.equal((await tel.sync()).etat, 'hors-ligne');
  serveur.fichiers.set = envoi;
  serveur.coupe = false;
  assert.equal((await pc.sync()).etat, 'ok');
  assert.equal((await tel.sync()).etat, 'envoye');
  assert.equal((await pc.sync()).etat, 'recu');
  assert.equal(pc.sav(), 'coupée');

  // Place en ligne bornée : les parties écartées partent après un mois
  for (const ecartees of [3, 0]) {
  for (let i = 0; i < 12; i++) { pc.jouer('n' + i); assert.equal((await pc.sync()).etat, 'envoye'); }
  const noms = [...serveur.fichiers.keys()].filter((k) => k.includes('a'.repeat(20)));
  assert.equal(noms.filter((k) => k.includes('.ecartee.')).length, ecartees);
  assert.equal(noms.filter((k) => k.includes('.etat.')).length, ecartees ? 3 : 2); // et l'envoi coupé, moins d'un jour
  assert.ok(noms.every((k) => k.startsWith('moi/')));
  if (ecartees) for (const f of serveur.fichiers.values()) f.date -= 40 * 86400000;
  }
  assert.equal((await tel.S.tout()).recus.length, 1);
  assert.equal(tel.sav(), 'n11');

  // Désactivée : aucune demande
  tel.B.regler({ synchro: false });
  const d = serveur.demandes.length;
  assert.equal((await tel.sync()).etat, 'coupee');
  assert.equal(serveur.demandes.length, d);
  serveur.fermer();
  console.log('Synchronisation : tout est bon.');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { fs.rmSync(dossier, { recursive: true, force: true }); if (process.exitCode) process.exit(); });
