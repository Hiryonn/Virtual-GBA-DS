'use strict';
(() => {
/* global EdnidUI, EdnidWhatsNew, Commandes, Jeu, Synchro */
const { S, api } = window;
const { $, esc, toast, confirmer, quand } = window.Outils;
const vue = $('#vue');
const NOMS_COURTS = { gb: 'GB', gbc: 'GBC', gba: 'GBA', ds: 'DS' };

function duree(s) {
  if (s < 60) return 'Moins d’une minute';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}
const sansAccents = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function majBiblio(r) {
  if (!r) return;
  S.jeux = r.jeux;
  S.dossiers = r.dossiers;
  afficher();
}
window.majBiblio = majBiblio;
async function tenter(promesse) {
  try {
    return await promesse;
  } catch (e) {
    toast(e.message, true);
    return null;
  }
}

/* ----------------------------------------- Bibliothèque ----------------------------------------- */
const pochettes = new Map(); // id -> { date, url }
const TEINTES = { gb: ['#7f8c4a', '#3f4a22'], gbc: ['#2fb5a5', '#175c74'], gba: ['#6b5be0', '#2f2a78'], ds: ['#8a94a8', '#3d4456'] };

function carte(j) {
  const [a, b] = TEINTES[j.console];
  return `<article class="carte" data-id="${j.id}">
    <button class="pochette" data-jouer="${j.id}" style="--a:${a};--b:${b}" aria-label="Jouer à ${esc(j.titre)}">
      <span class="cartouche">${j.icone ? '<canvas class="icone-ds" width="32" height="32"></canvas>' : `<b>${esc(j.titre.slice(0, 1).toUpperCase())}</b>`}</span>
      <span class="badge">${NOMS_COURTS[j.console]}</span>
      ${S.synchro.conflits.includes(j.id) ? '<span class="badge choisir">2 parties</span>' : ''}
      ${j.present ? '<span class="lecture"><svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg></span>' : '<span class="absent">Fichier introuvable</span>'}
    </button>
    <div class="carte-bas"><div class="carte-texte"><div class="carte-titre" title="${esc(j.titre)}">${esc(j.titre)}</div><div class="carte-info">${j.joue ? duree(j.temps) : 'Jamais lancé'}</div></div>
    <button class="icon-btn" data-options="${j.id}" title="Options"><svg class="i" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg></button></div>
  </article>`;
}

function vueBiblio() {
  if (!S.jeux.length) {
    vue.innerHTML = `<div class="page vide"><div class="vide-image"><svg viewBox="0 0 120 80" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"><rect x="12" y="8" width="38" height="62" rx="7"/><rect x="19" y="16" width="24" height="20" rx="2" fill="currentColor" stroke="none" opacity=".35"/><path d="M26 44v10M21 49h10M41 47h.01M37 53h.01" stroke-linecap="round"/><rect x="62" y="20" width="50" height="36" rx="10"/><rect x="75" y="27" width="24" height="17" rx="2" fill="currentColor" stroke="none" opacity=".35"/></svg></div>
      <h1>Ajoute tes jeux</h1>
      <p>Virtual GBA / NDS fait tourner les jeux Game Boy, Game Boy Color, Game Boy Advance et Nintendo DS. Aucun jeu n'est fourni : ajoute les fichiers <b>.gb</b>, <b>.gbc</b>, <b>.gba</b>, <b>.nds</b> ou <b>.zip</b> de tes cartouches.</p>
      <div class="vide-boutons"><button class="btn primary" data-action="fichiers">Choisir des fichiers</button><button class="btn" data-action="dossier">Choisir un dossier</button></div>
      ${S.telephone ? '' : '<p class="dim">Tu peux aussi les glisser ici.</p>'}</div>`;
    return;
  }
  const q = sansAccents(S.recherche);
  const tries = [...S.jeux].sort((a, b) => a.titre.localeCompare(b.titre, 'fr', { numeric: true }));
  const liste = tries.filter((j) => (S.filtre === 'tous' || j.console === S.filtre) && (!q || sansAccents(j.titre).includes(q)));
  const recents = [...S.jeux].filter((j) => j.joue && j.present).sort((a, b) => b.joue - a.joue).slice(0, 6);
  const consoles = Object.keys(NOMS_COURTS).filter((c) => S.jeux.some((j) => j.console === c));
  const accueil = !q && S.filtre === 'tous' && recents.length && S.jeux.length > 6;
  vue.innerHTML = `<div class="page">
    <div class="filtres">
      ${consoles.length > 1 ? ['tous', ...consoles].map((c) => `<button class="puce ${S.filtre === c ? 'active' : ''}" data-filtre="${c}">${c === 'tous' ? 'Tous' : Jeu.NOMS_CONSOLE[c]} <span>${c === 'tous' ? S.jeux.length : S.jeux.filter((j) => j.console === c).length}</span></button>`).join('') : ''}
    </div>
    ${accueil ? `<h2 class="section-title">Reprendre</h2><div class="grille">${recents.map(carte).join('')}</div><h2 class="section-title">Tous les jeux</h2>` : ''}
    ${liste.length ? `<div class="grille">${liste.map(carte).join('')}</div>` : '<p class="muted">Aucun jeu ne correspond à ta recherche.</p>'}
  </div>`;
  habiller();
}

// Icônes DS et dernières images des jeux
async function habiller() {
  for (const el of vue.querySelectorAll('.carte')) {
    const j = S.jeux.find((x) => x.id === el.dataset.id);
    const c = el.querySelector('.icone-ds');
    if (c) c.getContext('2d').putImageData(new ImageData(Uint8ClampedArray.from(atob(j.icone), (x) => x.charCodeAt(0)), 32, 32), 0, 0);
    if (!j.pochette) continue;
    let p = pochettes.get(j.id);
    if (!p || p.date !== j.pochette) {
      p = { date: j.pochette, url: await api.pochette(j.id).catch(() => '') };
      pochettes.set(j.id, p);
    }
    if (!p.url || !el.isConnected) continue;
    const img = new Image();
    img.src = p.url;
    img.alt = '';
    if (j.pochetteChoisie) img.className = 'choisie';
    el.querySelector('.cartouche').replaceWith(img);
  }
}

function annoncer(r) {
  if (!r) return;
  const n = r.ajoutes;
  const e = r.erreurs.length;
  let texte = n ? `${n} ${n > 1 ? 'jeux ajoutés' : 'jeu ajouté'}` : 'Aucun nouveau jeu';
  if (e) texte += `. ${e > 1 ? `${e} fichiers refusés, dont ` : ''}${r.erreurs[0]}`;
  toast(texte, !!e, e ? 7000 : 3000);
  S.filtre = 'tous';
  majBiblio(r);
}
const ajouterFichiers = async () => annoncer(await tenter(api.ajouterFichiers()));
const ajouterDossier = async () => annoncer(await tenter(api.ajouterDossier()));

function modale(html) {
  $('#modale').innerHTML = `<div class="voile"><div class="boite" role="dialog">${html}</div></div>`;
  const champ = $('#modale input[type="text"]');
  if (champ) champ.select();
}
const fermerModale = () => { $('#modale').innerHTML = ''; };

function choisirAjout() {
  modale(`<h2>Ajouter des jeux</h2><p class="muted">Fichiers acceptés : .gb, .gbc, .gba, .nds et .zip.</p>
    <div class="choix"><button class="btn primary" data-action="fichiers">Choisir des fichiers</button><button class="btn" data-action="dossier">Choisir un dossier</button></div>
    <p class="dim small">Un dossier est relu à chaque ouverture : les jeux que tu y mets apparaissent tout seuls.</p>`);
}
function options(id) {
  const j = S.jeux.find((x) => x.id === id);
  modale(`<h2>${esc(j.titre)}</h2><p class="muted">${Jeu.NOMS_CONSOLE[j.console]}${j.joue ? ` · ${duree(j.temps)} de jeu · ${quand(j.joue)}` : ''}</p>
    <div class="liste-options" data-id="${id}">
      <button data-option="renommer">Changer le nom</button>
      <button data-option="pochette">Choisir une image</button>
      ${j.pochetteChoisie ? '<button data-option="sans-pochette">Enlever l’image choisie</button>' : ''}
      ${S.reglages.synchro && j.present ? '<button data-option="versions">Sauvegardes en ligne</button>' : ''}
      <button data-option="importer">Importer une sauvegarde (.sav)</button>
      <button data-option="exporter">Exporter la sauvegarde</button>
      ${S.telephone ? '' : '<button data-option="montrer">Ouvrir l’emplacement du fichier</button>'}
      <button data-option="retirer" class="danger">Retirer de la bibliothèque</button>
    </div>`);
}
function choisirImage() {
  return new Promise((oui) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = 'image/*';
    i.onchange = async () => {
      const f = i.files[0];
      if (!f) return oui(null);
      try {
        const b = await createImageBitmap(f);
        const k = Math.min(1, 480 / Math.max(b.width, b.height));
        const c = document.createElement('canvas');
        [c.width, c.height] = [Math.round(b.width * k), Math.round(b.height * k)];
        c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
        oui(c.toDataURL('image/png'));
      } catch {
        toast('Cette image ne peut pas être lue.', true);
        oui(null);
      }
    };
    i.oncancel = () => oui(null);
    i.click();
  });
}
async function option(id, quoi) {
  const j = S.jeux.find((x) => x.id === id);
  if (quoi === 'renommer') {
    modale(`<h2>Changer le nom</h2><form id="formNom" data-id="${id}"><input type="text" class="input" value="${esc(j.titre)}" maxlength="120"><div class="choix"><button class="btn primary">Enregistrer</button><button type="button" class="btn" data-action="fermer">Annuler</button></div></form>`);
    return;
  }
  if (quoi === 'retirer') {
    if (await confirmer('Retirer ce jeu ?', S.telephone ? 'Sa copie dans Virtual GBA / NDS est supprimée. Tes sauvegardes sont gardées si tu l’ajoutes à nouveau.' : 'Le fichier du jeu et tes sauvegardes restent sur ton ordinateur.', 'Retirer')) majBiblio(await tenter(api.retirer(id)));
    return;
  }
  fermerModale();
  if (quoi === 'pochette') {
    const url = await choisirImage();
    if (url) majBiblio(await tenter(api.choisirPochette(id, url)));
  } else if (quoi === 'sans-pochette') majBiblio(await tenter(api.choisirPochette(id, null)));
  else if (quoi === 'importer') {
    if (await tenter(api.importer(id))) toast('Sauvegarde importée');
  } else if (quoi === 'exporter') {
    if (await tenter(api.exporter(id))) toast('Sauvegarde exportée');
  } else if (quoi === 'versions') Synchro.versions(id);
  else if (quoi === 'montrer') tenter(api.montrer(id));
}

/* ------------------------------------------- Commandes ------------------------------------------- */
function vueTouches() {
  const groupes = [['Croix', ['haut', 'bas', 'gauche', 'droite']], ['Boutons', ['a', 'b', 'x', 'y', 'l', 'r', 'start', 'select']], ['Raccourcis', ['accelerer', 'sauver', 'charger', 'menu']]];
  vue.innerHTML = `<div class="page etroite"><h1 class="page-title">Commandes</h1>
    <p class="page-sub">Clique sur une case, puis appuie sur la touche ou le bouton voulu. X et Y servent sur DS, L et R sur GBA et DS.</p>
    ${groupes.map(([nom, liste]) => `<h2 class="section-title">${nom}</h2><div class="panel table-touches"><div class="ligne tete"><span></span><span>Clavier</span><span>Manette</span></div>
      ${liste.map((a) => `<div class="ligne"><span>${Commandes.NOMS[a]}</span><button class="touche" data-type="clavier" data-a="${a}">${esc(Commandes.nomTouche(Commandes.touche(a)))}</button><button class="touche" data-type="manette" data-a="${a}">${esc(Commandes.nomBouton(Commandes.bouton(a)))}</button></div>`).join('')}</div>`).join('')}
    <p class="dim small">Le stick gauche de la manette fait aussi office de croix. F11 met en plein écran.</p>
    <button class="btn" data-action="touches-origine">Remettre les commandes d'origine</button></div>`;
}
async function changerTouche(b) {
  Commandes.annuler();
  const { type, a } = b.dataset;
  b.classList.add('attend');
  b.textContent = type === 'clavier' ? 'Appuie sur une touche…' : 'Appuie sur un bouton…';
  const v = await Commandes.attendre(type);
  if (v !== undefined) {
    const actuel = { ...S.reglages[type] };
    // La même touche ne sert qu'une fois : l'autre action la perd
    const lire = type === 'clavier' ? Commandes.touche : Commandes.bouton;
    for (const autre of Object.keys(Commandes.NOMS)) if (autre !== a && lire(autre) === v) actuel[autre] = null;
    actuel[a] = v;
    await regler({ [type]: actuel });
  }
  if (S.page === 'touches') vueTouches();
}

/* -------------------------------------------- Réglages -------------------------------------------- */
async function regler(patch) {
  const r = await tenter(api.reglages(patch));
  if (r) S.reglages = r;
  Commandes.regler(S.reglages);
}
function vueReglages() {
  const r = S.reglages;
  const choix = (nom, valeurs) => `<select class="select" data-reglage="${nom}">${Object.entries(valeurs).map(([k, v]) => `<option value="${k}" ${String(r[nom]) === k ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
  const coche = (nom) => `<input type="checkbox" class="coche" data-reglage="${nom}" ${r[nom] ? 'checked' : ''}>`;
  const ligne = (titre, aide, champ) => `<label class="reglage"><span><b>${titre}</b>${aide ? `<small>${aide}</small>` : ''}</span>${champ}</label>`;
  vue.innerHTML = `<div class="page etroite"><h1 class="page-title">Réglages</h1>
    <h2 class="section-title">Image</h2><div class="panel">
      ${ligne('Rendu', '', choix('image', { nette: 'Pixels nets', lisse: 'Lissé' }))}
      ${ligne('Taille entière', 'Tous les pixels ont la même taille, avec des bords noirs plus larges.', coche('entier'))}
      ${ligne('Écrans de la DS', '', choix('ecransDS', Jeu.DISPOSITIONS))}
      ${ligne('Boutons à l’écran', '', choix('tactile', { auto: 'Sur écran tactile', oui: 'Toujours', non: 'Jamais' }))}
      ${S.telephone ? ligne('Vibrations', 'Quand tu touches un bouton à l’écran.', coche('vibrations')) : ''}
    </div>
    <h2 class="section-title">Jeu</h2><div class="panel">
      ${ligne('Volume', '', `<input type="range" min="0" max="100" value="${r.volume}" data-reglage="volume">`)}
      ${ligne('Vitesse accélérée', '', choix('acceleration', { 2: '× 2', 3: '× 3', 4: '× 4', 6: '× 6' }))}
      ${ligne('Reprise automatique', 'Le jeu se rouvre exactement là où tu l’as quitté.', coche('reprise'))}
    </div>
    <h2 class="section-title">Sauvegardes en ligne</h2><div class="panel">
      ${ligne('Partager entre mes appareils', 'Ta partie te suit entre PC, Mac et téléphone, avec ton compte Ednid. Les emplacements 1 à 4 et les jeux restent sur chaque appareil.', coche('synchro'))}
      <div class="reglage"><span id="bilanSynchro" class="muted">${esc(Synchro.resume())}</span><button class="btn petit-btn" data-action="synchroniser">Synchroniser</button></div>
    </div>
    <h2 class="section-title">Dossiers de jeux</h2><div class="panel">
      ${S.dossiers.map((d) => `<div class="reglage"><span class="chemin">${esc(d)}</span><button class="btn petit-btn" data-oublier="${esc(d)}">Enlever</button></div>`).join('') || '<p class="muted">Aucun dossier suivi.</p>'}
      <button class="btn" data-action="dossier">Ajouter un dossier</button>
    </div>
    <h2 class="section-title">À propos</h2><div class="panel apropos">
      <p>Virtual GBA / NDS ${esc(S.version)}. Aucun jeu ni programme de Nintendo n'est fourni : utilise les copies de tes propres cartouches.</p>
      <p>Moteurs libres : <button class="lien" data-lien="https://github.com/libretro/mgba">mGBA</button> (MPL 2.0) pour GB, GBC et GBA, <button class="lien" data-lien="https://github.com/libretro/melonds">melonDS</button> (GPL 3) pour DS. Virtual GBA / NDS est un logiciel libre sous licence GPL 3.</p>
      <p class="dim small">Game Boy, Game Boy Advance et Nintendo DS sont des marques de Nintendo, qui n'est pas lié à ce logiciel.</p>
    </div></div>`;
}

/* -------------------------------------------- Navigation -------------------------------------------- */
function afficher() {
  for (const b of document.querySelectorAll('.nav-link')) b.classList.toggle('active', b.dataset.go === S.page);
  if (S.page === 'biblio') vueBiblio();
  else if (S.page === 'touches') vueTouches();
  else vueReglages();
}
function aller(page) {
  Commandes.annuler();
  S.page = page;
  vue.scrollTop = 0;
  afficher();
}
window.aller = aller;

document.addEventListener('click', (e) => {
  const c = (s) => e.target.closest(s);
  let b;
  if ((b = c('[data-go]'))) aller(b.dataset.go);
  else if ((b = c('[data-jouer]'))) Jeu.jouer(b.dataset.jouer);
  else if ((b = c('[data-options]'))) options(b.dataset.options);
  else if ((b = c('[data-option]'))) option(b.parentElement.dataset.id, b.dataset.option);
  else if ((b = c('[data-filtre]'))) {
    S.filtre = b.dataset.filtre;
    vueBiblio();
  } else if (c('#ajouter')) choisirAjout();
  else if ((b = c('[data-lien]'))) api.lien(b.dataset.lien);
  else if ((b = c('.touche'))) changerTouche(b);
  else if ((b = c('[data-oublier]'))) tenter(api.oublierDossier(b.dataset.oublier)).then(majBiblio);
  else if ((b = c('[data-action]'))) {
    const a = b.dataset.action;
    if (a !== 'touches-origine') fermerModale();
    if (a === 'fichiers') ajouterFichiers();
    if (a === 'dossier') ajouterDossier();
    if (a === 'synchroniser') Synchro.enFond();
    if (a === 'touches-origine') regler({ clavier: {}, manette: {} }).then(vueTouches);
  } else if (e.target.classList.contains('voile') && !e.target.dataset.question) fermerModale();
});
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'formNom') return;
  e.preventDefault();
  const r = await tenter(api.renommer(e.target.dataset.id, e.target.querySelector('input').value));
  fermerModale();
  majBiblio(r);
});
vue.addEventListener('change', (e) => {
  const nom = e.target.dataset.reglage;
  if (!nom) return;
  const v = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' || nom === 'acceleration' ? +e.target.value : e.target.value;
  regler({ [nom]: v });
});
$('#recherche').addEventListener('input', (e) => {
  S.recherche = e.target.value.trim();
  if (S.page !== 'biblio') S.page = 'biblio';
  afficher();
});
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#modale').innerHTML && !$('#modale .voile').dataset.question) fermerModale(); });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length && !Jeu.enCours) annoncer(await tenter(api.deposer(e.dataTransfer.files)));
});
api.surFermeture(async () => {
  await Jeu.quitter().catch(() => {});
  api.ferme();
});
api.surSynchro((b) => {
  const avant = S.synchro.conflits.join();
  S.synchro = b;
  if (S.page === 'reglages' && $('#bilanSynchro')) $('#bilanSynchro').textContent = Synchro.resume();
  if (S.page === 'biblio' && avant !== b.conflits.join() && !Jeu.enCours) afficher();
});

