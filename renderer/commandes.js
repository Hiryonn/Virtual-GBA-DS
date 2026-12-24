// Clavier, manette et boutons à l'écran : tout devient un seul masque de boutons pour le moteur.
'use strict';
const Commandes = (() => {
  // Numéros des boutons dans moteur.js
  const NUMEROS = { b: 0, select: 2, start: 3, haut: 4, bas: 5, gauche: 6, droite: 7, a: 8, x: 9, y: 10, l: 11, r: 12 };
  const NOMS = { haut: 'Haut', bas: 'Bas', gauche: 'Gauche', droite: 'Droite', a: 'A', b: 'B', x: 'X', y: 'Y', l: 'L', r: 'R', start: 'Start', select: 'Select', accelerer: 'Accélérer (maintenir)', sauver: 'Sauvegarde rapide', charger: 'Reprise rapide', menu: 'Menu et pause' };
  const CLAVIER = { haut: 'ArrowUp', bas: 'ArrowDown', gauche: 'ArrowLeft', droite: 'ArrowRight', a: 'KeyX', b: 'KeyC', x: 'KeyS', y: 'KeyD', l: 'KeyQ', r: 'KeyE', start: 'Enter', select: 'Backspace', accelerer: 'Space', sauver: 'F5', charger: 'F8', menu: 'Escape' };
  // Place des boutons comme sur une console Nintendo (A à droite, B en bas)
  const MANETTE = { haut: 12, bas: 13, gauche: 14, droite: 15, a: 1, b: 0, x: 3, y: 2, l: 4, r: 5, start: 9, select: 8, accelerer: 7, menu: 16 };
  const NOMS_MANETTE = ['Bouton du bas', 'Bouton de droite', 'Bouton de gauche', 'Bouton du haut', 'L1 / LB', 'R1 / RB', 'L2 / LT', 'R2 / RT', 'Select', 'Start', 'Stick gauche', 'Stick droit', 'Croix haut', 'Croix bas', 'Croix gauche', 'Croix droite', 'Accueil'];

  let clavier = { ...CLAVIER };
  let manette = { ...MANETTE };
  let disposition = null; // nom des touches selon le clavier (AZERTY…)
  const touches = new Set(); // actions tenues au clavier
  const doigts = new Map(); // pointeur -> actions
  let actionsManette = new Set();
  let actif = false;
  let masque = 0;
  let ecoute = { masque() {}, action() {} };
  let capture = null; // { type, fait } : attend la nouvelle touche

  if (navigator.keyboard && navigator.keyboard.getLayoutMap) navigator.keyboard.getLayoutMap().then((m) => { disposition = m; }).catch(() => {});

  const SPECIALES = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Enter: 'Entrée', Backspace: 'Retour arrière', Space: 'Espace', Escape: 'Échap', ShiftLeft: 'Maj gauche', ShiftRight: 'Maj droite', ControlLeft: 'Ctrl gauche', ControlRight: 'Ctrl droite', AltLeft: 'Alt', Tab: 'Tab' };
  const nomTouche = (code) => (!code ? 'Aucune' : SPECIALES[code] || (disposition && disposition.get(code) || '').toUpperCase() || code.replace(/^(Key|Digit)/, '').replace('Numpad', 'Pavé '));
  const nomBouton = (n) => (n === null || n === undefined ? 'Aucun' : NOMS_MANETTE[n] || `Bouton ${n}`);

  function regler(r) {
    clavier = { ...CLAVIER, ...r.clavier };
    manette = { ...MANETTE, ...r.manette };
  }

  function recalculer() {
    let n = 0;
    for (const source of [touches, actionsManette, ...doigts.values()]) for (const a of source) if (a in NUMEROS) n |= 1 << NUMEROS[a];
    if (n === masque) return;
    masque = n;
    ecoute.masque(n);
  }
  const debut = (a) => { if (!(a in NUMEROS)) ecoute.action(a, true); };
  const fin = (a) => { if (!(a in NUMEROS)) ecoute.action(a, false); };

  const dansUnChamp = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range';
  window.addEventListener('keydown', (e) => {
    if (capture) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (capture.type === 'clavier') terminer(e.code);
      else if (e.code === 'Escape') terminer(undefined);
      return;
    }
    if (!actif || dansUnChamp(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const liste = Object.keys(clavier).filter((a) => clavier[a] === e.code);
    if (!liste.length) return;
    e.preventDefault();
    if (e.repeat) return;
    for (const a of liste) {
      touches.add(a);
      debut(a);
    }
    recalculer();
  }, true);
  window.addEventListener('keyup', (e) => {
    for (const a of Object.keys(clavier)) if (clavier[a] === e.code && touches.delete(a)) fin(a);
    recalculer();
  }, true);
  window.addEventListener('blur', relacher);

  function relacher() {
    for (const a of [...touches, ...actionsManette]) fin(a);
    touches.clear();
    doigts.clear();
    actionsManette.clear();
    recalculer();
  }

  /* ------------------------------------ Manette ------------------------------------ */
  let enfonces = new Set();
  function lireManettes() {
    const pads = [...navigator.getGamepads()].filter((p) => p && p.connected);
    const boutons = new Set();
    const nouvelles = new Set();
    for (const p of pads) {
      p.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.5) boutons.add(i); });
      const [x = 0, y = 0] = p.axes;
      if (x < -0.5) nouvelles.add('gauche');
      if (x > 0.5) nouvelles.add('droite');
      if (y < -0.5) nouvelles.add('haut');
      if (y > 0.5) nouvelles.add('bas');
    }
    if (capture && capture.type === 'manette') {
      for (const b of boutons) if (!enfonces.has(b)) { enfonces = boutons; return terminer(b); }
      enfonces = boutons;
      return;
    }
    enfonces = boutons;
    for (const [a, n] of Object.entries(manette)) if (boutons.has(n)) nouvelles.add(a);
    // En pause, seul le bouton du menu répond
    if (!actif) for (const a of [...nouvelles]) if (a !== 'menu') nouvelles.delete(a);
    for (const a of nouvelles) if (!actionsManette.has(a)) debut(a);
    for (const a of actionsManette) if (!nouvelles.has(a)) fin(a);
    actionsManette = nouvelles;
    recalculer();
  }
  let boucle = 0;
  const suivre = () => {
    clearInterval(boucle);
    const la = [...navigator.getGamepads()].some(Boolean);
    if (la) boucle = setInterval(lireManettes, 8);
  };
  window.addEventListener('gamepadconnected', () => { suivre(); ecoute.manette && ecoute.manette(true); });
  window.addEventListener('gamepaddisconnected', () => { suivre(); actionsManette.clear(); recalculer(); });

  /* ---------------------------------- Changer une touche ---------------------------------- */
  const attendre = (type) => new Promise((fait) => { capture = { type, fait }; });
  function terminer(v) {
    const c = capture;
    capture = null;
    c.fait(v);
  }

  /* --------------------------------- Boutons à l'écran --------------------------------- */
  const CROIX = '<svg viewBox="0 0 100 100"><path d="M35 5h30v30h30v30H65v30H35V65H5V35h30z"/><path class="fl" d="M50 13l7 10H43zM50 87l7-10H43zM13 50l10-7v14zM87 50l-10-7v14z"/></svg>';
  function creerTactile(el, console, vibrer) {
    const quatre = console === 'ds';
    const epaules = console === 'ds' || console === 'gba';
    el.className = `tactile ${console}`;
    el.innerHTML = `
      ${epaules ? '<div class="t-b epaule" data-b="l" style="grid-area:l">L</div><div class="t-b epaule" data-b="r" style="grid-area:r">R</div>' : ''}
      <div class="croix" style="grid-area:croix">${CROIX}</div>
      <div class="ronds ${quatre ? 'quatre' : 'deux'}" style="grid-area:ronds">
        ${quatre ? '<div class="t-b rond x" data-b="x">X</div><div class="t-b rond y" data-b="y">Y</div>' : ''}
        <div class="t-b rond b" data-b="b">B</div><div class="t-b rond a" data-b="a">A</div>
      </div>
      <div class="petits" style="grid-area:petits"><div class="t-b petit" data-b="select">Select</div><div class="t-b petit" data-b="start">Start</div></div>`;
    const croix = el.querySelector('.croix');
    const boutons = [...el.querySelectorAll('[data-b]')];
    const actionsA = (x, y) => {
      const c = croix.getBoundingClientRect();
      const dx = (x - c.left - c.width / 2) / (c.width / 2);
      const dy = (y - c.top - c.height / 2) / (c.height / 2);
      if (Math.abs(dx) < 1.35 && Math.abs(dy) < 1.35) {
        const s = new Set();
        if (Math.hypot(dx, dy) < 0.18) return s;
        const angle = Math.atan2(dy, dx) / (Math.PI / 4); // huit directions
        const k = (Math.round(angle) + 8) % 8;
        if ([7, 0, 1].includes(k)) s.add('droite');
        if ([1, 2, 3].includes(k)) s.add('bas');
        if ([3, 4, 5].includes(k)) s.add('gauche');
        if ([5, 6, 7].includes(k)) s.add('haut');
        return s;
      }
      // Bouton touché, avec un peu de marge ; entre A et B, les deux
      const s = new Set();
      for (const b of boutons) {
        const r = b.getBoundingClientRect();
        const m = b.classList.contains('rond') ? r.width * 0.16 : 8;
        if (x > r.left - m && x < r.right + m && y > r.top - m && y < r.bottom + m) s.add(b.dataset.b);
      }
      return s;
    };
    const montrer = () => {
      const tenus = new Set([...doigts.values()].flatMap((s) => [...s]));
      for (const b of boutons) b.classList.toggle('tenu', tenus.has(b.dataset.b));
      for (const d of ['haut', 'bas', 'gauche', 'droite']) croix.classList.toggle(d, tenus.has(d));
    };
    const suivreDoigt = (e) => {
      if (!e.isPrimary && !doigts.has(e.pointerId) && e.type === 'pointermove') return;
      const s = actionsA(e.clientX, e.clientY);
      const ancien = doigts.get(e.pointerId) || new Set();
      if (vibrer() && navigator.vibrate && [...s].some((a) => !ancien.has(a))) navigator.vibrate(8);
      doigts.set(e.pointerId, s);
      montrer();
      recalculer();
    };
    el.onpointerdown = (e) => {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
      doigts.set(e.pointerId, new Set());
      suivreDoigt(e);
    };
    el.onpointermove = (e) => doigts.has(e.pointerId) && suivreDoigt(e);
    el.onpointerup = el.onpointercancel = (e) => {
      doigts.delete(e.pointerId);
      montrer();
      recalculer();
    };
    el.oncontextmenu = (e) => e.preventDefault();
  }

  return {
    NOMS, CLAVIER, MANETTE, regler, creerTactile, attendre, nomTouche, nomBouton, relacher,
    ecouter: (e) => { ecoute = e; },
    activer(v) {
      if (!v) relacher();
      actif = v;
    },
    touche: (a) => clavier[a],
    bouton: (a) => manette[a],
    get enAttente() { return !!capture; },
    annuler: () => capture && terminer(undefined),
  };
})();
