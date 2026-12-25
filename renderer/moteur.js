// Pilote d'un moteur libretro compilé en WebAssembly (mGBA pour GB, GBC et GBA ; melonDS pour DS).
// Ne touche ni à la page ni à Electron : sert dans le Worker (renderer/console.js) et dans les tests.
(function (racine) {
  'use strict';

  const ENV = { CAN_DUPE: 3, SYSTEM_DIR: 9, PIXEL_FORMAT: 10, VARIABLE: 15, VARIABLE_UPDATE: 17, SAVE_DIR: 31, AV_INFO: 32, GEOMETRY: 37 };
  const RAPPELS = { env: 'iii', video: 'viiii', son1: 'vii', son: 'iii', sonder: 'v', entree: 'iiiii' };
  const POINTEUR = 6;
  const MEMOIRE_SAUVEGARDE = 0;
  const MEMOIRE_HORLOGE = 1;

  // Boutons, numérotés comme dans libretro
  const BOUTONS = { b: 0, select: 2, start: 3, haut: 4, bas: 5, gauche: 6, droite: 7, a: 8, x: 9, y: 10, l: 11, r: 12 };

  const OPTIONS = {
    mgba: {
      mgba_skip_bios: 'ON',
      mgba_use_bios: 'OFF',
      mgba_gb_model: 'Autodetect',
      mgba_sgb_borders: 'OFF',
      mgba_color_correction: 'OFF',
      mgba_allow_opposing_directions: 'no',
    },
    melonds: {
      melonds_console_mode: 'DS',
      melonds_boot_directly: 'enabled',
      melonds_screen_layout: 'Top/Bottom',
      melonds_screen_gap: '0',
      melonds_touch_mode: 'Touch',
      melonds_language: 'French',
      melonds_mic_input: 'None',
      melonds_audio_interpolation: 'None',
    },
  };

  class Moteur {
    // fabrique : fonction MoteurMGBA ou MoteurMelonDS ; wasm : octets du .wasm
    static async creer(nom, fabrique, wasm, options) {
      const m = new Moteur();
      m.nom = nom;
      m.options = { ...OPTIONS[nom], ...options };
      m.optionsChangees = false;
      m.M = await fabrique({ wasmBinary: wasm, print() {}, printErr() {} });
      m.format = 0; // 0 : 0RGB1555, 1 : XRGB8888, 2 : RGB565
      m.boutons = 0;
      m.stylet = null; // { x, y } de 0 à 1 dans l'écran du bas
      m.image = null; // { largeur, hauteur, pixels }
      m.sons = []; // Int16Array stéréo depuis la dernière lecture
      m.dessiner = true;
      m.nouvelle = false; // image reçue pendant la dernière avance
      m.textes = new Map();
      m.brancher();
      return m;
    }

    texte(s) {
      if (!this.textes.has(s)) {
        const n = this.M.lengthBytesUTF8(s) + 1;
        const p = this.M._malloc(n);
        this.M.stringToUTF8(s, p, n);
        this.textes.set(s, p);
      }
      return this.textes.get(s);
    }

    brancher() {
      const { M } = this;
      for (const d of ['/systeme', '/parties']) M.FS.mkdir(d);
      const f = (type, fn) => M.addFunction(fn, RAPPELS[type]);
      M._retro_set_environment(f('env', (c, p) => this.environnement(c & 0xffff, p)));
      M._retro_set_video_refresh(f('video', (p, l, h, pas) => this.recevoirImage(p, l, h, pas)));
      M._retro_set_audio_sample(f('son1', () => {}));
      M._retro_set_audio_sample_batch(f('son', (p, n) => {
        this.sons.push(M.HEAP16.slice(p >> 1, (p >> 1) + n * 2));
        return n;
      }));
      M._retro_set_input_poll(f('sonder', () => {}));
      M._retro_set_input_state(f('entree', (port, appareil, _i, id) => this.entree(port, appareil & 0xff, id)));
      M._retro_init();
    }

    environnement(commande, p) {
      const { M } = this;
      switch (commande) {
        case ENV.CAN_DUPE:
          M.HEAPU8[p] = 1;
          return 1;
        case ENV.SYSTEM_DIR:
          M.HEAPU32[p >> 2] = this.texte('/systeme');
          return 1;
        case ENV.SAVE_DIR:
          M.HEAPU32[p >> 2] = this.texte('/parties');
          return 1;
        case ENV.PIXEL_FORMAT:
          this.format = M.HEAP32[p >> 2];
          return 1;
        case ENV.VARIABLE: {
          const v = this.options[M.UTF8ToString(M.HEAPU32[p >> 2])];
          M.HEAPU32[(p >> 2) + 1] = v === undefined ? 0 : this.texte(v);
          return v === undefined ? 0 : 1;
        }
        case ENV.VARIABLE_UPDATE:
          M.HEAPU8[p] = this.optionsChangees ? 1 : 0;
          this.optionsChangees = false;
          return 1;
        case ENV.AV_INFO:
        case ENV.GEOMETRY:
          return 1;
        default:
          return 0;
      }
    }

    entree(port, appareil, id) {
      if (port) return 0;
      if (appareil === 1) return (this.boutons >> id) & 1;
      if (appareil !== POINTEUR || !this.stylet) return 0;
      // L'image du moteur DS empile les deux écrans : le bas commence à la moitié
      if (id === 0) return Math.round(this.stylet.x * 65535) - 32768;
      if (id === 1) return Math.round((0.5 + this.stylet.y / 2) * 65535) - 32768;
      return 1;
    }

    recevoirImage(p, largeur, hauteur, pas) {
      if (!p || !this.dessiner) return;
      const { M } = this;
      const taille = largeur * hauteur;
      if (!this.image || this.image.pixels.length !== taille || this.image.largeur !== largeur) {
        this.image = { largeur, hauteur, pixels: new Uint32Array(taille) };
      }
      this.nouvelle = true;
      const out = this.image.pixels;
      let o = 0;
      if (this.format === 1) {
        for (let y = 0; y < hauteur; y++) {
          let i = (p + y * pas) >> 2;
          for (let x = 0; x < largeur; x++) {
            const c = M.HEAPU32[i++];
            out[o++] = 0xff000000 | ((c & 255) << 16) | (c & 0xff00) | ((c >> 16) & 255);
          }
        }
      } else {
        const vert6 = this.format === 2;
        for (let y = 0; y < hauteur; y++) {
          let i = (p + y * pas) >> 1;
          for (let x = 0; x < largeur; x++) {
            const c = M.HEAPU16[i++];
            const r = vert6 ? c >> 11 : (c >> 10) & 31;
            const g = vert6 ? (c >> 5) & 63 : (c >> 5) & 31;
            const b = c & 31;
            const g8 = vert6 ? (g << 2) | (g >> 4) : (g << 3) | (g >> 2);
            out[o++] = 0xff000000 | (((b << 3) | (b >> 2)) << 16) | (g8 << 8) | ((r << 3) | (r >> 2));
          }
        }
      }
    }

    // Place du jeu dans la mémoire du moteur. La remplir morceau par morceau (remplir) évite de garder
    // une deuxième copie à côté : un jeu de 512 Mo en demande déjà beaucoup à un téléphone.
    reserver(octets) {
      const { M } = this;
      // melonDS joue directement dans cette mémoire si sa taille est une puissance de 2, comme une vraie
      // cartouche ; sinon il en fait une copie, et un jeu de 512 Mo ne tient plus (outils/*.patch).
      let taille = octets;
      if (this.nom === 'melonds') for (taille = 512; taille < octets; ) taille *= 2;
      const p = M._malloc(taille); // gardé : le moteur relit la cartouche à la réinitialisation
      if (!p) throw new Error("Il n'y a pas assez de mémoire libre pour ouvrir ce jeu.");
      M.HEAPU8.fill(0, p + octets, p + taille);
      this.rom = { p, taille };
    }

    remplir(debut, octets) {
      this.M.HEAPU8.set(octets, this.rom.p + debut);
    }

    // rom : Uint8Array, ou null si elle est déjà en place. sauvegarde : Uint8Array ou null (pile de la cartouche)
    charger(rom, extension, sauvegarde) {
      const { M } = this;
      if (this.nom === 'melonds' && sauvegarde) M.FS.writeFile('/parties/jeu.sav', sauvegarde);
      if (rom) {
        this.reserver(rom.length);
        this.remplir(0, rom);
      }
      const { p, taille } = this.rom;
      const info = M._malloc(16);
      M.HEAPU32.set([this.texte('/jeu.' + extension), p, taille, 0], info >> 2);
      const ok = M._retro_load_game(info) & 1;
      M._free(info);
      if (!ok) throw new Error('Ce fichier de jeu ne peut pas être ouvert.');
      const av = M._malloc(40);
      M._retro_get_system_av_info(av);
      this.ips = M.HEAPF64[(av + 24) >> 3];
      this.frequence = M.HEAPF64[(av + 32) >> 3];
      M._free(av);
      if (this.nom === 'mgba' && sauvegarde) {
        // mGBA lit ces 128 Ko à la première image, une fois le type de cartouche connu
        const d = M._retro_get_memory_data(MEMOIRE_SAUVEGARDE);
        if (d) M.HEAPU8.set(sauvegarde.subarray(0, 128 * 1024), d);
      }
    }

    // suivante : la prochaine image sera-t-elle montrée ? (melonDS en prépare une partie d'avance)
    avancer(suivante = true) {
      if (this.M._melonds_frameskip) this.M._melonds_frameskip(this.dessiner ? 0 : suivante ? 1 : 2);
      this.M._retro_run();
    }

    prendreSon() {
      const s = this.sons;
      this.sons = [];
      return s;
    }

    // Sauvegarde de la cartouche telle qu'elle est maintenant (copie), ou null
    lireSauvegarde() {
      const { M } = this;
      if (this.nom === 'melonds') return M.FS.analyzePath('/parties/jeu.sav').exists ? M.FS.readFile('/parties/jeu.sav') : null;
      // L'horloge de la cartouche (Pokémon Or, Argent, Cristal) suit la sauvegarde, comme dans les autres émulateurs
      let n = M._retro_get_memory_size(MEMOIRE_SAUVEGARDE);
      if (n) n += M._retro_get_memory_size(MEMOIRE_HORLOGE);
      const p = M._retro_get_memory_data(MEMOIRE_SAUVEGARDE);
      return n && p ? M.HEAPU8.slice(p, p + n) : null;
    }

    // melonDS n'écrit sa sauvegarde que 2 s après la dernière modification : on avance son horloge pour une image
    viderSauvegarde() {
      if (this.nom !== 'melonds') return;
      const vraie = Date.now;
      Date.now = () => vraie() + 5000;
      this.dessiner = true;
      try {
        this.avancer();
      } finally {
        Date.now = vraie;
      }
      this.sons = [];
    }

    lireEtat() {
      const { M } = this;
      const n = M._retro_serialize_size();
      const p = M._malloc(n);
      const ok = M._retro_serialize(p, n) & 1;
      const d = ok ? M.HEAPU8.slice(p, p + n) : null;
      M._free(p);
      if (!d) throw new Error("La partie n'a pas pu être enregistrée.");
      return d;
    }

    remettreEtat(d) {
      const { M } = this;
      const p = M._malloc(d.length);
      M.HEAPU8.set(d, p);
      const ok = M._retro_unserialize(p, d.length) & 1;
      M._free(p);
      if (!ok) throw new Error("Cette sauvegarde rapide n'est pas lisible.");
    }

    recommencer() {
      this.M._retro_reset();
    }
  }

  const api = { Moteur, BOUTONS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else racine.EdnidMoteur = api;
})(typeof self === 'undefined' ? globalThis : self);
