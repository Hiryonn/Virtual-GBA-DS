// Le jeu en cours : écran, son, sauvegardes et menu de pause. Le moteur tourne dans console.js (Worker).
'use strict';
/* global Commandes, Synchro */
const Jeu = (() => {
  const { S, api } = window;
  const { $, esc, toast, confirmer, quand } = window.Outils;
  const majBiblio = (r) => window.majBiblio(r);
  const MO = 1024 * 1024;
  const NOMS_CONSOLE = { gb: 'Game Boy', gbc: 'Game Boy Color', gba: 'Game Boy Advance', ds: 'Nintendo DS' };
  const DISPOSITIONS = { auto: 'Automatique', dessus: 'L’un au-dessus de l’autre', cote: 'Côte à côte', haut: 'Grand écran du haut', bas: 'Grand écran du bas' };
  let J = null; // partie en cours
  let ouvrant = false;

  /* ------------------------------------ Dialogue avec le Worker ------------------------------------ */
  function demander(p, t, donnees = {}, transferts = []) {
    return new Promise((oui, non) => {
      const n = ++p.numero;
      p.attentes.set(n, { oui, non });
      p.ouvrier.postMessage({ t, n, ...donnees }, transferts);
    });
  }
  function recevoir(p, d) {
    if (d.t === 'image') {
      if (p.image) rendre(p, p.image);
      p.image = d;
      if (!p.dessin) p.dessin = requestAnimationFrame(() => dessiner(p));
    } else if (d.t === 'reponse') {
      const a = p.attentes.get(d.n);
      p.attentes.delete(d.n);
      if (!a) return;
      if (d.erreur) a.non(new Error(d.erreur));
      else a.oui(d.donnees);
    } else if (d.t === 'sauvegarde') {
      p.ecriture = p.ecriture.then(() => api.sauver(p.id, d.donnees)).catch((e) => toast(`La sauvegarde n'a pas pu être écrite : ${e.message}`, true));
    } else if (d.t === 'erreur') {
      toast(d.message, true);
      quitter({ sansEtat: true });
    }
  }
  const rendre = (p, i) => p.ouvrier.postMessage({ t: 'rendre', largeur: i.largeur, hauteur: i.hauteur, pixels: i.pixels }, [i.pixels]);

  /* --------------------------------------------- Écran --------------------------------------------- */
  function dessiner(p) {
    p.dessin = 0;
    const i = p.image;
    if (!i || p !== J) return;
    p.image = null;
    const ds = p.fiche.console === 'ds';
    const h = ds ? i.hauteur / 2 : i.hauteur;
    if (p.largeur !== i.largeur || p.hauteur !== h) {
      p.largeur = i.largeur;
      p.hauteur = h;
      for (const c of p.toiles) [c.width, c.height] = [i.largeur, h];
      disposer();
    }
    const octets = new Uint8ClampedArray(i.pixels);
    const n = i.largeur * h * 4;
    p.toiles.forEach((c, k) => c.getContext('2d', { alpha: false }).putImageData(new ImageData(octets.subarray(k * n, (k + 1) * n), i.largeur, h), 0, 0));
    p.vues++;
    rendre(p, i);
  }

  const tactileVisible = () => S.reglages.tactile === 'oui' || (S.reglages.tactile !== 'non' && (S.telephone || matchMedia('(pointer: coarse)').matches));

  // Place les écrans dans la fenêtre, et les boutons tactiles autour
  function disposer() {
    if (!J || !J.largeur) return;
    const el = $('#jeu');
    const tactile = tactileVisible();
    const portrait = innerHeight > innerWidth;
    el.classList.toggle('avec-tactile', tactile);
    el.classList.toggle('portrait', portrait);
    $('#tactile').classList.toggle('hidden', !tactile);
    const zone = $('#scene').getBoundingClientRect();
    const [W, H] = [zone.width, zone.height];
    const [l, h] = [J.largeur, J.hauteur];
    const ds = J.toiles.length === 2;
    let mode = S.reglages.ecransDS;
    if (mode === 'auto') mode = W > H * 1.2 ? 'cote' : 'dessus';
    // Rectangles en pixels du jeu : [x, y, échelle] pour chaque écran
    let places = [[0, 0, 1]];
    let total = [l, h];
    if (ds && mode === 'dessus') [places, total] = [[[0, 0, 1], [0, h, 1]], [l, h * 2]];
    if (ds && mode === 'cote') [places, total] = [[[0, 0, 1], [l, 0, 1]], [l * 2, h]];
    if (ds && (mode === 'haut' || mode === 'bas')) {
      const large = W > H;
      const grand = [0, 0, 2];
      const petit = large ? [l * 2, h, 1] : [l / 2, h * 2, 1];
      places = mode === 'haut' ? [grand, petit] : [petit, grand];
      total = large ? [l * 3, h * 2] : [l * 2, h * 3];
    }
    let k = Math.min(W / total[0], H / total[1]);
    const dpr = devicePixelRatio || 1;
    if (S.reglages.entier && k * dpr >= 1) k = Math.floor(k * dpr) / dpr;
    const x0 = (W - total[0] * k) / 2;
    const y0 = tactile && portrait ? 0 : (H - total[1] * k) / 2;
    places.forEach(([x, y, e], n) => {
      Object.assign(J.toiles[n].style, { left: `${x0 + x * k}px`, top: `${y0 + y * k}px`, width: `${l * k * e}px`, height: `${h * k * e}px`, imageRendering: S.reglages.image === 'lisse' ? 'auto' : 'pixelated' });
    });
  }
  window.addEventListener('resize', () => requestAnimationFrame(disposer));

  function vignette() {
    const [a, b] = J.toiles;
    const c = document.createElement('canvas');
    [c.width, c.height] = [a.width, a.height * (b ? 2 : 1)];
    const x = c.getContext('2d');
    x.drawImage(a, 0, 0);
    if (b) x.drawImage(b, 0, a.height);
    return c.toDataURL('image/png');
  }

  /* ---------------------------------------------- Son ---------------------------------------------- */
  async function ouvrirSon(p) {
    try {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      p.ctx = ctx;
      await ctx.audioWorklet.addModule('son.js');
      const noeud = new AudioWorkletNode(ctx, 'ednid-son', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { frequence: p.frequence } });
      const canal = new MessageChannel();
      noeud.port.postMessage({ port: canal.port1 }, [canal.port1]);
      p.ouvrier.postMessage({ t: 'son', port: canal.port2 }, [canal.port2]);
      p.gain = ctx.createGain();
      noeud.connect(p.gain).connect(ctx.destination);
      p.noeud = noeud;
      volume();
    } catch (e) {
      console.warn('Son indisponible', e);
    }
  }
  function volume() {
    if (J && J.gain) J.gain.gain.value = (S.reglages.volume / 100) ** 1.6;
  }

  /* -------------------------------------------- Ouvrir -------------------------------------------- */
  // Chaque morceau va droit dans la mémoire du moteur : la page ne garde jamais le jeu entier
  async function lireCartouche(p, taille, avancement) {
    const pas = 4 * MO;
    for (let d = 0; d < taille; d += pas) {
      const octets = await api.morceau(p.id, d, Math.min(pas, taille - d));
      await demander(p, 'morceau', { debut: d, octets });
      avancement(Math.min(1, (d + pas) / taille));
    }
  }

  async function jouer(id) {
    if (J || ouvrant) return;
    const fiche = S.jeux.find((j) => j.id === id);
    if (!fiche) return;
    ouvrant = true;
    const pret = await Synchro.avant(fiche).catch(() => true);
    if (!pret) {
      ouvrant = false;
      return;
    }
    const ds = fiche.console === 'ds';
    const moteur = ds ? 'melonds' : 'mgba';
    const toiles = [$('#ecran1'), ...(ds ? [$('#ecran2')] : [])];
    const p = { id, fiche, toiles, numero: 0, attentes: new Map(), ecriture: Promise.resolve(), vues: 0, temps: 0, depuis: 0, enPause: true };
    for (const c of toiles) c.getContext('2d', { alpha: false }).clearRect(0, 0, c.width, c.height);
    $('#ecran2').classList.toggle('hidden', !ds);
    $('[data-jeu="ecrans"]').classList.toggle('hidden', !ds);
    $('#titreJeu').textContent = fiche.titre;
    $('#jeu').classList.remove('hidden');
    document.body.classList.add('en-jeu');
    if (S.telephone) api.pleinEcran(true).catch(() => {});
    toast('Ouverture du jeu…');
    try {
      const o = await api.ouvrirJeu(id);
      const etat = o.reprise ? await api.lireEtat(id, 'auto') : null;
      const wasm = await api.moteur(moteur);
      p.ouvrier = new Worker('console.js');
      p.ouvrier.onmessage = (e) => recevoir(p, e.data);
      p.ouvrier.onerror = (e) => recevoir(p, { t: 'erreur', message: `Le jeu n'a pas pu démarrer : ${e.message || 'moteur illisible'}` });
      J = p;
      await demander(p, 'preparer', { moteur, wasm, taille: o.taille });
      await lireCartouche(p, o.taille, (v) => o.taille > 16 * MO && toast(`Ouverture du jeu… ${Math.round(v * 100)} %`));
      Object.assign(p, await demander(p, 'charger', { ext: o.ext, sauvegarde: o.sauvegarde, etat }));
      Commandes.creerTactile($('#tactile'), fiche.console, () => S.reglages.vibrations);
      await ouvrirSon(p);
      reprendre();
      const message = pret.message || (p.repris ? 'Reprise là où tu t’étais arrêté' : '');
      toast(message, false, pret.message ? 5000 : 2500);
      p.garde = setInterval(() => !p.enPause && garderReprise(p), 60000);
      if (window.ednid) window.ednid.presence({ details: fiche.titre, state: NOMS_CONSOLE[fiche.console] }).catch(() => {});
    } catch (e) {
      if (p.ouvrier) p.ouvrier.terminate();
      if (p.ctx) p.ctx.close();
      J = null;
      fermerEcran();
      api.fermerJeu().catch(() => {});
      toast(e.message, true);
    } finally {
      ouvrant = false;
    }
  }

  /* ----------------------------------------- Pause et reprise ----------------------------------------- */
  function compterTemps(p) {
    if (p.depuis) p.temps += (Date.now() - p.depuis) / 1000;
    p.depuis = 0;
    const s = Math.floor(p.temps);
    p.temps -= s;
    return s ? api.temps(p.id, s).catch(() => {}) : Promise.resolve();
  }
  function reprendre() {
    if (!J) return;
    fermerMenu();
    J.enPause = false;
    J.depuis = Date.now();
    J.ouvrier.postMessage({ t: 'marche' });
    if (J.ctx) J.ctx.resume().catch(() => {});
    Commandes.activer(true);
    if (document.activeElement) document.activeElement.blur();
    montrerBarre();
  }
  async function pause() {
    if (!J || J.enPause) return;
    const p = J;
    p.enPause = true;
    Commandes.activer(false);
    if (p.ctx) p.ctx.suspend().catch(() => {});
    if (p.noeud) p.noeud.port.postMessage('vider');
    compterTemps(p);
    await demander(p, 'pause');
  }
  // Reprise automatique : état complet, écrit à la fermeture et chaque minute
  async function garderReprise(p) {
    if (!p.vues) return;
    const image = vignette();
    const etat = await demander(p, 'etat');
    await p.ecriture;
    await api.ecrireEtat(p.id, 'auto', etat, image);
  }

  function fermerEcran() {
    Commandes.activer(false);
    fermerMenu();
    $('#jeu').classList.add('hidden');
    document.body.classList.remove('en-jeu');
    if (S.telephone) api.pleinEcran(false).catch(() => {});
  }
  let depart = null;
  function quitter(o = {}) {
    if (!J) return depart || Promise.resolve();
    if (!depart) depart = partir(o).finally(() => { depart = null; });
    return depart;
  }
  async function partir({ sansEtat = false } = {}) {
    const p = J;
    clearInterval(p.garde);
    try {
      if (!sansEtat) {
        await pause();
        await garderReprise(p);
      }
    } catch (e) {
      toast(e.message, true);
    }
    await p.ecriture;
    await compterTemps(p);
    p.ouvrier.terminate();
    if (p.ctx) p.ctx.close().catch(() => {});
    J = null;
    fermerEcran();
    if (window.ednid) window.ednid.presence(null).catch(() => {});
    majBiblio(await api.fermerJeu().catch(() => null));
  }

  /* ------------------------------------------ Sauvegardes ------------------------------------------ */
  async function sauver(n) {
    const p = J;
    try {
      const image = vignette();
      await api.ecrireEtat(p.id, n, await demander(p, 'etat'), image);
      toast(`Enregistré dans l'emplacement ${n}`);
    } catch (e) {
      toast(e.message, true);
    }
  }
  async function charger(n) {
    const p = J;
    try {
      const etat = await api.lireEtat(p.id, n);
      if (!etat) return void toast(`L'emplacement ${n} est vide`);
      await demander(p, 'remettre', { etat });
      if (p.noeud) p.noeud.port.postMessage('vider');
      toast(`Emplacement ${n} repris`);
      return true;
    } catch (e) {
      toast(e.message, true);
    }
  }

  function accelerer(v) {
    if (!J) return;
    J.rapide = v;
    J.ouvrier.postMessage({ t: 'vitesse', valeur: v ? S.reglages.acceleration : 1 });
    $('[data-jeu="vitesse"]').classList.toggle('actif', v);
    $('#jeu').classList.toggle('rapide', v);
  }

  /* --------------------------------------------- Menu --------------------------------------------- */
  const menuOuvert = () => !$('#menuJeu').classList.contains('hidden');
  function fermerMenu() {
    $('#menuJeu').classList.add('hidden');
    $('#menuJeu').innerHTML = '';
  }
  async function ouvrirMenu() {
    if (!J || J.enPause) return;
    const p = J;
    await pause();
    const etats = await api.etats(p.id);
    if (J !== p) return;
    const ds = p.fiche.console === 'ds';
    $('#menuJeu').innerHTML = `
      <div class="menu-boite" role="dialog" aria-label="Menu du jeu">
        <div class="menu-tete"><div><h2>${esc(p.fiche.titre)}</h2><p>${NOMS_CONSOLE[p.fiche.console]}</p></div><button class="btn primary" data-m="reprendre">Reprendre</button></div>
        <h3>Sauvegardes rapides</h3>
        <div class="etats ${ds ? 'ds' : ''}">${etats.map((e) => `
          <div class="etat">
            <div class="etat-image">${e.image ? `<img src="${e.image}" alt="">` : '<span>Vide</span>'}</div>
            <div class="etat-date">${e.date ? quand(e.date) : `Emplacement ${e.n}`}</div>
            <div class="etat-boutons"><button class="btn petit-btn" data-m="sauver" data-n="${e.n}">Enregistrer</button><button class="btn petit-btn" data-m="charger" data-n="${e.n}" ${e.date ? '' : 'disabled'}>Reprendre</button></div>
          </div>`).join('')}</div>
        <div class="menu-reglages">
          <label>Volume <input type="range" id="mVolume" min="0" max="100" value="${S.reglages.volume}"></label>
          ${ds ? `<label>Écrans <select id="mEcrans" class="select">${Object.entries(DISPOSITIONS).map(([k, v]) => `<option value="${k}" ${k === S.reglages.ecransDS ? 'selected' : ''}>${v}</option>`).join('')}</select></label>` : ''}
        </div>
        <div class="menu-actions">
          <button class="btn" data-m="capture">Capture d'écran</button>
          <button class="btn" data-m="recommencer">Redémarrer le jeu</button>
          <button class="btn" data-m="quitter">Quitter le jeu</button>
        </div>
        <p class="menu-aide">Les sauvegardes faites dans le jeu lui-même sont gardées toutes seules.</p>
      </div>`;
    $('#menuJeu').classList.remove('hidden');
  }
  $('#menuJeu').addEventListener('input', async (e) => {
    if (e.target.id === 'mVolume') {
      S.reglages.volume = +e.target.value;
      volume();
    }
    if (e.target.id === 'mEcrans') {
      S.reglages.ecransDS = e.target.value;
      disposer();
    }
  });
  $('#menuJeu').addEventListener('change', () => api.reglages({ volume: S.reglages.volume, ecransDS: S.reglages.ecransDS }).catch(() => {}));
  $('#menuJeu').addEventListener('click', async (e) => {
    if (e.target.id === 'menuJeu') return reprendre();
    const b = e.target.closest('[data-m]');
    if (!b || !J) return;
    const a = b.dataset.m;
    if (a === 'reprendre') reprendre();
    else if (a === 'quitter') quitter();
    else if (a === 'sauver') {
      await sauver(b.dataset.n);
      reprendre();
    } else if (a === 'charger') {
      if (await charger(b.dataset.n)) reprendre();
    } else if (a === 'recommencer') {
      if (!(await confirmer('Redémarrer le jeu ?', 'Tu reviens à l’écran titre. Ce que tu as sauvegardé dans le jeu est gardé.', 'Redémarrer'))) return;
      await demander(J, 'recommencer');
      reprendre();
    } else if (a === 'capture') {
      try {
        const ou = await api.capture(J.id, vignette());
        if (ou) toast(`Capture enregistrée : ${ou}`, false, 5000);
      } catch (err) {
        toast(err.message, true);
      }
    }
  });

  /* -------------------------------------------- Barre -------------------------------------------- */
  let cache = 0;
  function montrerBarre() {
    $('#jeu').classList.remove('barre-cachee');
    clearTimeout(cache);
    cache = setTimeout(() => $('#jeu').classList.add('barre-cachee'), 2500);
  }
  $('#jeu').addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') montrerBarre(); });
  $('#barre').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-jeu]');
    if (!b || !J) return;
    b.blur();
    const a = b.dataset.jeu;
    if (a === 'quitter') quitter();
    if (a === 'menu') ouvrirMenu();
    if (a === 'vitesse') accelerer(!J.rapide);
    if (a === 'plein') api.pleinEcran();
    if (a === 'ecrans') {
      const liste = Object.keys(DISPOSITIONS);
      const suivant = liste[(liste.indexOf(S.reglages.ecransDS) + 1) % liste.length];
      S.reglages = await api.reglages({ ecransDS: suivant });
      disposer();
      toast(`Écrans : ${DISPOSITIONS[suivant].toLowerCase()}`);
    }
  });

  /* ------------------------------------------- Stylet DS ------------------------------------------- */
  const bas = $('#ecran2');
  const point = (e) => {
    const r = bas.getBoundingClientRect();
    const borne = (v) => Math.max(0, Math.min(0.999, v));
    J.ouvrier.postMessage({ t: 'stylet', point: { x: borne((e.clientX - r.left) / r.width), y: borne((e.clientY - r.top) / r.height) } });
  };
  bas.addEventListener('pointerdown', (e) => {
    if (!J || J.enPause || e.button) return;
    e.preventDefault();
    bas.setPointerCapture(e.pointerId);
    bas.dataset.doigt = e.pointerId;
    point(e);
  });
  bas.addEventListener('pointermove', (e) => { if (J && bas.dataset.doigt === String(e.pointerId)) point(e); });
  for (const t of ['pointerup', 'pointercancel']) {
    bas.addEventListener(t, (e) => {
      if (bas.dataset.doigt !== String(e.pointerId)) return;
      delete bas.dataset.doigt;
      if (J) J.ouvrier.postMessage({ t: 'stylet', point: null });
    });
  }

  /* ------------------------------------------- Commandes ------------------------------------------- */
  Commandes.ecouter({
    masque(n) { if (J && J.ouvrier) J.ouvrier.postMessage({ t: 'boutons', masque: n }); },
    action(a, debut) {
      if (!J) return;
      if (a === 'accelerer') accelerer(debut);
      else if (!debut) return;
      else if (a === 'menu') retour();
      else if (a === 'sauver') sauver('1');
      else if (a === 'charger') charger('1');
    },
    manette(la) { if (la) toast('Manette connectée'); },
  });
  // Échap, touche Retour d'Android ou bouton de la manette
  function retour() {
    if (!J) return false;
    if (menuOuvert()) reprendre();
    else ouvrirMenu();
    return true;
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F11') {
      e.preventDefault();
      api.pleinEcran();
    } else if (e.key === 'Escape' && J && menuOuvert() && !$('#modale').innerHTML) {
      e.preventDefault();
      reprendre();
    }
  });

  // Téléphone en veille ou autre application : on met en pause et on garde la partie
  document.addEventListener('visibilitychange', async () => {
    if (!document.hidden || !J || J.enPause || !S.telephone) return;
    const p = J;
    await ouvrirMenu();
    if (J !== p) return;
    await garderReprise(p).catch(() => {});
    Synchro.envoyer(p.id); // Android peut arrêter le logiciel : la partie part tout de suite
  });

  return { jouer, quitter, retour, disposer, volume, NOMS_CONSOLE, DISPOSITIONS, get enCours() { return J; }, get occupe() { return !!J || ouvrant; } };
})();
