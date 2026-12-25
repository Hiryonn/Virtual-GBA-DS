'use strict';
require('./src/ednid-crash').install({ app: 'virtual-gba-ds', electron: require('electron') }); // rapports de plantage (launcher)
const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const ednidLink = require('./src/ednid-link'); // compte, thème, présence, « Reprendre » (launcher Ednid Factory)
const B = require('./src/bibliotheque');
const C = require('./src/cartouches');
const Synchro = require('./src/synchro'); // sauvegardes partagées entre les appareils du compte
const Ouverture = require('./src/ouverture'); // jeu demandé par ROM Library

const TELEPHONE = process.platform === 'android';
const MOTEURS = ['mgba', 'melonds'];
let win = null;
let ednid = null;
let veille = null;
let demande = null; // { id, fichier } : jeu à ouvrir dès que la page est prête

/* ------------------------------------ IPC ------------------------------------ */
function registerIpc() {
  // Les erreurs arrivent dans la page avec leur message, sans l'habillage d'Electron
  const gerer = (canal, fn) => ipcMain.handle(canal, async (_e, ...a) => {
    try {
      return { ok: true, data: await fn(...a) };
    } catch (e) {
      return { ok: false, erreur: e.message };
    }
  });

  gerer('etat', () => ({ version: app.getVersion(), telephone: TELEPHONE, mac: process.platform === 'darwin', reglages: B.reglages, synchro: Synchro.bilan, ...B.lister() }));
  gerer('biblio:actualiser', () => ({ ...B.actualiser(), ...B.lister() }));
  gerer('biblio:fichiers', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Ajouter des jeux', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Jeux GB, GBC, GBA et DS', extensions: C.ACCEPTES }] });
    return r.canceled ? null : { ...B.ajouter(r.filePaths, { copier: TELEPHONE }), ...B.lister() };
  });
  gerer('biblio:deposer', (fichiers) => {
    const total = { ajoutes: 0, erreurs: [] };
    for (const f of (fichiers || []).map(String)) {
      const r = fs.statSync(f).isDirectory() ? B.ajouterDossier(f) : B.ajouter([f]);
      total.ajoutes += r.ajoutes;
      total.erreurs.push(...r.erreurs);
    }
    return { ...total, ...B.lister() };
  });
  gerer('biblio:dossier', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Ajouter un dossier de jeux', properties: ['openDirectory'] });
    return r.canceled || !r.filePaths[0] ? null : { ...B.ajouterDossier(r.filePaths[0]), ...B.lister() };
  });
  gerer('biblio:oublier-dossier', (d) => (B.oublierDossier(String(d)), B.lister()));
  gerer('biblio:retirer', (id) => (B.retirer(id), B.lister()));
  gerer('biblio:renommer', (id, titre) => (B.renommer(id, titre), B.lister()));
  gerer('biblio:montrer', (id) => shell.showItemInFolder(B.jeu(id).fichier));
  gerer('biblio:pochette', (id) => B.pochette(id));
  gerer('biblio:choisir-pochette', (id, url) => (B.choisirPochette(id, url), B.lister()));

  gerer('jeu:ouvrir', (id) => {
    if (veille === null) veille = powerSaveBlocker.start('prevent-display-sleep');
    const o = B.ouvrir(id);
    B.enJeu = id;
    return o;
  });
  gerer('jeu:morceau', (id, debut, n) => B.morceau(id, debut, n));
  gerer('jeu:fermer', () => {
    if (veille !== null) powerSaveBlocker.stop(veille);
    veille = null;
    B.fermer();
    const id = B.enJeu;
    B.enJeu = null;
    if (id) Synchro.jeu(id); // envoi en arrière-plan
    return B.lister();
  });
  gerer('jeu:temps', (id, s) => B.compter(id, s));
  gerer('jeu:sauver', (id, d) => B.ecrireSauvegarde(id, d));
  gerer('jeu:etats', (id) => B.etats(id));
  gerer('jeu:ecrire-etat', (id, n, d, vignette) => B.ecrireEtat(id, n, d, vignette));
  gerer('jeu:lire-etat', (id, n) => B.lireEtat(id, n));
  gerer('jeu:importer', async (id) => {
    const r = await dialog.showOpenDialog(win, { title: 'Importer une sauvegarde', properties: ['openFile'], filters: [{ name: 'Sauvegarde de jeu', extensions: ['sav', 'srm', 'dsv'] }] });
    if (r.canceled || !r.filePaths[0]) return false;
    B.importerSauvegarde(id, r.filePaths[0]);
    Synchro.jeu(id);
    return true;
  });
  gerer('jeu:exporter', async (id) => {
    const d = B.lireSauvegarde(id);
    if (!d) throw new Error("Ce jeu n'a pas encore de sauvegarde.");
    const nom = B.jeu(id).titre.replace(/[\\/:*?"<>|]/g, ' ').trim() + '.sav';
    const r = await dialog.showSaveDialog(win, { title: 'Exporter la sauvegarde', defaultPath: path.join(app.getPath('documents'), nom), filters: [{ name: 'Sauvegarde de jeu', extensions: ['sav'] }] });
    if (r.canceled || !r.filePath) return false;
    fs.writeFileSync(r.filePath, d);
    return true;
  });
  // delai : au-delà, on joue sans attendre (la synchronisation continue, sans toucher au jeu ouvert)
  gerer('synchro:jeu', (id, delai) => Promise.race([Synchro.jeu(id), ...(delai ? [new Promise((r) => setTimeout(r, delai, { etat: 'lente' }))] : [])]));
  gerer('synchro:tout', () => Synchro.tout());
  gerer('synchro:versions', (id) => Synchro.versions(id));
  gerer('synchro:choisir', async (id, version) => {
    await Synchro.choisir(id, String(version));
    return B.lister();
  });
  gerer('synchro:empreinte', (id) => B.completer(id));
  gerer('demande', () => {
    const d = demande;
    demande = null;
    if (!d) return null;
    const jeux = B.lister().jeux;
    let j = jeux.find((x) => x.present && x.fichier === d.fichier) || jeux.find((x) => x.present && x.id === d.id);
    if (!j) {
      const id = C.reconnaitre(d.fichier).id;
      const r = B.ajouter([d.fichier], { copier: TELEPHONE });
      if (r.erreurs.length) throw new Error(r.erreurs[0]);
      j = B.jeu(id);
    }
    return { id: j.id, ...B.lister() };
  });
  gerer('jeu:capture', async (id, url) => {
    const png = Buffer.from(String(url).split(',')[1] || '', 'base64');
    const heure = new Date().toLocaleString('sv-SE').replace(/:/g, '.');
    const nom = `${B.jeu(id).titre.replace(/[\\/:*?"<>|]/g, ' ').trim()} ${heure}.png`;
    if (TELEPHONE) {
      const r = await dialog.showSaveDialog(win, { defaultPath: nom, filters: [{ name: 'Image', extensions: ['png'] }] });
      if (r.canceled) return null;
      fs.writeFileSync(r.filePath, png);
      return nom;
    }
    const d = path.join(app.getPath('pictures'), 'Virtual GBA NDS');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, nom), png);
    return path.join(d, nom);
  });

  gerer('moteur', (nom) => {
    if (!MOTEURS.includes(nom)) throw new Error('Moteur inconnu.');
    return fs.readFileSync(path.join(__dirname, 'moteurs', nom + '.wasm'));
  });
  gerer('reglages', (patch) => {
    const r = B.regler(patch);
    if (patch && 'synchro' in patch) Synchro.tout();
    return r;
  });
  gerer('plein-ecran', (v) => win.setFullScreen(v === undefined ? !win.isFullScreen() : !!v));
  gerer('lien', (url) => {
    if (/^https:\/\//i.test(String(url))) shell.openExternal(url);
  });
}

