'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const appel = async (canal, ...a) => {
  const r = await ipcRenderer.invoke(canal, ...a);
  if (!r.ok) throw new Error(r.erreur);
  return r.data;
};

// Launcher Ednid Factory : compte, thème, présence, « Reprendre », compteurs (src/ednid-link.js)
contextBridge.exposeInMainWorld('ednid', {
  prefs: () => ipcRenderer.invoke('ednid:prefs'),
  account: () => ipcRenderer.invoke('ednid:account'),
  presence: (a) => ipcRenderer.invoke('ednid:presence', a || null),
  resume: (r) => ipcRenderer.invoke('ednid:resume', r || null),
  takeResume: () => ipcRenderer.invoke('ednid:take-resume'),
  on: (ch, cb) => {
    if (['prefs', 'account', 'resume-open'].includes(ch)) ipcRenderer.on('ednid:' + ch, (_e, d) => cb(d));
  },
});

contextBridge.exposeInMainWorld('api', {
  etat: () => appel('etat'),
  actualiser: () => appel('biblio:actualiser'),
  ajouterFichiers: () => appel('biblio:fichiers'),
  ajouterDossier: () => appel('biblio:dossier'),
  deposer: (fichiers) => appel('biblio:deposer', [...fichiers].map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
  oublierDossier: (d) => appel('biblio:oublier-dossier', d),
  retirer: (id) => appel('biblio:retirer', id),
  renommer: (id, titre) => appel('biblio:renommer', id, titre),
  montrer: (id) => appel('biblio:montrer', id),
  pochette: (id) => appel('biblio:pochette', id),
  choisirPochette: (id, url) => appel('biblio:choisir-pochette', id, url),

  ouvrirJeu: (id) => appel('jeu:ouvrir', id),
  morceau: (id, debut, n) => appel('jeu:morceau', id, debut, n),
  fermerJeu: () => appel('jeu:fermer'),
  temps: (id, s) => appel('jeu:temps', id, s),
  sauver: (id, d) => appel('jeu:sauver', id, d),
  etats: (id) => appel('jeu:etats', id),
  ecrireEtat: (id, n, d, vignette) => appel('jeu:ecrire-etat', id, n, d, vignette),
  lireEtat: (id, n) => appel('jeu:lire-etat', id, n),
  importer: (id) => appel('jeu:importer', id),
  exporter: (id) => appel('jeu:exporter', id),
  synchroJeu: (id, delai) => appel('synchro:jeu', id, delai),
  synchroTout: () => appel('synchro:tout'),
  synchroVersions: (id) => appel('synchro:versions', id),
  synchroChoisir: (id, version) => appel('synchro:choisir', id, version),
  empreinte: (id) => appel('synchro:empreinte', id),
  surSynchro: (cb) => ipcRenderer.on('synchro', (_e, b) => cb(b)),
  demande: () => appel('demande'),
  surDemande: (cb) => ipcRenderer.on('demande', () => cb()),
  capture: (id, url) => appel('jeu:capture', id, url),

  moteur: (nom) => appel('moteur', nom),
  reglages: (patch) => appel('reglages', patch),
  pleinEcran: (v) => appel('plein-ecran', v),
  lien: (url) => appel('lien', url),
  surFermeture: (cb) => ipcRenderer.on('fermeture', () => cb()),
  ferme: () => ipcRenderer.send('ferme'),
});
