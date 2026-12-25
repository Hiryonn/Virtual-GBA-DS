// Sauvegardes partagées entre les appareils : ce que la page demande et montre (le reste est dans src/synchro.js).
'use strict';
/* global Jeu */
const Synchro = (() => {
  const { S, api } = window;
  const { $, esc, toast, quand } = window.Outils;
  const APPAREILS = { pc: 'PC', mac: 'Mac', telephone: 'Téléphone' };

  // Le jeu est lu en entier une seule fois, pour ne jamais mêler les parties de deux versions modifiées
  async function empreinte(j) {
    if (!j.complet) j.complet = await api.empreinte(j.id);
  }

  /* -------------------------------------- Choix d'une version -------------------------------------- */
  // Renvoie true si une version a été choisie et mise en place
  async function montrer(id, conflit) {
    const j = S.jeux.find((x) => x.id === id);
    const fermee = { v: false };
    $('#modale').innerHTML = `<div class="voile" data-question="1"><div class="boite large" role="dialog">
      <h2>${conflit ? 'Quelle partie continuer ?' : 'Sauvegardes en ligne'}</h2>
      <p class="muted">${conflit ? `Tu as joué à ${esc(j.titre)} sur deux appareils sans qu’ils se synchronisent. Choisis la partie à continuer : l’autre reste un mois dans les options du jeu, sous « Sauvegardes en ligne ».` : `${esc(j.titre)} : tu peux revenir à une partie précédente, sur tous tes appareils.`}</p>
      <div class="versions"><p class="muted">Chargement…</p></div>
      <div class="choix"><button class="btn" data-v="">${conflit ? 'Plus tard' : 'Fermer'}</button></div></div></div>`;
    const voile = $('#modale .voile');
    const choix = new Promise((oui) => voile.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (b || e.target === voile) oui(b ? b.dataset.v : '');
    }));
    choix.then(() => { fermee.v = true; });
    api.synchroVersions(id).then((liste) => {
      if (fermee.v) return;
      const vues = conflit ? liste.filter((v) => v.tete) : liste;
      voile.querySelector('.versions').innerHTML = vues.map((v) => `<div class="version">
        <div class="etat-image">${v.image ? `<img src="${v.image}" alt="">` : '<span>Sans image</span>'}</div>
        <b>${APPAREILS[v.appareil]}</b><span class="etat-date">${quand(v.date)}</span>
        ${v.ici && !conflit ? '<span class="actuelle">Partie actuelle</span>' : `<button class="btn petit-btn ${conflit ? 'primary' : ''}" data-v="${v.id}">Continuer celle-ci</button>`}
      </div>`).join('') || '<p class="muted">Aucune sauvegarde en ligne pour ce jeu.</p>';
    }, (e) => { if (!fermee.v) voile.querySelector('.versions').innerHTML = `<p class="muted">${esc(e.message)}</p>`; });
    const version = await choix;
    if (!version) {
      $('#modale').innerHTML = '';
      return false;
    }
    voile.querySelector('.versions').innerHTML = '<p class="muted">Mise en place…</p>';
    voile.querySelector('.choix').remove();
    try {
      window.majBiblio(await api.synchroChoisir(id, version));
      return true;
    } catch (e) {
      toast(e.message, true);
      return false;
    } finally {
      $('#modale').innerHTML = '';
    }
  }
  async function versions(id) {
    const j = S.jeux.find((x) => x.id === id);
    try {
      if (!j.complet) toast('Lecture du jeu…', false, 60000);
      await empreinte(j);
      toast('');
      if (await montrer(id, false)) toast('Partie mise en place');
    } catch (e) {
      toast(e.message, true);
    }
  }

  /* ---------------------------------------- Autour du jeu ---------------------------------------- */
  // Avant d'ouvrir : la partie la plus récente arrive d'abord. Renvoie false s'il ne faut pas ouvrir le jeu.
  // Sans réseau ou sans compte, on joue avec la partie de cet appareil.
  async function avant(j) {
    if (!S.reglages.synchro || S.synchro.etat === 'deconnecte') return true;
    try {
      if (!j.complet && j.taille > 16 * 1024 * 1024) toast('Première ouverture : lecture du jeu…', false, 60000);
      await empreinte(j);
      if (navigator.onLine) toast('Recherche de ta dernière partie…', false, 10000);
      const r = await api.synchroJeu(j.id, 10000);
      toast('');
      if (r.etat === 'conflit') return await montrer(j.id, true);
      if (r.etat === 'recu') return { message: `Partie récupérée depuis ton ${r.appareil === 'telephone' ? 'téléphone' : APPAREILS[r.appareil]}${r.sansReprise ? '. Elle repart de la dernière sauvegarde faite dans le jeu, car les deux appareils n’ont pas la même version du logiciel' : ''}` };
      if (r.etat === 'hors-ligne' || r.etat === 'lente') return { message: 'Sans connexion : tu joues avec la partie de cet appareil' };
    } catch (e) {
      console.warn(e);
    }
    return true;
  }

  // Au démarrage, au retour sur le logiciel ou du réseau : tous les jeux déjà joués ici
  let encours = false;
  let derniere = 0;
  async function enFond() {
    if (encours || !S.reglages.synchro || Jeu.occupe) return;
    encours = true;
    derniere = Date.now();
    try {
      const r = await api.synchroTout();
      let nouveaux = false;
      if (r.etat === 'ok') {
        for (const j of S.jeux.filter((x) => x.joue && x.present && !x.complet)) {
          if (Jeu.occupe) break;
          await empreinte(j);
          nouveaux = true;
        }
      }
      const s = nouveaux && !Jeu.occupe ? await api.synchroTout() : r;
      if (!Jeu.occupe && ((r.recus || []).length || (s.recus || []).length)) window.majBiblio(await api.etat());
    } catch (e) {
      console.warn(e);
    } finally {
      encours = false;
    }
  }
  const revenir = () => { if (!document.hidden && Date.now() - derniere > 60000) enFond(); };
  window.addEventListener('focus', revenir);
  document.addEventListener('visibilitychange', revenir);
  window.addEventListener('online', () => { derniere = 0; enFond(); });

  function resume() {
    const b = S.synchro;
    const n = b.conflits.length;
    return {
      attente: 'Première synchronisation à venir.',
      coupee: 'Tes parties restent sur cet appareil.',
      deconnecte: S.telephone ? 'Connecte-toi à ton compte dans l’application Ednid Factory, puis rouvre ce logiciel.' : 'Connecte-toi à ton compte dans Ednid Factory, puis ouvre ce logiciel depuis Ednid Factory.',
      'hors-ligne': 'Pas de connexion. Tes parties partiront dès qu’elle revient.',
      erreur: b.erreur,
      ok: n ? `${n > 1 ? `${n} jeux ont` : 'Un jeu a'} deux parties différentes : ouvre-${n > 1 ? 'les' : 'le'} pour choisir.` : `À jour. Dernière synchronisation : ${b.date ? quand(b.date).toLowerCase() : 'jamais'}.`,
    }[b.etat];
  }
  return { avant, enFond, versions, resume, envoyer: (id) => api.synchroJeu(id).catch(() => {}) };
})();