/* ----------------------------------- Fenêtre ----------------------------------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: process.env.EDNID_THEME === 'light' ? '#f3f3f7' : '#0f1117',
    title: 'Virtual GBA / NDS',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  // La page enregistre la partie en cours avant que la fenêtre se ferme (3 s au plus)
  let pret = TELEPHONE;
  const fermer = () => {
    pret = true;
    if (win && !win.isDestroyed()) win.close();
  };
  win.on('close', (e) => {
    if (pret) return;
    e.preventDefault();
    win.webContents.send('fermeture');
    setTimeout(fermer, 3000);
  });
  win.webContents.on('render-process-gone', () => { pret = true; });
  ipcMain.removeAllListeners('ferme');
  ipcMain.on('ferme', fermer);
}

// Le logiciel s'appelait « Virtual GBA DS » : jeux et sauvegardes restent dans ce dossier
if (!TELEPHONE && app.getPath('userData') === path.join(app.getPath('appData'), app.getName())) app.setPath('userData', path.join(app.getPath('appData'), 'Virtual GBA DS'));

const seul = app.requestSingleInstanceLock();
if (!seul) app.quit();
app.on('second-instance', (_e, argv) => {
  if (!app.isReady()) return;
  demande = Ouverture.prendre(app.getPath('userData'), argv) || demande;
  // Rouvert pendant que la dernière partie finit de partir en ligne
  if (!win || win.isDestroyed()) createWindow();
  else if (demande) win.webContents.send('demande');
  if (win.isMinimized()) win.restore();
  win.focus();
  if (ednid) ednid.handleArgv(argv);
});

app.whenReady().then(() => {
  if (!seul) return;
  if (process.platform === 'win32') app.setAppUserModelId('com.ednidfactory.virtualgbads');
  B.init(path.join(app.getPath('userData'), 'data'));
  demande = Ouverture.prendre(app.getPath('userData'), process.argv);
  const moteurs = {};
  Synchro.init({
    bibliotheque: B,
    compte: () => ednidLink.getAccount(),
    appareil: TELEPHONE ? 'telephone' : process.platform === 'darwin' ? 'mac' : 'pc',
    // Une reprise exacte ne se relit que dans le même moteur
    moteur: (console) => {
      const nom = console === 'ds' ? 'melonds' : 'mgba';
      return (moteurs[nom] = moteurs[nom] || crypto.createHash('sha1').update(fs.readFileSync(path.join(__dirname, 'moteurs', nom + '.wasm'))).digest('hex').slice(0, 12));
    },
    prevenir: (bilan) => win && !win.isDestroyed() && win.webContents.send('synchro', bilan),
  });
  registerIpc();
  ednid = ednidLink.bindElectron({ ipcMain, getWindow: () => win, nativeImage });
  createWindow();
});
// La fenêtre se ferme tout de suite ; le logiciel attend que la dernière partie soit envoyée (20 s au plus)
app.on('window-all-closed', async () => {
  if (Synchro.occupee) await Promise.race([Synchro.finir(), new Promise((r) => setTimeout(r, 20000))]);
  if (!win || win.isDestroyed()) app.quit();
});
