// Le vrai logiciel ouvert deux fois, comme deux appareils d'un même compte, avec un faux launcher et un faux serveur :
//   node test/deux-appareils.js <dossier des jeux> <dossier de sortie>
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

if (!process.versions.electron) {
  (async () => {
    const [jeux, sortie] = process.argv.slice(2).map((p) => path.resolve(p));
    fs.rmSync(sortie, { recursive: true, force: true });
    fs.mkdirSync(sortie, { recursive: true });
    const serveur = await require('./faux-serveur').creer();
    const launcher = http.createServer((req, res) => res.end(JSON.stringify(req.url === '/v1/account' ? { ok: true, signedIn: true, user: { id: 'moi', username: 'essai' }, supabase: { url: serveur.url, anonKey: 'k', accessToken: 'jeton-moi' } } : { ok: true, theme: 'dark', accent: '' })));
    await new Promise((r) => launcher.listen(0, '127.0.0.1', r));
    const lancer = (appareil, etape, coupe) => new Promise((fin) => {
      serveur.coupe = !!coupe;
      const e = spawn(require('electron'), ['--no-sandbox', __filename, jeux, path.join(sortie, appareil), etape], { stdio: 'inherit', env: { ...process.env, EDNID_LAUNCHER_KEY: 'cle', EDNID_API_PORT: String(launcher.address().port) } });
      e.on('exit', (code) => {
        console.log(`${code ? 'NON' : 'ok '} ${appareil} ${etape}`);
        if (code) process.exitCode = 1;
        fin();
      });
    });
    await lancer('un', 'jouer');
    console.log(`   en ligne : ${[...serveur.fichiers].map(([n, f]) => `${n.split('.').slice(5).join('.')} ${(f.corps.length / 1024).toFixed(0)} Ko`).join(', ')}`);
    await lancer('deux', 'recevoir');
    await lancer('un', 'recevoir');
    await lancer('un', 'horsligne', true);
    await lancer('deux', 'horsligne', true);
    await lancer('un', 'seul');
    await lancer('deux', 'choisir');
    await lancer('un', 'recevoir');
    launcher.close();
    serveur.fermer();
  })();
} else {
  const { app, dialog } = require('electron');
  const [jeux, sortie, etape] = process.argv.slice(-3);
  fs.mkdirSync(sortie, { recursive: true });
  app.setPath('userData', path.join(sortie, 'donnees'));
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [jeux] });
  const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
  app.on('browser-window-created', (_e, w) => {
    w.webContents.on('console-message', (_ev, n, m) => { if (n >= 2) console.log('[page]', m); });
    w.webContents.once('did-finish-load', () => essai(w).catch((e) => { console.error(e); app.exit(1); }));
  });
  async function essai(w) {
    const js = (c) => w.webContents.executeJavaScript(c, true);
    const jusqua = async (c, quoi = c) => { for (let i = 0; i < 150; i++) { if (await js(c)) return; await attendre(100); } throw new Error('Jamais arrivé : ' + quoi); };
    const photo = async (nom) => fs.writeFileSync(path.join(sortie, `${etape}-${nom}.png`), (await w.webContents.capturePage()).toPNG());
    await attendre(1000);
    if (!(await js('S.jeux.length'))) await js(`document.querySelector('[data-action="dossier"]').click()`);
    await jusqua('S.jeux.length');
    for (const console of ['gbc', 'ds']) {
      const id = await js(`S.jeux.find((j) => j.console === '${console}').id`);
      await js(`document.querySelector('[data-jouer="${id}"]').click()`);
      if (etape === 'choisir') {
        await jusqua(`document.querySelectorAll('.version [data-v]').length === 2`);
        await attendre(300);
        await photo('question-' + console);
        await js(`document.querySelectorAll('.version [data-v]')[${console === 'ds' ? 1 : 0}].click()`);
      }
      await jusqua('!!(Jeu.enCours && Jeu.enCours.vues > 60)');
      const e = await js(`({ repris: Jeu.enCours.repris, message: document.querySelector('#toast').textContent })`);
      globalThis.console.log('  ', etape, console, JSON.stringify(e));
      if (etape === 'recevoir' && !(e.repris && /récupérée|Reprise/.test(e.message))) throw new Error('partie non reçue'); // elle a pu arriver dès le démarrage
      if (etape === 'horsligne' && !/Sans connexion/.test(e.message)) throw new Error('hors ligne non signalé');
      w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' });
      await attendre(etape === 'jouer' ? 2500 : 900);
      w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' });
      await photo('jeu-' + console);
      if (console === 'gbc') {
        await js('Jeu.quitter()');
        await js(`api.synchroJeu('${id}')`);
      }
    }
    await js(`aller('reglages')`);
    if (etape !== 'horsligne') w.close(); // la dernière partie part après la fermeture de la fenêtre
    else {
      await js('Jeu.quitter()');
      await js(`aller('reglages')`);
      await js(`document.querySelector('#bilanSynchro').scrollIntoView()`);
      await attendre(300);
      await photo('reglages');
      w.close();
    }
  }
  require('../main.js');
}