// Jeu demandé par ROM Library. La partie en cours est enregistrée comme à la fermeture avant de changer de jeu.
async function ouvrirDemande() {
  const r = await tenter(api.demande());
  if (!r) return;
  while (Jeu.occupe && !Jeu.enCours) await new Promise((f) => setTimeout(f, 200)); // un jeu est en train de s'ouvrir
  if (Jeu.enCours && Jeu.enCours.id === r.id) return;
  await Jeu.quitter();
  majBiblio(r);
  Jeu.jouer(r.id);
}
api.surDemande(ouvrirDemande);

/* -------------------------------------------- Démarrage -------------------------------------------- */
(async () => {
  Object.assign(S, await api.etat());
  document.documentElement.classList.toggle('telephone', S.telephone);
  Commandes.regler(S.reglages);
  EdnidUI.init({ accentVars: ['--accent'], softVar: '--accent-soft', accountEl: $('#ednidAccount') });
  try { EdnidWhatsNew.show({ appId: 'virtual-gba-ds', appName: 'Virtual GBA / NDS', version: S.version, openExternal: api.lien }); } catch { /* hors ligne */ }
  aller('biblio');
  if (window.ednid) window.ednid.resume(null).catch(() => {});
  const r = S.dossiers.length ? await tenter(api.actualiser()) : null; // nouveaux jeux dans les dossiers suivis
  if (r && !Jeu.enCours) majBiblio(r);
  await ouvrirDemande();
  Synchro.enFond();
})();
})();
