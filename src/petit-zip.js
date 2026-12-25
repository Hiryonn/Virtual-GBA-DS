// Petits .zip en mémoire, pour les sauvegardes en ligne (le stockage n'accepte que ce format).
'use strict';
const zlib = require('zlib');

const TABLE = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc32(b) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// fichiers : { nom: Buffer }
function creer(fichiers) {
  const corps = [];
  const liste = [];
  let debut = 0;
  for (const [nom, contenu] of Object.entries(fichiers)) {
    const n = Buffer.from(nom, 'utf8');
    const reduit = zlib.deflateRawSync(contenu);
    const methode = reduit.length < contenu.length ? 8 : 0;
    const d = methode ? reduit : contenu;
    const e = Buffer.alloc(46);
    e.writeUInt32LE(0x02014b50, 0);
    e.writeUInt16LE(20, 4);
    e.writeUInt16LE(20, 6);
    e.writeUInt16LE(methode, 10);
    e.writeUInt16LE(0x21, 14); // 1er janvier 1980
    e.writeUInt32LE(crc32(contenu), 16);
    e.writeUInt32LE(d.length, 20);
    e.writeUInt32LE(contenu.length, 24);
    e.writeUInt16LE(n.length, 28);
    e.writeUInt32LE(debut, 42);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    e.copy(local, 4, 6, 32); // version, méthode, date, empreinte, tailles, longueur du nom
    corps.push(local, n, d);
    liste.push(e, n);
    debut += 30 + n.length + d.length;
  }
  const table = Buffer.concat(liste);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(liste.length / 2, 8);
  fin.writeUInt16LE(liste.length / 2, 10);
  fin.writeUInt32LE(table.length, 12);
  fin.writeUInt32LE(debut, 16);
  return Buffer.concat([...corps, table, fin]);
}

// Renvoie { nom: Buffer }. Un fichier abîmé ou coupé lève une erreur.
function lire(b) {
  const abime = () => new Error('Cette sauvegarde en ligne est abîmée.');
  const fin = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (fin < 0 || fin + 22 > b.length) throw abime();
  const fichiers = {};
  let p = b.readUInt32LE(fin + 16);
  for (let k = b.readUInt16LE(fin + 10); k; k--) {
    if (p + 46 > fin || b.readUInt32LE(p) !== 0x02014b50) throw abime();
    const n = b.readUInt16LE(p + 28);
    const local = b.readUInt32LE(p + 42);
    const debut = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const brut = b.subarray(debut, debut + b.readUInt32LE(p + 20));
    const d = b.readUInt16LE(p + 10) ? zlib.inflateRawSync(brut) : Buffer.from(brut);
    if (crc32(d) !== b.readUInt32LE(p + 16)) throw abime();
    fichiers[b.toString('utf8', p + 46, p + 46 + n)] = d;
    p += 46 + n + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return fichiers;
}

module.exports = { creer, lire };
