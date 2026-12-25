// Imite l'espace « saves » de Supabase Storage (liste, envoi, téléchargement, suppression), pour les essais.
'use strict';
const http = require('http');

function creer() {
  const fichiers = new Map(); // chemin -> { corps, date }
  const s = { fichiers, coupe: false, demandes: [] };
  let horloge = Date.now();
  const serveur = http.createServer((req, res) => {
    const morceaux = [];
    req.on('data', (d) => morceaux.push(d));
    req.on('end', () => {
      const corps = Buffer.concat(morceaux);
      const chemin = decodeURIComponent(req.url.replace('/storage/v1/object/', ''));
      const compte = (req.headers.authorization || '').replace('Bearer jeton-', '');
      const dire = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(Buffer.isBuffer(o) ? o : JSON.stringify(o)); };
      s.demandes.push(`${req.method} ${chemin}`);
      if (s.coupe) return req.socket.destroy();
      const permis = (p) => p.startsWith(compte + '/');
      if (req.method === 'POST' && chemin === 'list/saves') {
        const { prefix, limit, offset } = JSON.parse(corps);
        if (!permis(prefix)) return dire(200, []);
        const noms = [...fichiers.keys()].filter((p) => p.startsWith(prefix)).sort().slice(offset, offset + limit);
        return dire(200, noms.map((p) => ({ name: p.slice(prefix.length), created_at: new Date(fichiers.get(p).date).toISOString(), metadata: { size: fichiers.get(p).corps.length } })));
      }
      if (req.method === 'DELETE' && chemin === 'saves') {
        for (const p of JSON.parse(corps).prefixes) if (permis(p)) fichiers.delete(p);
        return dire(200, []);
      }
      const p = chemin.replace(/^(authenticated\/)?saves\//, '');
      if (!permis(p)) return dire(403, { error: 'interdit' });
      if (req.method === 'GET') return fichiers.has(p) ? dire(200, fichiers.get(p).corps) : dire(404, {});
      if (fichiers.has(p)) return dire(409, { error: 'Duplicate' });
      if (req.headers['content-type'] !== 'application/zip') return dire(415, {});
      fichiers.set(p, { corps, date: (horloge += 1000) });
      return dire(200, { Key: p });
    });
  });
  return new Promise((r) => serveur.listen(0, '127.0.0.1', () => {
    s.url = `http://127.0.0.1:${serveur.address().port}`;
    s.fermer = () => { serveur.closeAllConnections(); serveur.close(); };
    r(s);
  }));
}
module.exports = { creer };
