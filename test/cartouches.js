// Reconnaissance des fichiers et bibliothèque, sans Electron : npm test
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const C = require('../src/cartouches');
const B = require('../src/bibliotheque');

const d = fs.mkdtempSync(path.join(os.tmpdir(), 'virtual-gba-ds-'));
const ecrire = (nom, b) => { const p = path.join(d, nom); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b); return p; };
function zip(nom, contenu) {
  const z = zlib.deflateRawSync(contenu);
  const n = Buffer.from(nom);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(n.length, 26);
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0);
  c.writeUInt16LE(8, 10);
  c.writeUInt32LE(z.length, 20);
  c.writeUInt32LE(contenu.length, 24);
  c.writeUInt16LE(n.length, 28);
  const debut = 30 + n.length + z.length;
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt32LE(46 + n.length, 12);
  fin.writeUInt32LE(debut, 16);
  return Buffer.concat([local, n, z, c, n, fin]);
}
try {
  assert.equal(C.titreDuFichier('Zelda_Oracle, The (France) (Rev 1) [!].gbc'), 'The Zelda Oracle');
  assert.equal(C.titreDuFichier('(Europe).gba'), '(Europe).gba');

  const gb = Buffer.alloc(0x8000, 1);
  gb[0x143] = 0;
  const gbc = Buffer.from(gb);
  gbc[0x143] = 0x80;
  assert.equal(C.reconnaitre(ecrire('a.gb', gb)).console, 'gb');
  assert.equal(C.reconnaitre(ecrire('b.gb', gbc)).console, 'gbc');

  // Le même jeu, seul ou dans un .zip, a la même empreinte : il retrouve ses sauvegardes
  const r = C.reconnaitre(ecrire('jeux/c.zip', zip('Mon Jeu (Fr).gb', gb)));
  assert.equal(r.titre, 'Mon Jeu');
  assert.equal(r.id, C.reconnaitre(path.join(d, 'a.gb')).id);

  const nds = Buffer.alloc(0x4000);
  nds.writeUInt32LE(0x1000, 0x68);
  nds.write('Mon jeu\nsuite\nEditeur\0', 0x1000 + 0x440, 'utf16le');
  nds[0x1020] = 1;
  nds.writeUInt16LE(0x1f, 0x1222);
  const f = C.reconnaitre(ecrire('0042.nds', nds));
  assert.equal(f.titre, 'Mon jeu suite');
  assert.deepEqual([...Buffer.from(f.icone, 'base64').subarray(0, 4)], [248, 0, 0, 255]);
  assert.throws(() => C.reconnaitre(ecrire('vide.gba', Buffer.alloc(3))), /abîmé/);
  assert.throws(() => C.reconnaitre(ecrire('rien.zip', zip('lisez.txt', gb))), /Aucun jeu/);

  B.init(path.join(d, 'data'));
  assert.equal(B.ajouterDossier(path.join(d, 'jeux')).ajoutes, 1);
  assert.equal(B.actualiser().ajoutes, 0);
  B.ecrireSauvegarde(r.id, Buffer.from('partie'));
  B.renommer(r.id, 'Nouveau nom');
  B.retirer(r.id);
  assert.equal(B.lister().jeux.length, 0);
  B.actualiser();
  assert.equal(B.ouvrir(r.id).sauvegarde.toString(), 'partie');
  assert.equal(B.morceau(r.id, 0, 16).length, 16);
  assert.throws(() => B.lireEtat(r.id, '../jeu'), /inconnu/);
  assert.throws(() => B.jeu('__proto__'), /plus dans/);
  // Une sauvegarde importée l'emporte sur la reprise automatique
  B.ecrireEtat(r.id, 'auto', Buffer.from('etat'));
  assert.equal(B.ouvrir(r.id).reprise, true);
  B.importerSauvegarde(r.id, ecrire('x.dsv', Buffer.concat([Buffer.alloc(512, 7), Buffer.alloc(106), Buffer.from('|-DESMUME SAVE-|')])));
  assert.equal(B.lireSauvegarde(r.id).length, 512);
  assert.equal(B.ouvrir(r.id).reprise, false);
  // Même début et même fin : seule l'empreinte complète distingue les deux versions ; le .zip ne change rien
  const gros = Buffer.alloc(3 * 1024 * 1024, 5);
  const v1 = ecrire('v1.gba', gros);
  gros[1.5 * 1024 * 1024] = 6;
  const v2 = ecrire('v2.gba', gros);
  assert.equal(C.reconnaitre(v1).id, C.reconnaitre(v2).id);
  (async () => {
    const [a, b, z] = await Promise.all([v1, v2, ecrire('v2.zip', zip('v2.gba', gros))].map(C.empreinteComplete));
    assert.notEqual(a, b);
    assert.equal(b, z);
    assert.equal(await B.completer(r.id), await C.empreinteComplete(path.join(d, 'a.gb')));
    console.log('Tout est bon.');
  })().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => fs.rmSync(d, { recursive: true, force: true }));
} catch (e) {
  fs.rmSync(d, { recursive: true, force: true });
  throw e;
}
