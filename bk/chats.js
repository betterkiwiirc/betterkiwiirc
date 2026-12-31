// Better Kiwi web - chat aperte (barra veloce, contatori), suono dei messaggi, foto profilo,
// blocco dal riquadro della persona e controllo che l'avviso di blocco sia partito.
/* global kiwi, BK, KBLC */
kiwi.plugin('better-kiwi-chats', (kiwi) => {
  'use strict';
  const Vue = kiwi.Vue;
  const state = kiwi.state;
  const parts = window._kiwi_exports || {};
  const network = () => state.networks[0];

  // ================================================================ chat silenziate
  // server/nome -> quando finisce (millisecondi), 0 = finche' non si riattiva. Senza "Ricordami" vale solo per questa scheda.
  const mutes = BK.shelf('mute_v1');
  const clock = Vue.observable({ now: Date.now() });
  setInterval(() => { clock.now = Date.now(); mutes.sweep((v) => v && v <= clock.now); }, 15000);
  BK.mutedUntil = (b) => mutes.get(b.name);
  BK.muted = (b) => {
    const until = b && mutes.get(b.name);
    return until !== undefined && until !== null && (until === 0 || until > clock.now);
  };
  // hours: quante ore, 0 = sempre, null = riattiva
  BK.mute = (b, hours) => {
    clock.now = Date.now();
    if (hours === null) mutes.del(b.name);
    else mutes.set(b.name, hours ? clock.now + hours * 3600000 : 0);
  };

  // ================================================================ contatori: solo privati e menzioni
  // Kiwi conta ogni riga di ogni canale. Qui i canali contano solo quando nominano il nick.
  // La finestra del server mai: i suoi avvisi iniziano quasi sempre col nick e sembrerebbero menzioni.
  const QUIET = { mute_sound: true, alert_on: 'never', flash_title: 'never' };
  let patched = false;
  function patchBuffers(b) {
    if (patched || !b) return;
    patched = true;
    const P = Object.getPrototypeOf(b);
    const add = P.incrementFlag;
    const flag = P.flag;
    const setting = P.setting;
    // chat silenziata (find.js): niente suono, vibrazione, notifica e titolo che lampeggia. Il contatore resta.
    P.setting = function readSetting(name, ...value) {
      if (!value.length && QUIET[name] !== undefined && (BK.muted(this) || BK.passed(this))) return QUIET[name];
      return setting.call(this, name, ...value);
    };
    P.incrementFlag = function incrementFlag(name) {
      if (name === 'unread' && (!this.isQuery() || BK.passed(this))) return;
      add.call(this, name);
    };
    P.flag = function setFlag(name, value) {
      if (name === 'highlight' && value === true) {
        if (this.isServer()) return undefined;
        if (!this.isQuery()) add.call(this, 'unread');
      }
      return flag.apply(this, arguments);
    };
  }
  // stessa cosa per suono, notifiche e titolo che lampeggia
  function hushServer(b) {
    if (!b) return;
    b.setting('mute_sound', true);
    b.setting('alert_on', 'never');
    b.setting('flash_title', 'never');
  }
  const addNetwork = state.addNetwork;
  state.addNetwork = function (...a) {
    const n = addNetwork.apply(this, a);
    patchBuffers(n && n.buffers[0]);
    hushServer(n && n.buffers[0]);
    return n;
  };
  if (network()) { patchBuffers(network().buffers[0]); hushServer(network().buffers[0]); }

  // ================================================================ barra delle chat (telefono)
  const Strip = Vue.extend({
    template: `<nav v-if="list.length" class="bk-strip" aria-label="Chat aperte">
      <div v-for="b in list" :key="b.id" class="bk-chip" :class="{ on: b === active, news: b !== active && b.flag('unread') }">
        <button type="button" class="bk-chip-go" @click="go(b)"><span>{{ b.name }}</span><i v-if="quiet(b)" class="fa fa-bell-slash" title="Silenziata" aria-label="Silenziata"></i><b v-if="b !== active && b.flag('unread')">{{ b.flag('unread') > 99 ? '99+' : b.flag('unread') }}</b></button>
        <button v-if="b.isQuery()" type="button" class="bk-chip-x" :aria-label="'Chiudi la chat con ' + b.name" @click="shut(b)">×</button>
      </div></nav>`,
    computed: {
      active: () => state.getActiveBuffer(),
      list() {
        const n = network();
        if (!n) return [];
        const all = n.buffers.filter((b) => b.isQuery() && (b === this.active || !BK.passed(b)));
        return all.length ? n.buffers.filter((b) => b.isChannel()).concat(all) : [];
      },
    },
    watch: {
      active() {
        this.$nextTick(() => {
          const on = this.$el.querySelector && this.$el.querySelector('.on');
          if (!on) return;
          // solo la barra: scrollIntoView sposterebbe anche la pagina mentre la lista a sinistra si chiude
          const bar = this.$el.getBoundingClientRect();
          const r = on.getBoundingClientRect();
          if (r.left < bar.left) this.$el.scrollLeft -= bar.left - r.left + 8;
          else if (r.right > bar.right) this.$el.scrollLeft += r.right - bar.right + 8;
        });
      },
    },
    methods: {
      go(b) {
        state.$emit('active.component', null);
        state.setActiveBuffer(b.networkid, b.name);
      },
      shut: closeChat,
      quiet: (b) => BK.muted(b),
    },
  });
  function closeChat(b) {
    const name = b.name;
    const undo = BK.closeChat(b);
    BK.toast('Chat con ' + name + ' chiusa.', false, { label: 'Annulla', run: undo });
  }
  BK.shutChat = closeChat;
  // × sull'intestazione dei gruppi Bloccati e Ignorati nella lista a sinistra. Il blocco e l'"Ignora" restano.
  const GROUPS = {
    bloccati: { title: 'Chiudi tutte le chat con chi hai bloccato', has: (b) => BK.isBlocked(b.name), one: 'Chat bloccata chiusa', many: 'chat bloccate chiuse', rest: 'Il blocco resta.' },
    passati: { title: 'Chiudi tutte le chat ignorate', has: (b) => BK.passed(b) && !BK.isBlocked(b.name), one: 'Chat ignorata chiusa', many: 'chat ignorate chiuse', rest: 'Continui a ignorarle.' },
  };
  BK.groupClose = (key) => {
    const g = GROUPS[key];
    if (!g) return null;
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'bk-group-x';
    x.title = g.title;
    x.setAttribute('aria-label', g.title);
    x.innerHTML = '<i class="fa fa-times" aria-hidden="true"></i>';
    x.onclick = (e) => {
      e.stopPropagation(); // l'intestazione apre e chiude il gruppo
      const row = (b) => document.querySelector(`.kiwi-statebrowser-channel[data-name="${CSS.escape(b.name.toLowerCase())}"]`);
      const list = network().buffers.filter((b) => b.isQuery() && g.has(b) && row(b));
      if (!list.length) return;
      const undo = BK.closeChats(list);
      BK.toast(`${list.length === 1 ? g.one : list.length + ' ' + g.many}. ${g.rest}`, false, { label: 'Annulla', run: undo });
    };
    return x;
  };
  let strip = null;
  function placeStrip() {
    const body = document.querySelector('.kiwi-container > .kiwi-container-content');
    if (!body) return;
    if (!strip) {
      strip = document.createElement('div');
      strip.className = 'bk-strip-box';
      // la pagina non deve mai scorrere di lato (succede quando il browser insegue un campo o un pulsante)
      const wrap = document.querySelector('.kiwi-wrap');
      if (wrap && !wrap.bkStill) {
        wrap.bkStill = true;
        wrap.addEventListener('scroll', () => { if (wrap.scrollLeft) wrap.scrollLeft = 0; });
      }
      const at = document.createElement('div');
      strip.appendChild(at);
      new Strip({ el: at }); // eslint-disable-line no-new
    }
    if (strip.nextElementSibling !== body) body.parentNode.insertBefore(strip, body);
  }
  setInterval(placeStrip, 700);
  state.$watch('ui.active_buffer', () => Vue.nextTick(placeStrip));

  // ================================================================ suono dei messaggi
  const SOUNDS = [
    ['off', 'Nessuno'],
    ['kiwi', 'Classico'],
    ['toc', 'Toc'],
    ['goccia', 'Goccia'],
    ['campanello', 'Campanello'],
    ['soffio', 'Soffio leggero'],
    ['mio', 'Un mio file audio…'],
  ];
  const canBuzz = typeof navigator.vibrate === 'function' && BK.touch();
  // sul telefono parte spento: una pagina non sa se la suoneria e' in vibrazione
  const saved = BK.read('sound_v1') || {};
  // dal 23/12 sul telefono i messaggi avvisano solo con la vibrazione: chi aveva acceso il suono lo ritrova nella scelta
  if (canBuzz && !saved.v) Object.assign(saved, { type: 'off', buzz: true });
  const sound = Vue.observable(Object.assign({ type: BK.touch() ? 'off' : 'toc', last: 'toc', volume: 50, buzz: canBuzz, game: true, gameBuzz: canBuzz }, saved));
  const buzz = (pattern) => { if (canBuzz) navigator.vibrate(pattern); };
  let ctx = null;
  function wake() {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return null;
    if (!ctx) ctx = new A();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  function note(from, to, at, len, gain, shape) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const t = ctx.currentTime + at;
    o.type = shape || 'sine';
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * (sound.volume / 100)), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + len + 0.03);
  }
  // suoni da file: quello originale di Kiwi e quello scelto da chi usa il client (resta in questo browser)
  const MINE = 'suono_mio_v1';
  const MAX_FILE = 400 * 1024;
  const MAX_SEC = 4;
  const clips = {};
  // i browser vecchi rispondono solo con le funzioni, i nuovi anche con una promessa: basta la prima risposta
  const decode = (bytes) => new Promise((y, n) => { const p = ctx.decodeAudioData(bytes, y, n); if (p && p.catch) p.catch(n); });
  function clip(type) {
    if (!clips[type]) {
      const mine = type === 'mio' && BK.read(MINE);
      const src = type === 'kiwi' ? 'static/highlight.mp3' : mine && mine.data;
      if (!src) return Promise.resolve(null);
      clips[type] = fetch(src).then((r) => r.arrayBuffer()).then((b) => decode(b));
      clips[type].catch(() => { delete clips[type]; });
    }
    return clips[type];
  }
  let playing = null;
  async function playClip(type) {
    const buf = await clip(type).catch(() => null);
    if (!buf) { note(420, 160, 0, 0.13, 0.9, 'triangle'); return; } // file mancante o illeggibile: Toc
    if (playing) { try { playing.stop(); } catch (e) { /* gia' finito */ } }
    const s = ctx.createBufferSource();
    const g = ctx.createGain();
    const len = Math.min(buf.duration, MAX_SEC);
    const vol = sound.volume / 100;
    s.buffer = buf;
    g.gain.setValueAtTime(vol, ctx.currentTime);
    if (buf.duration > MAX_SEC) {
      g.gain.setValueAtTime(vol, ctx.currentTime + len - 0.4);
      g.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + len);
    }
    s.connect(g).connect(ctx.destination);
    s.start(0, 0, len);
    playing = s;
  }
  async function useFile(file) {
    if (file.size > MAX_FILE) throw new Error('Il file è troppo grande: al massimo 400 KB. Per un avviso bastano pochi secondi.');
    if (!wake()) throw new Error('Questo browser non può riprodurre suoni.');
    const data = await new Promise((y, n) => { const r = new FileReader(); r.onload = () => y(r.result); r.onerror = n; r.readAsDataURL(file); });
    const bytes = await file.arrayBuffer();
    await decode(bytes).catch(() => { throw new Error('Il browser non riesce a leggere questo file: prova con un MP3.'); });
    BK.write(MINE, { name: file.name, data });
    if ((BK.read(MINE) || {}).data !== data) throw new Error('Non c\'è spazio per conservare il file in questo browser: scegline uno più piccolo.');
    delete clips.mio;
  }
  function play() {
    if (sound.buzz) buzz(80);
    if (sound.type === 'off' || !(sound.volume > 0) || !wake()) return;
    if (sound.type === 'kiwi' || sound.type === 'mio') playClip(sound.type);
    if (sound.type === 'toc') note(420, 160, 0, 0.13, 0.9, 'triangle');
    if (sound.type === 'goccia') note(500, 1150, 0, 0.14, 0.6);
    if (sound.type === 'campanello') { note(1046, 1040, 0, 0.5, 0.45); note(1568, 1560, 0.09, 0.6, 0.3); }
    if (sound.type === 'soffio') note(330, 300, 0, 0.35, 0.35);
  }
  BK.playSound = play;
  // tris: un suono e una vibrazione riconoscibile per ogni momento. Le note: da, a, inizio, durata, forza, forma
  const GAME = {
    mossa: { buzz: 25, notes: [[300, 170, 0, 0.08, 0.9, 'triangle']] },
    turno: { buzz: [35, 60, 35], notes: [[520, 380, 0, 0.09, 0.8, 'triangle'], [660, 500, 0.11, 0.09, 0.6, 'triangle']] },
    tempo: { buzz: [150, 80, 150, 80, 150], notes: [[1320, 1310, 0, 0.35, 0.5], [1320, 1310, 0.22, 0.35, 0.5], [1320, 1310, 0.44, 0.6, 0.5]] },
    vinta: { buzz: [60, 50, 60, 50, 350], notes: [[523, 523, 0, 0.16, 0.6], [659, 659, 0.13, 0.16, 0.6], [784, 784, 0.26, 0.16, 0.6], [1046, 1046, 0.39, 0.5, 0.7]] },
    persa: { buzz: 600, notes: [[392, 380, 0, 0.25, 0.6], [330, 320, 0.22, 0.25, 0.6], [262, 220, 0.44, 0.6, 0.6]] },
    pari: { buzz: [120, 100, 120], notes: [[440, 440, 0, 0.16, 0.6], [440, 440, 0.2, 0.25, 0.6]] },
  };
  BK.sound = sound;
  BK.gameCue = (what) => {
    const cue = GAME[what];
    if (sound.gameBuzz) buzz(cue.buzz);
    if (sound.game && sound.volume > 0 && wake()) cue.notes.forEach((n) => note(...n));
  };
  const audio = parts.libs && parts.libs.AudioManager;
  if (audio && audio.AudioManager) {
    audio.AudioManager.prototype.play = function () {
      if (this.lastPlayed && Date.now() - this.lastPlayed < 2000) return;
      this.lastPlayed = Date.now();
      play();
    };
  }
  function setSound(o) {
    Object.assign(sound, o);
    if (sound.type !== 'off') sound.last = sound.type;
    BK.write('sound_v1', { type: sound.type, last: sound.last, volume: sound.volume, buzz: sound.buzz, game: sound.game, gameBuzz: sound.gameBuzz, v: 2 });
  }
  BK.setSound = setSound;
  // come avvisano i messaggi, dove il telefono puo' vibrare
  const WAYS = [['vibra', 'Solo vibrazione'], ['suono', 'Solo suono'], ['tutto', 'Suono e vibrazione'], ['zitto', 'Niente']];
  const way = () => (sound.type === 'off' ? (sound.buzz ? 'vibra' : 'zitto') : sound.buzz ? 'tutto' : 'suono');
  const setWay = (w) => setSound({ type: w === 'suono' || w === 'tutto' ? sound.last || 'toc' : 'off', buzz: w === 'vibra' || w === 'tutto' });
  kiwi.addTab('settings', 'Suoni', {
    data: () => ({ sound, sounds: canBuzz ? SOUNDS.slice(1) : SOUNDS, ways: WAYS, canBuzz, phone: BK.touch(), mine: (BK.read(MINE) || {}).name || '', bad: '', cues: [['mossa', 'Mossa'], ['turno', 'Tocca a te'], ['tempo', 'Tempo che finisce'], ['vinta', 'Vittoria'], ['persa', 'Sconfitta'], ['pari', 'Pareggio']] }),
    computed: { way },
    template: `<div class="kiwi-appsettings-block bk-look">
      <h3>Avviso dei messaggi</h3>
      <div class="kiwi-appsettings-section">
        <label v-if="canBuzz"><span>Quando arriva un messaggio</span><select class="bk-way" :value="way" @change="go($event.target.value)"><option v-for="w in ways" :key="w[0]" :value="w[0]">{{ w[1] }}</option></select></label>
        <label v-if="!canBuzz || sound.type !== 'off'"><span>Suono</span><select class="bk-sound" :value="sound.type" @change="pick($event)"><option v-for="s in sounds" :key="s[0]" :value="s[0]">{{ s[1] }}</option></select></label>
        <p v-if="bad" class="bk-note" role="alert"><b>{{ bad }}</b></p>
        <p v-if="sound.type === 'mio'" class="bk-note bk-mine">{{ mine }} <button type="button" @click="$refs.file.click()">Cambia file</button><br>Suonano al massimo i primi 4 secondi. Il file resta in questo browser.</p>
        <input ref="file" class="bk-mine-file" type="file" accept="audio/*" hidden @change="load">
        <p v-if="sound.type !== 'off'" class="bk-mine"><button type="button" @click="test">Ascolta</button></p>
        <p class="bk-note">Avvisa per i messaggi privati e quando qualcuno ti nomina in un canale. <template v-if="canBuzz">La vibrazione funziona con la chat aperta sullo schermo: il browser la blocca se cambi app o spegni lo schermo.</template><template v-else>Il browser non sa se il telefono è in silenzioso: in quel caso scegli "Nessuno".{{ phone ? ' Questo browser non fa vibrare il telefono: succede su iPhone e con Firefox, mentre Chrome per Android lo permette.' : '' }}</template></p>
      </div>
      <h3>Giochi: Tris e Forza 4</h3>
      <div class="kiwi-appsettings-section">
        <label class="u-checkbox-wrapper"><span>Suoni: mossa, tempo che finisce, vittoria e sconfitta</span><input class="bk-game" type="checkbox" :checked="sound.game" @change="set({ game: $event.target.checked })"></label>
        <label v-if="canBuzz" class="u-checkbox-wrapper"><span>Vibrazioni, una diversa per ogni momento</span><input class="bk-game-buzz" type="checkbox" :checked="sound.gameBuzz" @change="set({ gameBuzz: $event.target.checked })"></label>
        <p class="bk-mine bk-cues"><button v-for="c in cues" :key="c[0]" type="button" @click="cue(c[0])">{{ c[1] }}</button></p>
      </div>
      <h3>Volume</h3>
      <div class="kiwi-appsettings-section">
        <label><span>Volume dei suoni</span><input type="range" min="5" max="100" step="5" :value="sound.volume" @change="set({ volume: Number($event.target.value) }); heard()"></label>
      </div></div>`,
    methods: {
      set: setSound,
      test: play,
      cue: BK.gameCue,
      go(w) { setWay(w); play(); },
      heard() { if (sound.type !== 'off') play(); else if (sound.game) BK.gameCue('turno'); },
      pick(ev) {
        const type = ev.target.value;
        this.bad = '';
        if (type === 'mio' && !this.mine) {
          ev.target.value = sound.type; // cambia solo quando il file e' stato scelto
          this.$refs.file.click();
          return;
        }
        setSound({ type });
        play();
      },
      async load(ev) {
        const file = ev.target.files[0];
        ev.target.value = '';
        if (!file) return;
        this.bad = '';
        try {
          await useFile(file);
          this.mine = file.name;
          setSound({ type: 'mio' });
          play();
        } catch (e) { this.bad = e.message; }
      },
    },
  });
  // campanella accanto a "Better Kiwi"
  BK.Bell = Vue.extend({
    data: () => ({ sound }),
    template: `<button type="button" class="bk-exit" :title="label" :aria-label="label" :aria-pressed="String(way !== 'zitto')" @click="flip"><i class="fa" :class="icon" aria-hidden="true"></i></button>`,
    computed: {
      way,
      icon() { return { vibra: 'fa-mobile', zitto: 'fa-bell-slash' }[canBuzz || this.sound.type !== 'off' ? this.way : 'zitto'] || 'fa-bell'; },
      label() {
        if (canBuzz) return 'Avviso dei messaggi: ' + WAYS.find((w) => w[0] === this.way)[1].toLowerCase() + '. Tocca per cambiare';
        return this.sound.type === 'off' ? 'Attiva il suono dei messaggi' : 'Togli il suono dei messaggi';
      },
    },
    methods: {
      flip() {
        if (canBuzz) { // vibrazione, suono, niente
          setWay({ vibra: 'suono', suono: 'zitto', tutto: 'zitto', zitto: 'vibra' }[way()]);
          play();
          BK.toast({ vibra: 'Messaggi: solo vibrazione.', suono: 'Messaggi: solo suono.', zitto: 'Messaggi: nessun avviso.' }[way()]);
          return;
        }
        setSound({ type: sound.type === 'off' ? sound.last || 'toc' : 'off' });
        play();
        BK.toast(sound.type === 'off' ? 'Suono dei messaggi spento.' : 'Suono dei messaggi acceso.');
      },
    },
  });

  // ================================================================ foto profilo di chi e' registrato
  // Stesso indirizzo usato dal Kiwi di SimosNap: MD5 del nome dell'account.
  const AVATARS = ((state.settings.betterKiwi || {}).avatars || 'https://www.simosnap.org/uploads/avatars/').replace(/\/?$/, '/');
  function md5(text) {
    const bytes = Array.from(new TextEncoder().encode(text));
    const bits = bytes.length * 8;
    bytes.push(128);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 0; i < 8; i++) bytes.push(Math.floor(bits / 2 ** (8 * i)) & 255);
    const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
    for (let p = 0; p < bytes.length; p += 64) {
      const w = Array.from({ length: 16 }, (_, i) => bytes[p + i * 4] | (bytes[p + i * 4 + 1] << 8) | (bytes[p + i * 4 + 2] << 16) | (bytes[p + i * 4 + 3] << 24));
      let [a, b, c, d] = [a0, b0, c0, d0];
      for (let i = 0; i < 64; i++) {
        const r = i >> 4;
        const f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (d & b) | (~d & c) : r === 2 ? b ^ c ^ d : c ^ (b | ~d);
        const g = [i, 5 * i + 1, 3 * i + 5, 7 * i][r] % 16;
        const x = (a + f + Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) + w[g]) | 0;
        const s = S[r * 4 + (i % 4)];
        [a, d, c, b] = [d, c, b, (b + ((x << s) | (x >>> (32 - s)))) | 0];
      }
      a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
    }
    return [a0, b0, c0, d0].map((n) => [0, 8, 16, 24].map((k) => ((n >>> k) & 255).toString(16).padStart(2, '0')).join('')).join('');
  }
  BK.md5 = md5;
  BK.AVATARS = AVATARS;
  // SimosNap risponde sempre con un'immagine: se il caricamento fallisce e' la rete. Succede spesso su iPhone, che ferma
  // le richieste quando si cambia app: si riprova, invece di restare senza foto fino a un ricaricamento della pagina.
  const photo = new Map(); // account -> Promise(indirizzo, o '' se per ora non si carica)
  const missed = new Set(); // da riprovare
  const tried = new Map(); // account -> tentativi falliti
  let again = null;
  function retry() {
    clearTimeout(again);
    again = null;
    const n = network();
    if (document.hidden || !n || !missed.size) return;
    const now = [...missed];
    missed.clear();
    now.forEach((account) => photo.delete(account));
    setPhotos(n, Object.values(n.users).filter((u) => now.includes(u.account)).map((u) => u.nick));
  }
  function miss(account) {
    const tries = (tried.get(account) || 0) + 1;
    tried.set(account, tries);
    missed.add(account); // dopo tanti tentativi si aspetta che la persona torni sulla pagina
    if (!again && tries < 8) again = setTimeout(retry, Math.min(5000 * 2 ** (tries - 1), 300000));
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(retry, 1500); });
  window.addEventListener('online', () => setTimeout(retry, 1500));
  // l'indirizzo c'era, ma l'immagine nella pagina non si e' caricata (userbox.js)
  BK.photoFailed = (user) => {
    if (!user || !user.account) return;
    Object.assign(user.avatar, { small: '', large: '' });
    miss(user.account);
  };
  function findPhoto(account) {
    if (!photo.has(account)) {
      photo.set(account, new Promise((done) => {
        const url = AVATARS + 'default/' + md5(account) + '.png';
        const i = new Image();
        i.onload = () => done(url);
        i.onerror = () => { miss(account); done(''); };
        i.referrerPolicy = 'no-referrer';
        i.src = url;
      }));
    }
    return photo.get(account);
  }
  async function setPhoto(n, nick) {
    const u = n && state.getUser(n.id, nick);
    if (!u) return;
    const account = u.account;
    const url = account && BK.home ? await findPhoto(account) : '';
    if (u.account !== account) return;
    if (u.avatar.large !== url) Object.assign(u.avatar, { small: '', large: url });
  }
  // dopo un caricamento: indirizzo nuovo, altrimenti il browser mostra la copia vecchia
  BK.newPhoto = (n, account) => {
    photo.set(account, Promise.resolve(AVATARS + 'default/' + md5(account) + '.png?cb=' + Date.now()));
    const u = state.getUser(n.id, n.nick);
    if (u && !u.account) u.account = account;
    setPhoto(n, n.nick);
  };
  const setPhotos = (n, nicks) => nicks.forEach((x) => setPhoto(n, x));
  const later = (n, nicks) => Vue.nextTick(() => nicks.forEach((x) => setPhoto(n, x)));
  kiwi.on('irc.join', (ev, n) => later(n, [ev.nick]));
  kiwi.on('irc.wholist', (ev, n) => later(n, ev.users.map((u) => u.nick)));
  kiwi.on('irc.account', (ev, n) => later(n, [ev.nick]));
  kiwi.on('irc.whois', (ev, n) => {
    const u = ev && ev.account && state.getUser(n.id, ev.nick);
    if (u && !u.account) u.account = ev.account;
    if (u) later(n, [ev.nick]);
  });
  kiwi.on('irc.raw.900', (cmd, ev, n) => {
    const account = ev && ev.params && ev.params[2];
    const u = account && state.getUser(n.id, n.nick);
    if (u && !u.account) u.account = account;
    later(n, [n.nick]);
  });

  // ================================================================ amici in linea
  // ISON: il server risponde solo coi nick presenti, senza che gli amici lo sappiano.
  const lists = Vue.observable({ friends: 0, online: 0, blocked: 0, ready: false });
  const friends = { online: new Set(), ready: false, changed: null };
  BK.friends = friends;
  let heard = null;
  let asked = 0;
  const known = () => KBLC.sanitizeState(BK.read(KBLC.KEYS.STATE));
  function refresh(now, ready) {
    const s = known();
    const mine = new Set(s.friends.map((f) => f.nick.toLowerCase()));
    friends.online = new Set([...now].filter((x) => mine.has(x)));
    friends.ready = ready;
    Object.assign(lists, { friends: mine.size, online: friends.online.size, blocked: s.entries.length, ready });
    if (friends.changed) friends.changed();
  }
  let peers = []; // nelle chat private aperte: il pallino dell'avatar (presence.js)
  let full = true; // false: solo la chat che si sta guardando, senza toccare gli amici
  function ask(only) {
    const n = network();
    if (!n || n.state !== 'connected') { refresh([], false); return; }
    if (only === true && (heard || document.hidden)) return;
    full = only !== true;
    peers = BK.peers(n, full);
    const mine = full ? known().friends.map((f) => f.nick) : [];
    if (full && !mine.length) refresh([], true);
    const nicks = [...new Set(mine.concat(peers))];
    if (!nicks.length) return;
    heard = new Set();
    asked = 0;
    for (let i = 0; i < nicks.length; i += 15) {
      asked += 1;
      n.ircClient.raw('ISON', ...nicks.slice(i, i + 15));
    }
  }
  kiwi.on('irc.raw.303', (cmd, ev) => {
    if (!heard) return;
    ev.handled = true;
    ev.params.slice(1).join(' ').split(/\s+/).filter(Boolean).forEach((x) => heard.add(x.toLowerCase()));
    asked -= 1;
    if (asked > 0) return;
    const got = heard;
    heard = null;
    if (full) refresh(got, true);
    const n = network();
    if (n) peers.forEach((x) => BK.present(n, x, got.has(x.toLowerCase())));
  });
  let soon = null;
  const askSoon = (ms) => { clearTimeout(soon); soon = setTimeout(() => ask(), ms); };
  kiwi.on('irc.connected', () => askSoon(6000));
  setInterval(() => ask(), 60000);
  setInterval(() => ask(true), 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) askSoon(1500); });
  let seen = '';
  BK.storage.onChanged.addListener((changes) => {
    if (!changes[KBLC.KEYS.STATE]) return;
    refresh(friends.online, friends.ready);
    const names = known().friends.map((f) => f.nick).join();
    if (names !== seen) askSoon(800);
    seen = names;
  });
  refresh([], false);
  kiwi.addUi('browser', {
    data: () => ({ lists, typing: BK.typing }),
    template: `<div class="bk-lists">
      <button type="button" @click="open('amici')"><i class="fa fa-heart" aria-hidden="true"></i> Amici <b v-if="lists.friends">{{ lists.ready ? lists.online + '/' + lists.friends : lists.friends }}</b></button>
      <button type="button" @click="open('bloccati')"><i class="fa fa-ban" aria-hidden="true"></i> Bloccati <b v-if="lists.blocked">{{ lists.blocked }}</b></button>
      <button type="button" role="switch" class="bk-type" :aria-checked="String(typing.on)" :title="'&quot;Sta scrivendo…&quot;: ' + (typing.on ? 'acceso' : 'spento') + '. Se è spento non lo mandi e non lo vedi.'" aria-label="Mostra sta scrivendo" @click="flip"><i class="fa" :class="typing.on ? 'fa-commenting' : 'fa-commenting-o'" aria-hidden="true"></i></button></div>`,
    methods: {
      open: (tab) => BK.openPanel(tab),
      flip() {
        BK.setTyping(!this.typing.on);
        BK.toast(this.typing.on ? '"Sta scrivendo…" acceso: vedi chi scrive, e chi lo tiene acceso vede quando scrivi tu.' : '"Sta scrivendo…" spento: nessuno vede quando scrivi, e tu non vedi gli altri.');
      },
    },
  });

  // ================================================================ blocchi
  // L'"Ignora" di Kiwi nasconde soltanto, senza bloccare ne' avvisare: nella scheda utente (userbox.js) c'e' questo.
  BK.askBlock = (nick, at) => {
    if (BK.isBlocked(nick)) { state.$emit('input.raw', '/sblocca ' + nick); return; }
    BK.askHow(at, () => state.$emit('input.raw', '/blocca ' + nick), nick);
  };

  // Un messaggio IRC non da' conferma: se il server lo respinge risponde con un codice. Dopo il messaggio mando un PING:
  // le risposte arrivano in ordine, quindi se il PONG torna senza codici il messaggio e' stato accettato.
  const REFUSED = {
    401: 'non è più in linea', 403: 'il canale non esiste', 404: 'il server non lo permette', 408: 'contiene caratteri vietati', 442: 'non sei nel canale',
    477: 'accetta messaggi solo da nick registrati', 482: 'il server non lo permette',
    531: 'accetta messaggi solo da nick registrati', 716: 'accetta messaggi solo da chi ha autorizzato', 937: 'il filtro del server lo ha respinto', 936: 'il filtro del server lo ha respinto',
  };
  const pending = new Map();
  const plain = (s) => String(s || '').toLowerCase().replace(/^[~&@%+]+(?=#)/, '');
  for (const code of Object.keys(REFUSED)) {
    kiwi.on('irc.raw.' + code, (cmd, ev) => {
      const to = plain(ev && ev.params && ev.params[1]);
      if (pending.has(to)) pending.get(to)(REFUSED[code]);
    });
  }
  kiwi.on('irc.raw.PONG', (cmd, ev) => {
    const t = String(ev.params[ev.params.length - 1]);
    for (const end of [...pending.values()]) if (end.token === t) end('');
  });
  // da chiamare subito dopo l'invio: '' se il server l'ha accettato, altrimenti il motivo
  BK.outcome = (n, to) => new Promise((resolve) => {
    if (!n || n.state !== 'connected') { resolve('non sei in linea'); return; }
    const key = plain(to);
    const end = (why) => { clearTimeout(timer); pending.delete(key); resolve(why); };
    const timer = setTimeout(() => end(n.state === 'connected' ? '' : 'la connessione è caduta'), 5000);
    end.token = 'bk' + Math.random().toString(36).slice(2, 10);
    pending.set(key, end);
    n.ircClient.raw('PING ' + end.token);
  });
  BK.warned = async (nick, text, n, say, what = 'Avviso', known) => {
    const why = known === undefined ? await BK.outcome(n, nick) : known;
    say(why ? `${what} a ${nick} non arrivato: ${why}.` : `${what} mandato a ${nick}: "${text}"`, true);
    return why;
  };
});
