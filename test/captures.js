// Ouvre le vrai logiciel avec des jeux d'essai, joue, sauvegarde, quitte et reprend :
//   electron test/captures.js <dossier des jeux> <dossier de sortie>
'use strict';
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const [jeux, sortie] = process.argv.slice(-2).map((p) => path.resolve(p));
fs.mkdirSync(sortie, { recursive: true });
app.setPath('userData', path.join(sortie, 'donnees'));
process.env.EDNID_DATA_DIR = path.join(sortie, 'launcher');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [jeux] });
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
let rate = 0;
const verifier = (nom, ok, detail = '') => { console.log(`${ok ? 'ok ' : 'NON'} ${nom} ${detail}`); if (!ok) rate++; };

app.on('browser-window-created', (_e, w) => {
  w.webContents.on('console-message', (_ev, n, m) => { if (n >= 2) console.log('[page]', m); });
  w.webContents.once('did-finish-load', () => essai(w).catch((e) => { console.error(e); rate++; }).finally(() => app.exit(rate ? 1 : 0)));
});
async function essai(w) {
  const js = (c) => w.webContents.executeJavaScript(c, true);
  const photo = async (nom) => fs.writeFileSync(path.join(sortie, nom + '.png'), (await w.webContents.capturePage()).toPNG());
  const cliquer = (s) => js(`document.querySelector(${JSON.stringify(s)}).click()`);
  // Un jeu de 512 Mo met quelques secondes à s'ouvrir
  const ouvert = async () => { for (let i = 0; i < 100 && !(await js('!!(Jeu.enCours && Jeu.enCours.vues > 30)')); i++) await attendre(150); };
  await attendre(800);
  await photo('1-vide');
  await cliquer('[data-action="dossier"]');
  await attendre(900);
  const liste = await js('window.S.jeux.map(({ id, titre, console, present, icone }) => ({ id, titre, console, present, icone: !!icone }))');
  verifier('bibliothèque', liste.length >= 4, JSON.stringify(liste.map((j) => `${j.console}:${j.titre}`)));
  for (const c of ['gb', 'gbc', 'gba', 'ds']) {
    const j = liste.find((x) => x.console === c);
    if (!j) { verifier(c, false, 'jeu absent'); continue; }
    await cliquer(`[data-jouer="${j.id}"]`);
    await ouvert();
    await attendre(1500);
    const etat = () => js(`(() => { const c = document.querySelector('#ecran1'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const s = new Set(); for (let i = 0; i < d.length; i += 4) s.add(d[i] << 16 | d[i+1] << 8 | d[i+2]); return { ouvert: !!Jeu.enCours, vues: Jeu.enCours && Jeu.enCours.vues, son: Jeu.enCours && Jeu.enCours.ctx && Jeu.enCours.ctx.state, noeud: !!(Jeu.enCours && Jeu.enCours.noeud), couleurs: s.size, repris: Jeu.enCours && Jeu.enCours.repris }; })()`);
    const a = await etat();
    await attendre(2000);
    const b = await etat();
    verifier(c, b.ouvert && b.couleurs > 1, JSON.stringify(b) + ` ${((b.vues - a.vues) / 2).toFixed(0)} i/s`);
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' });
    if (c === 'ds') await js(`(() => { const r = document.querySelector('#ecran2').getBoundingClientRect(); for (const t of ['pointerdown', 'pointerup']) setTimeout(() => document.querySelector('#ecran2').dispatchEvent(new PointerEvent(t, { pointerId: 1, isPrimary: true, bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 })), t === 'pointerup' ? 150 : 0); })()`);
    await attendre(500);
    w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' });
    await photo('2-' + c);
    // Accéléré : autant d'images montrées qu'à vitesse normale, jamais moins
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' });
    await attendre(500);
    const v1 = (await etat()).vues;
    await attendre(2000);
    const v2 = (await etat()).vues;
    w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' });
    verifier(c + ' accéléré', (v2 - v1) / 2 > 45, `${((v2 - v1) / 2).toFixed(0)} i/s`);
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await attendre(700);
    await cliquer('[data-m="sauver"][data-n="2"]');
    await attendre(1200);
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await attendre(700);
    verifier(c + ' emplacement 2', await js(`!!document.querySelector('.etat:nth-child(2) img')`));
    await photo('3-menu-' + c);
    await cliquer('[data-m="charger"][data-n="2"]');
    await attendre(500);
    verifier(c + ' reprise de l’emplacement', await js(`document.querySelector('#toast').textContent.includes('repris')`));
    await js('Jeu.quitter()');
    await attendre(300);
    await cliquer(`[data-jouer="${j.id}"]`);
    await ouvert();
    const r = await etat();
    verifier(c + ' reprise automatique', r.ouvert && r.repris && r.couleurs > 1);
    await js('Jeu.quitter()');
    await attendre(300);
  }
  await attendre(600);
  await photo('4-bibliotheque');
  await cliquer('[data-options]');
  await attendre(200);
  await photo('5-options');
  await js(`document.querySelector('.voile').click()`);
  for (const [n, p] of [['6-commandes', 'touches'], ['7-reglages', 'reglages']]) {
    await js(`aller('${p}')`);
    await attendre(300);
    await photo(n);
  }
}
require(process.env.EDNID_APP || '../main.js'); // ou le main.js d'un app.asar déjà construit
