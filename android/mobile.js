'use strict';
// Virtual GBA / NDS sur téléphone : des icônes aux onglets, et la touche Retour d'Android.
/* global Jeu, S, aller */
(() => {
  const icones = {
    biblio: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
    touches: '<rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M8 10.5v4M6 12.5h4M15.5 14h.01M17.5 11.5h.01"/>',
    reglages: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  };
  for (const b of document.querySelectorAll('.nav-link')) {
    b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${icones[b.dataset.go]}</svg>`);
  }
  // La barre du haut crée un cadre qui retiendrait les onglets : ils en sortent
  document.body.append(document.querySelector('.nav'));

  window.ednidRetour = () => {
    const m = document.querySelector('#modale .voile');
    if (m) { m.click(); return true; }
    if (Jeu.retour()) return true;
    if (S.page !== 'biblio') { aller('biblio'); return true; }
    return false;
  };
})();
