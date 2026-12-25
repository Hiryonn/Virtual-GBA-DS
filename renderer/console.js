// Worker : fait tourner le jeu sans gêner la page. Le son part directement vers son.js.
'use strict';
/* global EdnidMoteur, MoteurMGBA, MoteurMelonDS */
importScripts('moteur.js');

let m = null;
let son = null; // port vers la sortie audio
let marche = false;
let vitesse = 1;
let dette = 0; // images en retard
let avant = 0;
let numero = 0;
let minuteur = 0;
const libres = []; // images rendues par la page, à réutiliser

/* ------------------------------ Compression des états ------------------------------ */
const passer = async (d, flux) => new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(flux)).arrayBuffer());
const compresser = (d) => passer(d, new CompressionStream('gzip'));
const decompresser = (d) => passer(d, new DecompressionStream('gzip'));

/* ------------------------------------- Marche ------------------------------------- */
function envoyerImage() {
  const i = m.image;
  if (!i || !m.nouvelle) return;
  m.image = null;
  postMessage({ t: 'image', largeur: i.largeur, hauteur: i.hauteur, pixels: i.pixels.buffer }, [i.pixels.buffer]);
}
function image(visible, suivante) {
  m.dessiner = visible;
  m.nouvelle = false;
  if (visible && !m.image) {
    const l = libres.pop();
    if (l) m.image = l;
  }
  m.avancer(suivante);
  const sons = m.prendreSon();
  if (vitesse === 1) envoyerSons(sons);
  else if (sonDu >= 1) {
    sonDu--;
    envoyerSons(sons);
  } else coupe = true;
}
// En accéléré, on garde juste assez d'images sonores pour le temps écoulé : le son reste à la bonne hauteur, sans trou
let sonDu = 0;
let coupe = false; // du son vient d'être sauté
let fin = [0, 0];
function envoyerSons(sons) {
  for (const s of sons) {
    if (!s.length) continue;
    if (coupe) {
      // Raccord en douceur avec le dernier son envoyé : évite les claquements
      const ecart = [fin[0] - s[0], fin[1] - s[1]];
      const n = Math.min(256, s.length);
      for (let i = 0; i < n; i++) s[i] = Math.max(-32768, Math.min(32767, s[i] + ecart[i & 1] * (1 - i / n)));
      coupe = false;
    }
    fin = [s[s.length - 2], s[s.length - 1]];
    if (son) son.postMessage(s, [s.buffer]);
  }
}

const LOT = 30; // ms de calcul au plus entre deux images montrées
function tour() {
  if (!marche) return;
  const t = performance.now();
  const ecoule = ((t - avant) * m.ips) / 1000;
  dette = Math.min(dette + ecoule * vitesse, 6 * vitesse); // jamais de rattrapage à l'infini
  sonDu = Math.min(sonDu + ecoule, 6);
  avant = t;
  let enRetard = false;
  try {
    // En accéléré, une image montrée par image normale suffit : les autres ne sont pas dessinées
    if (dette >= vitesse) {
      let reste = Math.floor(dette);
      for (let faites = 0; reste; faites++) {
        // S'il n'y a plus le temps, encore deux images : une pour préparer, une à montrer
        const passe = performance.now() - t;
        if (faites && reste > 2 && passe + (2 * passe) / faites > LOT) {
          enRetard = true;
          reste = 2;
        }
        reste--;
        dette--;
        image(!reste, reste === 1);
      }
      envoyerImage();
      if (enRetard) dette = Math.min(dette, vitesse);
    }
  } catch (e) {
    marche = false;
    postMessage({ t: 'erreur', message: "Le jeu s'est arrêté. " + enClair(e) });
    return;
  }
  minuteur = setTimeout(tour, enRetard ? 0 : 3);
}
function demarrer() {
  if (marche || !m) return;
  marche = true;
  avant = performance.now();
  dette = vitesse;
  sonDu = 0;
  tour();
}
function arreter() {
  marche = false;
  clearTimeout(minuteur);
}

/* ----------------------------- Sauvegarde de la cartouche ----------------------------- */
let gardee = null; // déjà sur le disque
let vue = null; // au dernier passage
const pareil = (a, b) => {
  if (!a || !b || a.length !== b.length) return a === b;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
// Le jeu écrit en plusieurs fois : on attend une seconde sans changement, sauf à la fermeture
function surveiller(toutDeSuite) {
  if (!m) return;
  if (toutDeSuite) m.viderSauvegarde();
  const d = m.lireSauvegarde();
  if (d && !pareil(d, gardee) && (toutDeSuite || pareil(d, vue))) {
    gardee = d;
    const copie = d.slice();
    postMessage({ t: 'sauvegarde', donnees: copie }, [copie.buffer]);
  }
  vue = d;
}
setInterval(() => marche && surveiller(false), 1000);

/* ------------------------------------ Messages ------------------------------------ */
const repondre = (d, donnees) => postMessage({ t: 'reponse', n: d.n, donnees });
const actions = {
  async preparer(d) {
    importScripts(`../moteurs/${d.moteur}.js`);
    m = await EdnidMoteur.Moteur.creer(d.moteur, d.moteur === 'mgba' ? MoteurMGBA : MoteurMelonDS, d.wasm);
    m.reserver(d.taille);
    repondre(d);
  },
  morceau(d) {
    m.remplir(d.debut, d.octets);
    repondre(d);
  },
  async charger(d) {
    m.charger(null, d.ext, d.sauvegarde);
    m.avancer(); // la mémoire de sauvegarde n'existe qu'après la première image
    m.prendreSon();
    gardee = vue = m.lireSauvegarde();
    let repris = false;
    if (d.etat) {
      try {
        m.remettreEtat(await decompresser(d.etat));
        repris = true;
      } catch {
        m.recommencer();
      }
    }
    repondre(d, { ips: m.ips, frequence: m.frequence, repris });
  },
  son(d) {
    son = d.port;
  },
  marche: demarrer,
  pause(d) {
    arreter();
    surveiller(true);
    repondre(d);
  },
  boutons(d) {
    if (m) m.boutons = d.masque;
  },
  stylet(d) {
    if (m) m.stylet = d.point;
  },
  vitesse(d) {
    vitesse = d.valeur;
    dette = Math.min(dette, vitesse);
    sonDu = 0;
  },
  rendre(d) {
    if (libres.length < 3) libres.push({ largeur: d.largeur, hauteur: d.hauteur, pixels: new Uint32Array(d.pixels) });
  },
  async etat(d) {
    const z = await compresser(m.lireEtat());
    repondre(d, z);
  },
  async remettre(d) {
    m.remettreEtat(await decompresser(d.etat));
    // Une image, pour voir le résultat même en pause
    image(true);
    envoyerImage();
    repondre(d);
  },
  recommencer(d) {
    m.recommencer();
    repondre(d);
  },
};
// Les pannes internes d'un moteur (« Aborted… ») ne disent rien au joueur
const enClair = (err) => (err instanceof WebAssembly.RuntimeError || err instanceof RangeError ? "Le moteur n'a pas réussi à lire ce jeu. Le fichier est peut-être abîmé, ou la mémoire libre insuffisante. (Détail : " + String(err.message).slice(0, 120) + ')' : err.message || String(err));
onmessage = async (e) => {
  try {
    await actions[e.data.t](e.data);
  } catch (err) {
    if (e.data.n) postMessage({ t: 'reponse', n: e.data.n, erreur: enClair(err) });
    else postMessage({ t: 'erreur', message: enClair(err) });
  }
};
