// Better KiwiIrc web - chat aperte (barra veloce, contatori), suono dei messaggi, foto profilo,
// blocco dal riquadro della persona e controllo che l'avviso di blocco sia partito.
/* global kiwi, BK, KBLC */
kiwi.plugin('better-kiwi-chats', (kiwi) => {
  'use strict';
  const Vue = kiwi.Vue;
  const state = kiwi.state;
  const parts = window._kiwi_exports || {};
  const network = () => state.networks[0];

  // ================================================================ contatori: solo privati e menzioni
  // Kiwi conta ogni riga di ogni canale. Qui i canali contano solo quando nominano il nick.
  // La finestra del server mai: i suoi avvisi iniziano quasi sempre col nick e sembrerebbero menzioni.
  let patched = false;
  function patchBuffers(b) {
    if (patched || !b) return;
    patched = true;
    const P = Object.getPrototypeOf(b);
    const add = P.incrementFlag;
    const flag = P.flag;
    P.incrementFlag = function incrementFlag(name) {
      if (name === 'unread' && !this.isQuery()) return;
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
        <button type="button" class="bk-chip-go" @click="go(b)"><span>{{ b.name }}</span><b v-if="b !== active && b.flag('unread')">{{ b.flag('unread') > 99 ? '99+' : b.flag('unread') }}</b></button>
        <button v-if="b.isQuery()" type="button" class="bk-chip-x" :aria-label="'Chiudi la chat con ' + b.name" @click="shut(b)">×</button>
      </div></nav>`,
    computed: {
      active: () => state.getActiveBuffer(),
      list() {
        const n = network();
        if (!n) return [];
        const all = n.buffers.filter((b) => b.isQuery());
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
    },
  });
  function closeChat(b) {
    const name = b.name;
    const undo = BK.closeChat(b);
    BK.toast('Chat con ' + name + ' chiusa.', false, { label: 'Annulla', run: undo });
  }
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
    ['kiwi', 'Classico di KiwiIRC'],
    ['toc', 'Toc'],
    ['goccia', 'Goccia'],
    ['campanello', 'Campanello'],
    ['soffio', 'Soffio leggero'],
    ['mio', 'Un mio file audio…'],
  ];
  const canBuzz = typeof navigator.vibrate === 'function' && BK.touch();
  // sul telefono parte spento: una pagina non sa se la suoneria e' in vibrazione
  const sound = Vue.observable(Object.assign({ type: BK.touch() ? 'off' : 'toc', last: 'toc', volume: 50, buzz: canBuzz }, BK.read('sound_v1')));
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
    if (sound.buzz && canBuzz) navigator.vibrate(80);
    if (sound.type === 'off' || !(sound.volume > 0) || !wake()) return;
    if (sound.type === 'kiwi' || sound.type === 'mio') playClip(sound.type);
    if (sound.type === 'toc') note(420, 160, 0, 0.13, 0.9, 'triangle');
    if (sound.type === 'goccia') note(500, 1150, 0, 0.14, 0.6);
    if (sound.type === 'campanello') { note(1046, 1040, 0, 0.5, 0.45); note(1568, 1560, 0.09, 0.6, 0.3); }
    if (sound.type === 'soffio') note(330, 300, 0, 0.35, 0.35);
  }
  BK.playSound = play;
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
    BK.write('sound_v1', { type: sound.type, last: sound.last, volume: sound.volume, buzz: sound.buzz });
  }
  kiwi.addTab('settings', 'Suoni', {
    data: () => ({ sound, sounds: SOUNDS, canBuzz, mine: (BK.read(MINE) || {}).name || '', bad: '' }),
    template: `<div class="kiwi-appsettings-block bk-look">
      <h3>Suono dei messaggi</h3>
      <div class="kiwi-appsettings-section">
        <label><span>Suono</span><select class="bk-sound" :value="sound.type" @change="pick($event)"><option v-for="s in sounds" :key="s[0]" :value="s[0]">{{ s[1] }}</option></select></label>
        <p v-if="bad" class="bk-note" role="alert"><b>{{ bad }}</b></p>
        <p v-if="sound.type === 'mio'" class="bk-note bk-mine">{{ mine }} <button type="button" @click="$refs.file.click()">Cambia file</button><br>Suonano al massimo i primi 4 secondi. Il file resta in questo browser.</p>
        <input ref="file" class="bk-mine-file" type="file" accept="audio/*" hidden @change="load">
        <p v-if="sound.type !== 'off'" class="bk-mine"><button type="button" @click="test">Ascolta</button></p>
        <label v-if="sound.type !== 'off'"><span>Volume</span><input type="range" min="5" max="100" step="5" :value="sound.volume" @change="set({ volume: Number($event.target.value) }); test()"></label>
        <label v-if="canBuzz" class="u-checkbox-wrapper"><span>Vibrazione</span><input type="checkbox" :checked="sound.buzz" @change="set({ buzz: $event.target.checked }); test()"></label>
        <p class="bk-note">Avvisa per i messaggi privati e quando qualcuno ti nomina in un canale. Il browser non sa se il telefono è in silenzioso: in quel caso scegli "Nessuno".</p>
      </div></div>`,
    methods: {
      set: setSound,
      test: play,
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
  // campanella accanto a "Better KiwiIrc"
  BK.Bell = Vue.extend({
    data: () => ({ sound }),
    template: `<button type="button" class="bk-exit" :title="label" :aria-label="label" :aria-pressed="String(sound.type !== 'off')" @click="flip"><i class="fa" :class="sound.type === 'off' ? 'fa-bell-slash' : 'fa-bell'" aria-hidden="true"></i></button>`,
    computed: { label() { return this.sound.type === 'off' ? 'Attiva il suono dei messaggi' : 'Togli il suono dei messaggi'; } },
    methods: {
      flip() {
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
  const photo = new Map(); // account -> Promise(indirizzo, o '' se non ha una foto)
  function findPhoto(account) {
    if (!photo.has(account)) {
      photo.set(account, new Promise((done) => {
        const url = AVATARS + 'default/' + md5(account) + '.png';
        const i = new Image();
        i.onload = () => done(url);
        i.onerror = () => done('');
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
    const url = account ? await findPhoto(account) : '';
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
  function ask() {
    const n = network();
    if (!n || n.state !== 'connected') { refresh([], false); return; }
    const nicks = known().friends.map((f) => f.nick);
    if (!nicks.length) { refresh([], true); return; }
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
    refresh(heard, true);
    heard = null;
  });
  let soon = null;
  const askSoon = (ms) => { clearTimeout(soon); soon = setTimeout(ask, ms); };
  kiwi.on('irc.connected', () => askSoon(6000));
  setInterval(ask, 60000);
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
    data: () => ({ lists }),
    template: `<div class="bk-lists">
      <button type="button" @click="open('amici')"><i class="fa fa-heart" aria-hidden="true"></i> Amici <b v-if="lists.friends">{{ lists.ready ? lists.online + '/' + lists.friends : lists.friends }}</b></button>
      <button type="button" @click="open('bloccati')"><i class="fa fa-ban" aria-hidden="true"></i> Bloccati <b v-if="lists.blocked">{{ lists.blocked }}</b></button></div>`,
    methods: { open: (tab) => BK.openPanel(tab) },
  });

  // ================================================================ blocchi
  // "Ignora utente" di Kiwi nasconde soltanto, senza bloccare ne' avvisare: qui diventa un vero blocco.
  document.addEventListener('click', (e) => {
    const box = e.target.closest && e.target.closest('.kiwi-userbox-ignoreuser');
    if (!box) return;
    e.preventDefault();
    e.stopPropagation();
    const root = box.closest('.kiwi-userbox');
    const vm = root && root.__vue__;
    const nick = vm && vm.user && vm.user.nick;
    if (!nick) return;
    if (BK.isBlocked(nick)) state.$emit('input.raw', '/sblocca ' + nick);
    else if (window.confirm('Bloccare ' + nick + '? Riceverà il messaggio di avviso.')) state.$emit('input.raw', '/blocca ' + nick);
  }, true);

  // L'avviso non da' conferma: se il server lo respinge lo dice con un codice. Lo aspetto e lo riferisco.
  const REFUSED = {
    401: 'non è più in linea', 404: 'il server non lo permette', 408: 'contiene caratteri vietati', 477: 'accetta messaggi solo da nick registrati',
    531: 'accetta messaggi solo da nick registrati', 716: 'accetta messaggi solo da chi ha autorizzato', 937: 'il filtro del server lo ha respinto', 936: 'il filtro del server lo ha respinto',
  };
  const pending = new Map();
  for (const code of Object.keys(REFUSED)) {
    kiwi.on('irc.raw.' + code, (cmd, ev) => {
      const nick = String((ev && ev.params && ev.params[1]) || '').toLowerCase();
      if (pending.has(nick)) pending.get(nick)(REFUSED[code]);
    });
  }
  BK.warned = (nick, text, sent, say) => {
    if (!sent) { say(`Avviso a ${nick} non mandato: non sei in linea.`, true); return; }
    const key = nick.toLowerCase();
    const end = (why) => {
      clearTimeout(timer);
      pending.delete(key);
      say(why ? `L'avviso di blocco a ${nick} non è arrivato: ${why}.` : `Avviso mandato a ${nick}: "${text}"`, true);
    };
    const timer = setTimeout(() => end(''), 4000);
    pending.set(key, end);
  };
});
