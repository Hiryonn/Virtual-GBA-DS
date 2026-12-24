// Sortie audio : reçoit le son du jeu (console.js) et l'adapte à la fréquence de la carte son.
'use strict';
const TAILLE = 1 << 18; // trames gardées au plus
class Son extends AudioWorkletProcessor {
  constructor(o) {
    super();
    this.source = o.processorOptions.frequence;
    this.g = new Float32Array(TAILLE);
    this.d = new Float32Array(TAILLE);
    this.ecrit = 0;
    this.lu = 0;
    this.attend = true;
    this.port.onmessage = (e) => {
      if (e.data.port) e.data.port.onmessage = (x) => this.recevoir(x.data);
      else if (e.data === 'vider') {
        this.lu = this.ecrit;
        this.attend = true;
      }
    };
  }
  recevoir(s) {
    for (let i = 0; i < s.length; i += 2) {
      const k = this.ecrit++ & (TAILLE - 1);
      this.g[k] = s[i] / 32768;
      this.d[k] = s[i + 1] / 32768;
    }
    const max = this.source * 0.2; // trop d'avance : on saute pour rester en phase avec l'image
    if (this.ecrit - this.lu > max) this.lu = this.ecrit - this.source * 0.06;
  }
  process(_entrees, sorties) {
    const [g, d = g] = sorties[0];
    const cible = this.source * 0.06;
    const reste = this.ecrit - this.lu;
    if (this.attend && reste < cible) return true;
    this.attend = false;
    // Lit très légèrement plus vite ou plus lentement pour garder 60 ms d'avance
    const pas = (this.source / sampleRate) * (1 + Math.max(-0.005, Math.min(0.005, ((reste - cible) / cible) * 0.005)));
    for (let i = 0; i < g.length; i++) {
      if (this.lu + pas + 1 >= this.ecrit) {
        this.attend = true;
        break;
      }
      const debut = Math.floor(this.lu);
      let a = 0;
      let b = 0;
      if (pas > 1.5) {
        // Moyenne des échantillons couverts : évite les sifflements quand la source est bien plus rapide
        const n = Math.max(1, Math.floor(this.lu + pas) - debut);
        for (let j = 0; j < n; j++) {
          a += this.g[(debut + j) & (TAILLE - 1)];
          b += this.d[(debut + j) & (TAILLE - 1)];
        }
        a /= n;
        b /= n;
      } else {
        const f = this.lu - debut;
        const k = debut & (TAILLE - 1);
        const k2 = (debut + 1) & (TAILLE - 1);
        a = this.g[k] * (1 - f) + this.g[k2] * f;
        b = this.d[k] * (1 - f) + this.d[k2] * f;
      }
      g[i] = a;
      d[i] = b;
      this.lu += pas;
    }
    return true;
  }
}
registerProcessor('ednid-son', Son);
