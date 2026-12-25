// Petites fonctions communes à app.js et jeu.js
'use strict';
window.S = { jeux: [], dossiers: [], reglages: {}, page: 'biblio', filtre: 'tous', recherche: '', synchro: { etat: 'attente', date: 0, erreur: '', conflits: [] } };
window.Outils = (() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let minuteur = 0;
  function toast(texte, erreur = false, ms = erreur ? 6000 : 2500) {
    const t = $('#toast');
    t.textContent = texte;
    t.classList.toggle('erreur', erreur);
    t.classList.toggle('hidden', !texte);
    clearTimeout(minuteur);
    minuteur = setTimeout(() => t.classList.add('hidden'), ms);
  }
  function confirmer(titre, texte, oui) {
    return new Promise((fait) => {
      const m = $('#modale');
      m.innerHTML = `<div class="voile" data-question="1"><div class="boite" role="alertdialog"><h2>${esc(titre)}</h2><p class="muted">${esc(texte)}</p><div class="choix"><button class="btn primary" data-r="1">${esc(oui)}</button><button class="btn" data-r="">Annuler</button></div></div></div>`;
      m.querySelector('.voile').addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (!b && !e.target.classList.contains('voile')) return;
        m.innerHTML = '';
        fait(!!(b && b.dataset.r));
      });
    });
  }
  function quand(date) {
    const d = new Date(date);
    const jours = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86400000);
    const heure = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    if (jours === 0) return `Aujourd’hui à ${heure}`;
    if (jours === 1) return `Hier à ${heure}`;
    return `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })} à ${heure}`;
  }
  return { $, esc, toast, confirmer, quand };
})();
