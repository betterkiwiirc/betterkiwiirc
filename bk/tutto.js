// bk/motto.js
try {
// Better Kiwi web - messaggio personale: poche parole che chiunque legge aprendo la scheda, anche da altri client.
// Sta nel nome reale di IRC, dopo eta', genere e citta': "[25/F/Roma] Better Kiwi: cerco amici".
// Il Kiwi di SimosNap mostra quella parte alla voce "Nome reale". Non segna come assenti e non scrive nei canali.
// Il nome Better Kiwi viene prima: se il server accorcia la riga, si perde solo la fine del messaggio.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-motto', (kiwi) => {
  'use strict';
  const { Vue, state } = kiwi;
  const MAX = 60;
  const SLOGAN = ' - come KiwiIRC, ma meglio'; // per chi non scrive niente (testo approvato da Zafirho): mai un indirizzo
  const network = () => state.networks[0];
  const bytes = (s) => new TextEncoder().encode(s).length;
  // via caratteri di controllo, colori e parentesi quadre (separano eta', genere e citta')
  const clean = (s) => String(s || '').replace(/\x03(\d{1,2}(,\d{1,2})?)?/g, '').replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim();
  // pubblico e fuori dal nostro controllo: niente recapiti, e niente siti, che molti canali vietano
  const LINK = /https?:|www\.|[a-z0-9-]\.(com|it|net|org|io|me|gg|tv|app|eu|info|xyz|ly|co|chat|link|to|be|de|fr|uk|ru)(?![a-z0-9])/i;
  const PHONE = /(?:\d[\s.\-/]?){7,}/;
  const MAIL = /\S@\S/;
  const bad = (s) => (LINK.test(s) || MAIL.test(s) || PHONE.test(s) ? 'Niente siti, email o numeri di telefono: questo messaggio lo legge chiunque.' : '');

  // nome reale completo; room: quanti byte accetta il server, se lo ha detto
  function realname(asl, text, room) {
    const head = (asl ? asl + ' ' : '') + 'Better Kiwi';
    let t = [...(bad(clean(text)) ? '' : clean(text))].slice(0, MAX);
    while (room && t.length && bytes(head + ': ' + t.join('')) > room) t = t.slice(0, -1);
    if (t.length) return head + ': ' + t.join('').trim();
    return room && bytes(head + SLOGAN) > room ? head : head + SLOGAN;
  }
  // il messaggio dentro il nome reale di un'altra persona
  const read = (name) => clean((/(?:^|\] )Better Kiwi: (.*)$/.exec(name || '') || [])[1]);
  BK.motto = { MAX, DEFAULT: 'Better Kiwi' + SLOGAN, clean, bad, realname, read };

  const Box = {
    template: `<div class="bk-modal" @mousedown.self="close"><form class="bk-card" role="dialog" aria-label="Messaggio personale" @submit.prevent="save">
      <header><h1>Messaggio personale</h1><button type="button" class="bk-x" aria-label="Chiudi" @click="close">×</button></header>
      <template v-if="later"><p>{{ text ? 'Salvato.' : 'Tolto.' }} Questo server lo aggiorna quando entri: gli altri vedranno la modifica dal prossimo ingresso.</p>
        <button type="button" class="bk-go" @click="again">Esci e rientra ora</button><button type="button" class="bk-second" @click="close">Più tardi</button></template>
      <template v-else>
        <label>Che cosa vuoi far sapere di te?<input ref="text" v-model="text" name="motto" :maxlength="max" autocomplete="off" placeholder="es. Cerco amici con cui parlare di musica"></label>
        <p class="bk-help" :class="{ bad: wrong }" role="status">{{ wrong || 'Lo legge chiunque apra la tua scheda, anche con altri client. Se lo lasci vuoto, al suo posto c\\u2019è "Better Kiwi - come KiwiIRC, ma meglio".' }}</p>
        <button class="bk-go" :disabled="!!wrong">{{ text.trim() || !had ? 'Salva' : 'Togli il messaggio' }}</button>
      </template></form></div>`,
    data: () => ({ text: BK.motto.get(), had: !!BK.motto.get(), later: false, max: MAX }),
    computed: { wrong() { return bad(clean(this.text)); } },
    mounted() { this.$nextTick(() => this.$refs.text.focus()); },
    methods: {
      close() { closeBox(); },
      again() { location.reload(); },
      save() {
        if (this.wrong) return;
        this.text = clean(this.text);
        if (this.text === BK.motto.get()) { closeBox(); return; }
        if (BK.motto.set(this.text)) { BK.toast(this.text ? 'Messaggio personale aggiornato.' : 'Messaggio personale tolto.'); closeBox(); } else this.later = true;
      },
    },
  };
  let box = null;
  function closeBox() {
    if (!box) return;
    box.$el.remove();
    box.$destroy();
    box = null;
  }
  BK.openMotto = () => {
    const n = network();
    if (box || !n) return;
    if (n.state !== 'connected') { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    box = new (Vue.extend(Box))();
    box.$mount();
    document.body.appendChild(box.$el);
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBox(); });
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/client.js
try {
// Better Kiwi web - parti che l'addon non ha perche' le faceva il sito di SimosNap:
// ingresso, collegamento con due strade, identificazione, rientro automatico,
// chat private conservate, pannello, uscita.
/* global kiwi, BK, KBLC */
kiwi.plugin('better-kiwi', (kiwi, log) => {
  'use strict';
  const K = KBLC.KEYS;
  const state = kiwi.state;
  const conf = state.settings.betterKiwi || {};
  const HIST = 'history_v1';
  const LOGIN = 'login_v1';
  const RULES = 1; // da aumentare se le regole cambiano in modo importante: la conferma si chiede di nuovo
  const HIST_DAYS = 14;
  const HIST_CHATS = 40;
  const HIST_MSGS = 200;
  const HIST_CHARS = 1500000;

  // Dopo un aggiornamento il browser puo' tenere per qualche minuto la pagina vecchia coi pezzi nuovi:
  // se non combaciano si ricarica, una volta sola.
  const loaded = (/[?&]v=(\w+)/.exec((document.querySelector('script[src*="bk/addon.js"]') || {}).src) || [])[1];

  // ---------------------------------------------------------------- memoria
  const ss = {
    get(k) { try { return JSON.parse(sessionStorage.getItem('bk:' + k)); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem('bk:' + k, JSON.stringify(v)); } catch (e) { /* niente memoria */ } },
    del(k) { try { sessionStorage.removeItem('bk:' + k); } catch (e) { /* niente memoria */ } },
  };
  let login = BK.read(LOGIN) || {};
  if (conf.version && loaded && conf.version !== loaded && ss.get('reloaded') !== conf.version) {
    ss.set('reloaded', conf.version);
    location.reload();
  }
  let session = ss.get('session'); // presente se la pagina e' stata ricaricata o chiusa dal telefono
  let remember = !!login.remember;
  let net = null;
  let leaving = false;
  let inChat = false;

  // "sta scrivendo": vedi privacy.js
  const TYPING = 'buffers.share_typing';
  const typing = kiwi.Vue.observable({ on: !!state.setting(TYPING) });
  const paint = () => document.body.classList.toggle('bk-notyping', !typing.on);
  state.$watch(() => !!state.setting(TYPING), (v) => { typing.on = v; paint(); });
  paint();
  BK.typing = typing;
  BK.setTyping = (on) => { state.setting(TYPING, !!on); };
  const isService = (n) => /^(nick|chan|memo|oper|bot|host|stat|help|info|group)serv$/i.test(n) || n === '*';
  const low = (s) => String(s || '').toLowerCase();

  // ---------------------------------------------------------------- chat private conservate
  let hist = (remember ? BK.read(HIST) : ss.get(HIST)) || {};
  let histTimer = null;
  let restoring = false;

  function pruneHistory() {
    const limit = Date.now() - HIST_DAYS * 24 * 3600 * 1000;
    let rows = Object.entries(hist)
      .map(([k, v]) => [k, { name: v.name, msgs: (v.msgs || []).filter((m) => m.t > limit).slice(-HIST_MSGS) }])
      .filter(([, v]) => v.msgs.length)
      .sort((a, b) => b[1].msgs[b[1].msgs.length - 1].t - a[1].msgs[a[1].msgs.length - 1].t)
      .slice(0, HIST_CHATS);
    while (rows.length > 1 && JSON.stringify(rows).length > HIST_CHARS) rows = rows.slice(0, -1);
    hist = Object.fromEntries(rows);
  }
  function saveHistory() {
    clearTimeout(histTimer);
    histTimer = null;
    pruneHistory();
    if (remember) BK.write(HIST, hist);
    else ss.set(HIST, hist);
  }
  // Ultimi messaggi dei canali: solo in questa scheda, per ritrovarli se il telefono la ricarica.
  const ROOM_MSGS = 60;
  let rooms = (session && ss.get('rooms')) || {};
  let roomTimer = null;
  function saveRooms() {
    clearTimeout(roomTimer);
    roomTimer = null;
    ss.set('rooms', rooms);
  }
  // i: codice del messaggio, r: codice di quello a cui risponde (reply.js)
  function pack(m) {
    const g = m.tags || {};
    const row = { t: m.time, n: m.nick, m: m.message, y: m.type };
    if (g.msgid || g['draft/msgid']) row.i = g.msgid || g['draft/msgid'];
    if (g['+reply'] || g['+draft/reply']) row.r = g['+reply'] || g['+draft/reply'];
    if (g['bk/react']) row.e = g['bk/react']; // reazioni e messaggi eliminati (react.js)
    if (g['bk/gone']) row.d = 1;
    if (g['bk/foto']) row.f = g['bk/foto']; // arrivata, vista, scartata (receipts.js)
    if (g['bk/off']) row.x = g['bk/off']; // foto o file scartato da chi lo ha ricevuto (media.js)
    return row;
  }
  const unpack = (m) => ({ time: m.t, nick: m.n, message: m.m, type: m.y, tags: Object.assign({ 'bk/saved': '1' }, m.i && { msgid: m.i }, m.r && { '+reply': m.r }, m.e && { 'bk/react': m.e }, m.d && { 'bk/gone': '1' }, m.x && { 'bk/off': m.x }, m.f && { 'bk/foto': m.f }) });
  // il codice dei propri messaggi arriva un attimo dopo averli scritti
  kiwi.on('bk.msgid', (b, m) => {
    const list = b.isChannel() ? rooms[low(b.name)] : (hist[low(b.name)] || {}).msgs;
    const row = (list || []).slice().reverse().find((x) => x.n === m.nick && x.m === m.message && !x.i);
    if (!row) return;
    row.i = m.tags.msgid;
    if (b.isQuery()) touchHistory();
  });
  kiwi.on('bk.retext', (b, m, text) => { // link rimandato senza https:// (photos.js)
    const row = ((hist[low(b.name)] || {}).msgs || []).find((x) => x.t === m.time && x.n === m.nick && x.m === m.message);
    if (!row) return;
    row.m = text;
    touchHistory();
  });
  kiwi.on('bk.extra', (b, m) => {
    const list = b.isChannel() ? rooms[low(b.name)] : (hist[low(b.name)] || {}).msgs;
    const row = (list || []).find((x) => (x.i ? x.i === (m.tags.msgid || m.tags['draft/msgid']) : x.t === m.time && x.n === m.nick && x.m === m.message));
    if (!row) return;
    delete row.e;
    delete row.x;
    delete row.f;
    Object.assign(row, pack(m));
    if (b.isQuery()) touchHistory(); else if (!roomTimer) roomTimer = setTimeout(saveRooms, 5000);
  });
  function keepRoom(b, m) {
    if (!['privmsg', 'action'].includes(m.type) || !m.nick) return;
    const key = low(b.name);
    const list = rooms[key] || (rooms[key] = []);
    list.push(pack(m));
    if (list.length > ROOM_MSGS) list.shift();
    if (!roomTimer) roomTimer = setTimeout(saveRooms, 5000);
  }
  function restoreRooms() {
    restoring = true;
    try {
      for (const b of net.buffers.filter((x) => x.isChannel())) {
        b.last_read = Date.now();
        for (const m of rooms[low(b.name)] || []) {
          if (!isBlocked(m.n)) state.addMessage(b, unpack(m));
        }
      }
    } finally {
      restoring = false;
    }
  }
  function touchHistory() {
    if (!histTimer) histTimer = setTimeout(saveHistory, 1500);
  }
  kiwi.on('message.new', (ev) => {
    const m = ev && ev.message;
    const b = ev && ev.buffer;
    if (restoring || !m || !b || m.ignore) return;
    if (b.isChannel()) keepRoom(b, m);
    if (!b.isQuery() || isService(b.name)) return;
    if (!['privmsg', 'action', 'notice'].includes(m.type) || !m.nick || m.nick === '*') return;
    const key = low(b.name);
    const chat = hist[key] || (hist[key] = { name: b.name, msgs: [] });
    if (chat.msgs.some((x) => x.t === m.time && x.n === m.nick && x.m === m.message)) return;
    chat.msgs.push(pack(m));
    touchHistory();
  });
  kiwi.on('buffer.close', (ev) => {
    if (leaving || !ev || !ev.buffer) return;
    if (inChat && ev.buffer.isChannel()) delete rooms[low(ev.buffer.name)];
    if (!ev.buffer.isQuery()) return;
    delete hist[low(ev.buffer.name)]; // chat chiusa a mano: non torna
    touchHistory();
  });
  // L'altra persona cambia nick: Kiwi rinomina la chat, e i messaggi conservati devono seguirla o al rientro sarebbero due chat
  kiwi.on('irc.nick', (ev, n) => {
    const from = low(ev.nick);
    const to = low(ev.new_nick);
    if (from === to || !hist[from]) return;
    setTimeout(() => {
      if (!hist[from] || state.getBufferByName(n.id, ev.nick) || !state.getBufferByName(n.id, ev.new_nick)) return;
      const now = (hist[to] || {}).msgs || [];
      hist[to] = { name: ev.new_nick, msgs: hist[from].msgs.concat(now).sort((a, b) => a.t - b.t) };
      delete hist[from];
      touchHistory();
    }, 0);
  });
  // chiude una o piu' chat private e restituisce la funzione per riaprirle com'erano, anche se bloccate o ignorate
  BK.closeChats = (list) => {
    const was = state.getActiveBuffer();
    const back = was && { id: was.networkid, name: was.name };
    const kept = list.map((b) => ({ name: b.name, chat: hist[low(b.name)] && JSON.parse(JSON.stringify(hist[low(b.name)])) }));
    list.forEach((b) => state.removeBuffer(b));
    return () => {
      kept.forEach(({ name, chat }) => {
        const key = low(name);
        if (chat) hist[key] = { name, msgs: chat.msgs.concat(hist[key] ? hist[key].msgs : []) };
        if (state.getBufferByName(net.id, name)) return; // intanto ha riscritto: la chat c'e' gia'
        const b = state.addBuffer(net.id, name);
        b.last_read = Date.now();
        restoring = true;
        try { (chat ? chat.msgs : []).forEach((m) => state.addMessage(b, unpack(m))); } finally { restoring = false; }
      });
      touchHistory();
      if (back && state.getBufferByName(back.id, back.name)) state.setActiveBuffer(back.id, back.name);
    };
  };
  BK.closeChat = (b) => {
    const { name } = b;
    const undo = BK.closeChats([b]);
    return () => { undo(); state.setActiveBuffer(net.id, name); };
  };
  function isBlocked(nick) {
    const st = KBLC.sanitizeState(BK.read(K.STATE));
    return st.entries.some((e) => e.nicks.some((x) => low(x) === low(nick)));
  }
  BK.isBlocked = isBlocked;
  function restoreChats() {
    pruneHistory();
    restoring = true;
    try {
      for (const chat of Object.values(hist)) {
        if (isBlocked(chat.name) || state.getBufferByName(net.id, chat.name)) continue;
        const b = state.addBuffer(net.id, chat.name);
        if (!b) continue;
        b.last_read = Date.now();
        for (const m of chat.msgs) {
          state.addMessage(b, unpack(m));
        }
      }
    } finally {
      restoring = false;
    }
  }

  // ---------------------------------------------------------------- identificazione con NickServ
  // L'addon si identifica solo quando deve recuperare il nick. Se il nick e' gia' quello giusto
  // ci pensa questa parte, una volta per connessione.
  let known = false; // il server ci ha riconosciuti (900 o modo +r)
  BK.isKnown = () => known;
  BK.age = () => (session && session.age) || ''; // eta' indicata all'ingresso
  // risposta di chi non l'ha indicata: 'si' ha almeno 18 anni, 'no', oppure '' se non e' ancora servito chiederlo
  BK.adult = () => (session && session.adult) || '';
  BK.setAdult = (v) => {
    if (!session) return;
    session.adult = v;
    ss.set('session', session);
    if (remember) { login.adult = v; BK.write(LOGIN, login); }
  };
  // Kiwi rende cliccabile solo un indirizzo completo di https://, ma certi server respingono i link di chi non e'
  // registrato (SimosNap: codice 531). Si manda il link intero; al primo rifiuto photos.js lo rimanda senza https://
  // e fino al collegamento dopo restano tutti cosi'. Una prova mandata a se stessi non basta: SimosNap la lascia passare.
  let barred = false;
  BK.linksNow = () => !barred;
  BK.linksBarred = () => { barred = true; };
  function setKnown(v) {
    known = v;
    if (BK.onKnown) BK.onKnown(v);
  }
  // nick appena registrato o riconosciuto dalla chat: la password serve al rientro automatico
  BK.savePassword = (nick, password) => {
    BK.storage.local.set({ [K.SECRET]: Object.assign({}, BK.read(K.SECRET) || {}, { password }) });
    const st = KBLC.sanitizeState(BK.read(K.STATE));
    st.myNick = nick;
    BK.storage.local.set({ [K.STATE]: st });
    if (net) net.password = password;
    if (session) {
      session.nick = nick;
      if (!remember) session.password = password;
      ss.set('session', session);
    }
    if (remember) {
      login.nick = nick;
      BK.write(LOGIN, login);
    }
  };
  // La parte prima della @, che tutti vedono. Senza, Kiwi ci mette il primo nick usato, che resterebbe leggibile anche dopo
  // averlo cambiato. Sono 9 lettere a caso. Su SimosNap dura 24 ore, senza rinnovo: i bandi di Kiwi la
  // contengono, quindi reggono per un giorno, ma chi molesta non puo' seguire chi cambia nick (deciso da Zafirho, 26/12/2026). Altrove dura finche' la scheda resta aperta. BK.wipe la toglie.
  const IDENT = 'bk:ident';
  function ident() {
    const good = (v) => /^[A-Za-z][A-Za-z0-9]{8}$/.test(v || '');
    let v = '';
    try {
      const kept = BK.home && JSON.parse(localStorage.getItem(IDENT) || 'null');
      if (kept && good(kept.v) && Date.now() - kept.t < 864e5) return kept.v;
    } catch (e) { /* niente memoria */ }
    try { if (!BK.home) v = sessionStorage.getItem(IDENT) || ''; } catch (e) { /* niente memoria */ }
    if (!good(v)) {
      const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
      v = [...crypto.getRandomValues(new Uint32Array(9))].map((x) => abc[x % abc.length]).join('');
    }
    try {
      if (BK.home) localStorage.setItem(IDENT, JSON.stringify({ v, t: Date.now() }));
      else sessionStorage.setItem(IDENT, v);
    } catch (e) { /* niente memoria */ }
    return v;
  }
  let identTimer = null;
  function secret() {
    const s = BK.read(K.SECRET);
    return (s && s.password) || '';
  }
  kiwi.on('irc.raw.900', () => setKnown(true));
  kiwi.on('irc.raw.901', () => setKnown(false)); // uscita dall'account
  kiwi.on('irc.raw.MODE', (cmd, ev, n) => {
    const p = (ev && ev.params) || [];
    if (n && low(p[0]) === low(n.nick) && /^\+[a-qs-zA-Z]*r/.test(p[1] || '')) setKnown(true);
  });
  function identifySoon() {
    clearTimeout(identTimer);
    identTimer = setTimeout(() => {
      const want = low((BK.read(K.STATE) || {}).myNick);
      const pwd = secret();
      if (known || !pwd || !want || !net || net.state !== 'connected' || low(net.nick) !== want) return;
      net.ircClient.raw('PRIVMSG', 'NickServ', 'IDENTIFY ' + pwd);
    }, 3500);
  }

  // ---------------------------------------------------------------- collegamento: prima diretto, poi gateway
  const other = BK.server && new URL(BK.server.url);
  const routes = other ? [{ name: 'diretta', direct: true, server: other.hostname, port: Number(other.port) || (other.protocol === 'wss:' ? 443 : 80), tls: other.protocol === 'wss:', path: other.pathname + other.search }] : (conf.routes && conf.routes.length) ? conf.routes : [Object.assign({ name: 'diretta' }, state.settings.startupOptions)];
  const trace = [];
  const note = (s) => { trace.push(new Date().toTimeString().slice(0, 8) + ' ' + s); log(s); };

  function useRoute(r) {
    Object.assign(net.connection, { server: r.server, port: r.port, tls: !!r.tls, direct: !!r.direct, path: r.path || '' });
  }
  function dropSocket() {
    const c = net && net.ircClient && net.ircClient.connection;
    const t = c && c.transport;
    if (!t) return;
    try {
      t.disposeSocket();
      if (c.connected) t.emit('close', false);
      c.clearTimers();
      t.removeAllListeners();
      if (!net.connection.direct) t.close();
    } catch (e) {
      log('chiusura', e);
    }
  }
  function tryRoute(r) {
    return new Promise((resolve) => {
      const c = net.ircClient;
      let refused = '';
      const done = (res) => {
        clearTimeout(timer);
        c.off('registered', ok);
        c.off('close', closed);
        c.off('irc error', err);
        resolve(res);
      };
      const ok = () => { note('strada ' + r.name + ': collegata'); done({ ok: true }); };
      const err = (e) => { refused = (e && (e.reason || e.error)) || refused; };
      const closed = () => { note('strada ' + r.name + ': chiusa' + (refused ? ' (' + refused + ')' : '')); done({ ok: false, refused: refused || net.last_error }); };
      const timer = setTimeout(() => {
        note('strada ' + r.name + ': nessuna risposta');
        dropSocket();
        net.state = 'disconnected';
        done({ ok: false, refused: '' });
      }, conf.routeTimeout || 15000);
      useRoute(r);
      note('strada ' + r.name + ': provo');
      c.once('registered', ok);
      c.once('close', closed);
      c.on('irc error', err);
      c.connect();
    });
  }
  async function connectAny() {
    // la strada che ha funzionato l'ultima volta va per prima
    const last = login.route;
    const list = routes.slice().sort((a, b) => (b.name === last) - (a.name === last));
    let refused = '';
    for (const r of list) {
      const res = await tryRoute(r);
      if (res.ok) {
        login.route = r.name;
        return { ok: true };
      }
      if (res.refused) { refused = res.refused; break; } // il server ha risposto di no: inutile insistere
    }
    return { ok: false, refused };
  }

  // ---------------------------------------------------------------- una sola scheda per volta
  // Due schede con lo stesso nick si buttano fuori a vicenda.
  const chan = typeof BroadcastChannel === 'function' ? new BroadcastChannel('bk-tabs') : null;
  const tabId = Math.random().toString(36).slice(2);
  let onOther = null;
  if (chan) {
    chan.onmessage = (ev) => {
      const d = ev.data || {};
      if (d.from === tabId) return;
      if (d.type === 'who' && inChat) chan.postMessage({ type: 'here', from: tabId, nick: net && net.nick });
      if (d.type === 'here' && onOther) onOther(d.nick || '');
      if (d.type === 'take' && inChat) {
        leave(false, 'Chat spostata in un\'altra scheda');
      }
    };
  }
  function otherTab() {
    if (!chan) return Promise.resolve('');
    return new Promise((resolve) => {
      const t = setTimeout(() => { onOther = null; resolve(''); }, 350);
      onOther = (n) => { clearTimeout(t); onOther = null; resolve(n || '?'); };
      chan.postMessage({ type: 'who', from: tabId });
    });
  }

  // ---------------------------------------------------------------- rientro dopo una caduta
  let hiddenAt = 0;
  let lastKick = 0;
  let lastLine = Date.now();
  function reconnectNow(why) {
    if (!inChat || leaving || !net || net.state !== 'disconnected' || Date.now() - lastKick < 4000) return;
    lastKick = Date.now();
    log('rientro subito:', why);
    net.ircClient.connect();
  }
  // Kiwi rinuncia a rientrare se la caduta arriva nei primi 5 secondi. Qui si riprova, ma al massimo
  // 4 volte di fila: se il server ci manda via apposta non bisogna insistere.
  // Se un rientro resta appeso (server muto, rete del telefono instabile) si ricomincia dopo 20 secondi.
  let joining = 0;
  setInterval(() => {
    if (!inChat || leaving || !joining || Date.now() - joining < 20000 || document.hidden) return;
    joining = 0;
    const c = net.ircClient.connection;
    if (c && c.transport) {
      c.transport.disposeSocket();
      c.transport.emit('close', false);
    }
    reconnectNow('rientro appeso');
  }, 2000);
  let quickTries = 0;
  let connectedAt = 0;
  function onGivenUp() {
    const c = net.ircClient.connection;
    if (!inChat || leaving || (c && c.requested_disconnect)) return;
    if (Date.now() - connectedAt > 60000) quickTries = 0;
    if (quickTries >= 4) return;
    setTimeout(() => { if (!leaving && net.state === 'disconnected') net.ircClient.connect(); }, 4000 * 2 ** quickTries++);
  }
  async function checkAlive() {
    if (!inChat || leaving || !net || net.state !== 'connected') return reconnectNow('pagina di nuovo visibile');
    const asked = Date.now();
    net.ircClient.raw('PING', 'bk' + asked);
    setTimeout(() => {
      if (lastLine >= asked || !net || net.state !== 'connected' || document.hidden) return;
      const c = net.ircClient.connection; // collegamento morto senza avviso (telefono in tasca)
      if (c && c.transport) {
        c.transport.disposeSocket();
        c.transport.emit('close', false);
      }
      reconnectNow('collegamento senza risposta');
    }, 6000);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      if (histTimer) saveHistory();
      saveRooms();
    } else if (Date.now() - hiddenAt > 15000 || (net && net.state !== 'connected')) checkAlive();
  });
  window.addEventListener('pagehide', () => { if (histTimer) saveHistory(); if (inChat && !leaving) saveRooms(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) checkAlive(); });
  window.addEventListener('online', () => setTimeout(checkAlive, 500));

  function rememberChannels() {
    if (!inChat || leaving || !net) return;
    const list = net.buffers.filter((b) => b.isChannel() && b.enabled).map((b) => b.name + (b.key ? ' ' + b.key : ''));
    const joined = list.join(',');
    if (session && session.channels !== joined) {
      session.channels = joined;
      ss.set('session', session);
    }
    const b = state.getActiveBuffer();
    if (b && ss.get('active') !== b.name) ss.set('active', b.name);
  }
  setInterval(rememberChannels, 3000);

  // ---------------------------------------------------------------- il proprio nick dopo una caduta
  // Per qualche minuto il server puo' credere ancora vivo il collegamento di prima, e il nick risulta occupato:
  // Kiwi ne prende uno simile e resterebbe quello. Chi ha la password lo recupera subito (page.js);
  // per gli altri lo si richiede finche' si libera. Vale solo per un nick gia' avuto in questa sessione.
  const TRY = [3, 7, 15, 30]; // secondi tra una richiesta e l'altra, poi sempre 30
  const TRIES = 24; // circa 11 minuti
  let nickTimer = null;
  let nickAsked = 0;
  let chosen = ''; // nick chiesto da chi usa la chat
  let asked = ''; // lo stesso, come lo ha scritto
  // Maiuscole e minuscole per il server sono lo stesso nick, ma in chat si vedono. Dopo RECOVER NickServ rida' il nick come
  // lo ha scritto lui (di solito tutto minuscolo): lo si richiede come l'ha scritto chi lo usa, nelle impostazioni o con /nick.
  const written = (nick) => { const s = (BK.read(K.STATE) || {}).myNick || ''; return s && low(s) === low(nick) ? s : nick; };
  let caseTries = 0;
  let caseTimer = null;
  function keepCase(wait) {
    clearTimeout(caseTimer);
    caseTimer = setTimeout(() => {
      if (!session || leaving || !net || net.state !== 'connected' || !hasNick() || net.nick === written(session.nick) || caseTries >= 3) return;
      caseTries += 1; // se il server lo riporta indietro ogni volta, ci si ferma
      net.ircClient.raw('NICK', written(session.nick));
    }, wait);
  }
  function spell(nick) { // il modo di scriverlo da usare d'ora in poi, anche ai prossimi ingressi
    session.nick = nick;
    if (net) net.connection.nick = nick;
    if (inChat) ss.set('session', session);
    if (remember && low(login.nick) === low(nick)) { login.nick = nick; BK.write(LOGIN, login); }
    const st = KBLC.sanitizeState(BK.read(K.STATE));
    if (st.myNick && low(st.myNick) === low(nick) && st.myNick !== nick) { st.myNick = nick; BK.storage.local.set({ [K.STATE]: st }); }
  }
  BK.storage.onChanged.addListener((ch) => { // cambiato nelle impostazioni: vale subito
    const nick = ch[K.STATE] && ((BK.read(K.STATE) || {}).myNick || '');
    if (!nick || !session || low(nick) !== low(session.nick) || nick === session.nick) return;
    spell(nick);
    caseTries = 0;
    keepCase(300);
  });
  kiwi.on('network.connecting', (ev) => { // le maiuscole giuste gia' al primo messaggio verso il server
    if (!session || !net || !ev || ev.network !== net || written(session.nick) === session.nick) return;
    spell(written(session.nick));
    net.ircClient.options.nick = session.nick;
  });
  const hasNick = () => !!net && !!session && low(net.nick) === low(session.nick);
  function reclaim(i) {
    clearTimeout(nickTimer);
    if (i >= TRIES || !session || !session.had || secret() || hasNick()) return;
    nickTimer = setTimeout(() => {
      if (!inChat || leaving || net.state !== 'connected' || hasNick()) return;
      nickAsked = Date.now();
      net.ircClient.raw('NICK', session.nick);
      reclaim(i + 1);
    }, TRY[Math.min(i, TRY.length - 1)] * 1000);
  }
  kiwi.on('irc.raw.433', (cmd, ev, n) => { // ancora occupato: niente riga rossa nelle chat, lo dice l'avviso
    if (n !== net || !session || !session.had) return;
    if (net.state === 'connected') {
      if (Date.now() - nickAsked < 10000) ev.handled = true;
      return;
    }
    ev.handled = true;
    net.ircClient.raw('NICK', session.nick.slice(0, 26) + (1 + Math.floor(Math.random() * 98)));
  });
  function onNick(ev) {
    if (!session || !ev || low(ev.new_nick) !== low(net.nick)) return;
    if (low(ev.new_nick) === low(session.nick)) {
      if (ev.new_nick === asked) spell(asked); // cambiate apposta solo le maiuscole
      else keepCase(800);
      asked = '';
      if (nickAsked) BK.toast('Hai di nuovo il tuo nick, ' + session.nick + '.');
      nickAsked = 0;
      clearTimeout(nickTimer);
    } else if (low(ev.new_nick) === chosen) { // cambiato apposta: da ora e' questo da ritrovare
      clearTimeout(nickTimer);
      nickAsked = 0;
      session.nick = ev.new_nick;
      net.connection.nick = ev.new_nick;
      ss.set('session', session);
    }
  }
  let back = !!session; // rientro: ricarica della pagina o collegamento caduto
  function welcomeBack() {
    if (!session || leaving) return;
    if (session.enter) { // primo ingresso su un altro server: la pagina si e' ricaricata per questo
      delete session.enter;
      back = false;
    }
    if (hasNick()) session.had = true;
    caseTries = 0;
    keepCase(0);
    if (inChat) ss.set('session', session);
    if (back) {
      BK.toast(hasNick()
        ? 'Di nuovo in chat come ' + net.nick + ': canali e chat sono dove li avevi lasciati.'
        : 'Di nuovo in chat. ' + session.nick + ' risulta ancora occupato: lo riprendo appena si libera.');
      reclaim(0);
    }
    back = true;
  }

  // Il server non offre SASL: ci si identifica con NickServ subito dopo. Senza questo Kiwi scrive
  // "Accesso fallito" in rosso anche quando l'accesso riesce.
  kiwi.on('irc.sasl failed', (ev, n, info) => { if (ev && ev.reason === 'capability_missing' && info) info.handled = true; });

  // ---------------------------------------------------------------- uscita
  function leave(wipe, message) {
    leaving = true;
    saveHistory();
    for (const k of ['session', 'rooms', 'active']) ss.del(k);
    if (!wipe && !remember) ss.del(HIST);
    // "cancella tutto" toglie anche foto, audio e file ancora in rete
    const online = wipe && BK.host ? Promise.race([BK.host.clean(true), new Promise((r) => setTimeout(r, 5000))]) : null;
    try { net.ircClient.quit('Uscita'); } catch (e) { /* gia' fuori */ }
    if (message) ss.set('message', message);
    if (wipe) state.persistence.stopWatchingState();
    setTimeout(async () => {
      await online;
      if (wipe) BK.wipe();
      location.replace(location.pathname);
    }, 700);
  }

  // ---------------------------------------------------------------- schermata d'ingresso
  // Un server si puo' usare da qui solo se accetta collegamenti da altri siti. Non si sa in anticipo:
  // quando qualcuno lo sceglie si prova ad aprire il collegamento, senza entrare.
  const probes = new Map();
  function probe(url) {
    if (!probes.has(url)) {
      probes.set(url, new Promise((resolve) => {
        let w = null;
        const drop = () => { if (w) { w.onopen = w.onclose = null; w.close(); } };
        const done = (v) => { clearTimeout(t); drop(); if (!v) probes.delete(url); resolve(v); };
        const t = setTimeout(() => done(false), 8000);
        const attempt = (protocol) => { // come Kiwi: col protocollo IRC, poi senza
          drop();
          w = protocol ? new WebSocket(url, protocol) : new WebSocket(url);
          w.onopen = () => done(true);
          w.onclose = () => (protocol ? attempt('') : done(false));
        };
        try { attempt('text.ircv3.net'); } catch (e) { done(false); }
      }));
    }
    return probes.get(url);
  }
  const SERVERS = (conf.servers || [{ id: 'simosnap', name: 'SimosNap', channel: '#chatitaly', note: '' }]);
  const INFO = [
    { id: 'insieme', name: 'Regole', html: `<ul>
      <li>Saluta, usa parole gentili, non scrivere tutto in maiuscolo.</li>
      <li>In privato accetta un "no": chi insiste si blocca con un tocco.</li>
      <li>Niente insulti, spam o pubblicità. I moderatori possono allontanare chi disturba.</li>
      <li>Non fingerti un'altra persona, anche nel genere, e non mandare foto di altri senza permesso.</li>
      <li>Per entrare servono almeno {{ minAge }} anni, e alcuni canali sono riservati a chi ne ha 18. Se non indichi l'età, al primo file chiediamo se sei maggiorenne. Non dare telefono, indirizzo o dati bancari a chi conosci appena.</li></ul>
      <p class="bk-links"><a href="netiquette/" target="_blank" rel="noopener">Regole, consigli e netiquette</a> · <a href="chat-gratuita/" target="_blank" rel="noopener">Come funziona la chat</a></p>` },
    { id: 'anonima', name: 'Anonimato', html: `
      <p>Non chiediamo nome vero, email o telefono. Ma anonimato non vuol dire invisibilità: il server della chat vede il tuo indirizzo IP, e ognuno risponde di quello che scrive e manda. Chi guarda la tua scheda vede che usi Better Kiwi.</p>
      <p>Accanto al nick il server mostra anche una sigla casuale, senza nessun dato tuo. Su SimosNap cambia al primo ingresso dopo 24 ore, e fino ad allora resta la stessa anche se cambi nick: serve a chi modera per far valere i blocchi.</p>
      <p>Chi riceve una foto o un audio può sempre conservarli per tutelarsi.</p>
      <p>Il server predefinito non ammette VPN, proxy o Tor non autorizzati.</p>` },
    { id: 'nick', name: 'Nick e rientro', html: `
      <p>Registrare il nick non serve: chat, amici, bloccati, foto, audio, file e videochiamate funzionano anche senza. Registrarlo lo tiene tuo e permette di avere una foto profilo. Si fa dalla chat.</p>
      <p>Se cade la linea o il telefono chiude il collegamento, al ritorno il rientro è automatico: stesse chat, stessi canali, e il tuo nick appena il server lo libera. Con il nick registrato è subito.</p>
      <p>I messaggi scritti mentre eri fuori linea non arrivano: il server non li conserva.</p>` },
    { id: 'dati', name: 'I tuoi dati', html: `
      <p>Amici, bloccati e impostazioni restano in questo browser anche senza "Ricordami" e senza nick registrato.</p>
      <p>Contiamo solo quante volte si apre la pagina e quante si entra in chat, con <a href="https://www.goatcounter.com/help/privacy" target="_blank" rel="noopener noreferrer">GoatCounter</a>: niente cookie, nick, canali o messaggi.</p>
      <p>In una finestra in incognito spariscono quando la chiudi. Per conservarli usa Backup, nel pannello Better Kiwi.</p>
      <p>Su un dispositivo non tuo scegli "Esci e cancella tutto da qui".</p>` },
    { id: 'chi', name: 'Chi siamo', html: `
      <p>Better Kiwi è un client IRC per il browser, basato su KiwiIRC. IRC è un sistema di chat aperto: noi facciamo la finestra, i canali e i moderatori sono del server a cui ti colleghi.</p>
      <p>Il server predefinito è SimosNap, rete IRC italiana. È un progetto indipendente: non siamo affiliati né approvati da SimosNap, dalle altre reti in elenco o dagli autori di KiwiIRC.</p>
      <p class="bk-links"><a href="CREDITI.txt" target="_blank">Crediti e licenze</a> · <a href="https://github.com/betterkiwiirc/betterkiwiirc" target="_blank" rel="noopener noreferrer">Pagina del progetto</a></p>` },
  ];
  // segnalazioni e idee: moduli pubblici su GitHub, con versione e browser gia' scritti (chi segnala li vede e li puo' togliere)
  const PROJECT = 'https://github.com/betterkiwiirc/betterkiwiirc';
  function voiceUrl(kind) {
    const ua = navigator.userAgent;
    const has = (list) => (list.find((x) => x[0].test(ua)) || [0, 'altro'])[1];
    const browser = has([[/Firefox|FxiOS/, 'Firefox'], [/Edg/, 'Edge'], [/OPR/, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]);
    const system = has([[/Android/, 'Android'], [/iPhone|iPad/, 'iPhone o iPad'], [/Windows/, 'Windows'], [/Mac OS/, 'Mac'], [/Linux/, 'Linux']]);
    const q = kind === 'problema' ? { template: 'problema.yml', versione: BK.version, dispositivo: browser + ' su ' + system } : { template: 'idea.yml' };
    return PROJECT + '/issues/new?' + new URLSearchParams(q);
  }
  // una mail sola per tutto; su GitHub ogni richiesta ha il suo modulo
  const git = (kind, name) => `<a href="${voiceUrl(kind).replace(/&/g, '&amp;')}" target="_blank" rel="noopener noreferrer">${name}</a>`;
  const mail = (text) => `<a href="mailto:${conf.mail}?subject=Better%20Kiwi" title="Apre la tua app di posta: ${conf.mail}">${text}</a>`;
  const copy = (text) => `<button type="button" data-bk-copy="${conf.mail}" title="${conf.mail}">${text}</button>`;
  const VOICE = `${conf.mail ? `<p><b>Problemi o idee?</b> ${mail(conf.mail)} · ${copy('copia come testo')}</p>` : ''}
    <p>${conf.mail ? 'Oppure' : 'Problemi o idee?'} su GitHub, in pubblico: ${git('problema', 'segnala un problema')} · ${git('idea', 'proponi un\'idea')}</p>`;
  // nel pannello lo spazio e' poco: una riga sola
  const VOICE_LINE = `<p><b>Problemi o idee?</b> ${conf.mail ? mail('Scrivici') + ' · ' + copy('copia email') + ' · ' : ''}${git('problema', 'GitHub')}</p>`;
  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('[data-bk-copy]');
    if (!b) return;
    const text = b.dataset.bkText || (b.dataset.bkText = b.textContent);
    try { await navigator.clipboard.writeText(b.dataset.bkCopy); b.textContent = 'copiata'; } catch (err) { b.textContent = b.dataset.bkCopy; } // se non si puo' copiare, almeno si legge
    setTimeout(() => { b.textContent = text; }, 2500);
  });

  // conteggio delle visite (GoatCounter): solo "pagina aperta" e "entrata in chat", con la rete se e' in elenco.
  // Nessun codice di altri nella pagina: si chiede solo un'immagine. Mai nick, canali, messaggi o indirizzi scritti a mano.
  function count(path, event) {
    const c = conf.count;
    if (!c || location.hostname !== c.host) return;
    const q = { p: path, t: path === '/' ? 'Pagina iniziale' : path, b: navigator.webdriver ? 153 : 0, rnd: Math.random().toString(36).slice(2, 7) };
    if (event) q.e = 'true';
    const from = !event && document.referrer ? new URL(document.referrer).origin : '';
    if (from && from !== location.origin) q.r = from;
    const i = new Image();
    i.referrerPolicy = 'no-referrer';
    i.src = c.url + '?' + new URLSearchParams(q);
  }
  count('/');
  let tag = ''; // eta', genere e citta' come partono nel nome reale
  // cambio durante la chat. true: il server lo ha gia' detto agli altri; false: lo fara' al prossimo ingresso
  BK.motto.get = () => (session && session.motto) || '';
  BK.motto.set = (text) => {
    session.motto = text;
    ss.set('session', session);
    if (remember) { login.motto = text; BK.write(LOGIN, login); }
    const room = Number(net.ircClient.network.options.NAMELEN) || 0;
    net.gecos = BK.motto.realname(tag, text, room);
    if (!net.ircClient.network.cap.isEnabled('setname')) return false;
    net.ircClient.raw('SETNAME', net.gecos);
    return true;
  };
  const Start = {
    template: `
      <div class="bk-start">
        <main v-if="!auto" class="bk-home">
        <div class="bk-side">
        <section class="bk-hero">
          <h1 class="bk-logo"><img class="bk-logo-icon" src="bk/icons/icon-192.png" alt="" width="116" height="116"><img class="bk-logo-name" src="bk/icons/nome.svg" alt="Better Kiwi" width="499" height="83"></h1>
          <p class="bk-claim">La chat anonima che ti tutela</p>
          <p class="bk-lead">Una chat italiana gratuita per conoscere gente nuova, senza registrarti: scegli un nome, entra e saluta. C'è chi ha voglia di parlare, in compagnia o a tu per tu.</p>
        </section>
        <ul class="bk-perks">
          <li><i class="fa fa-comments" aria-hidden="true"></i><span><b>Incontra persone</b> nei canali, poi continua in privato con chi ti va.</span></li>
          <li><i class="fa fa-camera" aria-hidden="true"></i><span><b>Foto e audio a tempo</b>, anche per una sola visualizzazione.</span></li>
          <li><i class="fa fa-shield" aria-hidden="true"></i><span><b>Decidi tu con chi parlare</b>: i blocchi restano anche dopo una disconnessione.</span></li>
          <li><i class="fa fa-refresh" aria-hidden="true"></i><span><b>Cade la linea? Il rientro è automatico</b>, da telefono e da computer: ritrovi il tuo nick, i canali e le chat aperte.</span></li>
          <li><i class="fa fa-child" aria-hidden="true"></i><span><b>Tutela dei minori</b>: chi indica meno di 18 anni può chattare, ma niente foto, audio, video e file.</span></li>
        </ul>
        <section class="bk-more-info">
          <div class="bk-pick" role="tablist" aria-label="Da sapere">
            ${INFO.map((x) => `<button type="button" role="tab" id="bk-t-${x.id}" aria-controls="bk-p-${x.id}" :aria-selected="String(info === '${x.id}')" :class="{ on: info === '${x.id}' }" @click="info = '${x.id}'">${x.name}</button>`).join('')}
          </div>
          <div class="bk-pages">
            ${INFO.map((x) => `<div role="tabpanel" id="bk-p-${x.id}" aria-labelledby="bk-t-${x.id}" :class="{ on: info === '${x.id}' }">${x.html}</div>`).join('')}
          </div>
        </section>
        </div>
        <form class="bk-card" @submit.prevent="go(false)">
          <p v-if="message" class="bk-info">{{ message }}</p>
          <div v-if="error" class="bk-error" role="alert">{{ error }}
            <details v-if="trace"><summary>Dettagli tecnici</summary><pre>{{ trace }}</pre></details></div>
          <div v-if="busyNick" class="bk-info">La chat è già aperta in un'altra scheda{{ busyNick === '?' ? '' : ' come ' + busyNick }}.
            <button type="button" class="bk-second" @click="takeOver">Spostala qui</button></div>
          <label class="bk-name">Come vuoi farti chiamare?<input v-model.trim="nick" name="username" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="31" placeholder="il tuo nick" required aria-describedby="bk-h-nick"></label>
          <p id="bk-h-nick" class="bk-help" :class="{ bad: nick && !nickOk }">Senza spazi, accenti o punti. Non può iniziare con un numero.</p>
          <div class="bk-row">
            <label>Età<input v-model.number="age" type="number" name="age" inputmode="numeric" :min="minAge" max="99" placeholder="facoltativa"></label>
            <label>Genere<select v-model="sex" name="sex"><option value="">Non indicato</option><option value="F">Donna</option><option value="M">Uomo</option><option value="O">Altro</option></select></label>
          </div>
          <p class="bk-help bk-who" :class="{ bad: !ageOk }">{{ ageOk ? age && age < 18 ? 'Sotto i 18 anni si chatta soltanto: niente foto, audio e file.' : 'Facoltativi, li vede chiunque sia in chat. Sotto i 18 anni ci sono restrizioni su foto, audio, file e alcuni canali.' : 'L\\u2019età va da ' + minAge + ' a 99 anni, oppure lasciala vuota.' }}</p>
          <div class="bk-row">
            <label>Server<select v-model="server" name="server"><option v-for="s in servers" :key="s.id" :value="s.id">{{ s.name }}</option><option value="*">Altro indirizzo…</option></select></label>
            <label>Password del nick<input v-model="password" type="password" name="password" autocomplete="current-password" placeholder="solo se registrato"></label>
          </div>
          <label v-if="server === '*'" class="bk-where bk-address">Indirizzo<input v-model.trim="custom" name="address" placeholder="wss://…" autocapitalize="off" spellcheck="false"></label>
          <p class="bk-help bk-server" :class="{ bad: reach === 'no' || (server === '*' && custom && !place) }" role="status">{{ serverNote }}</p>
          <button type="button" class="bk-apri" :aria-expanded="String(more)" aria-controls="bk-dettagli" @click="open = !more"><span>{{ more ? 'Chiudi i dettagli facoltativi' : 'Aggiungi altri dettagli' }}
            <small>Città, messaggio personale, canali, "sta scrivendo"</small></span><i class="fa" :class="more ? 'fa-chevron-up' : 'fa-chevron-down'" aria-hidden="true"></i></button>
          <p v-show="!more" class="bk-help bk-sum">{{ summary }}</p>
          <div v-show="more" id="bk-dettagli">
            <label>Città<input v-model.trim="city" name="city" maxlength="40" autocomplete="off"></label>
            <label class="bk-say">Messaggio personale<input v-model="motto" name="motto" :maxlength="mottoMax" autocomplete="off" placeholder="es. Cerco amici con cui parlare di musica"></label>
            <p class="bk-help" :class="{ bad: mottoBad }">{{ mottoBad || (motto ? 'Città e messaggio li legge chiunque apra la tua scheda, anche con altri client.' : 'Se lo lasci vuoto, nella tua scheda c\\u2019è "Better Kiwi - come KiwiIRC, ma meglio".') }}</p>
            <label>Canali<input v-model.trim="channels" name="channels" autocapitalize="off" spellcheck="false" placeholder="#canale"></label>
            <p v-if="adultRoom" class="bk-help">{{ adultRoom }} è un canale per adulti: se non ti interessa, toglilo da qui.</p>
            <label class="bk-check bk-writes"><input :checked="typing.on" type="checkbox" @change="setTyping($event.target.checked)"><span>Mostra "sta scrivendo…"
              <small>Vedi quando gli altri scrivono, e loro vedono quando scrivi tu. Se è spento, nessuna delle due cose.</small></span></label>
          </div>
          <label class="bk-check bk-keep"><input v-model="keep" type="checkbox" name="keep"><span>Ricordami su questo dispositivo
            <small>Conserva questi dati, la password e le chat private degli ultimi 14 giorni. Lascialo spento sui dispositivi condivisi.</small></span></label>
          <label class="bk-check bk-rules"><input v-model="rules" type="checkbox" name="rules"><span>Ho letto e accetto <a href="netiquette/" target="_blank" rel="noopener noreferrer">regole, consigli e netiquette</a>
            <small>Senza questa conferma non si entra in chat.</small></span></label>
          <button class="bk-go" :disabled="working || !ready">{{ working ? 'Mi collego…' : 'Entra in chat' }}</button>
        </form>
        <div class="bk-voice">${VOICE}</div>
        </main>
        <div v-else class="bk-card bk-auto" role="status">
          <img src="bk/icons/icon-192.png" alt="" width="72" height="72">
          <p>{{ first ? 'Entro' : 'Rientro' }} in chat come <b>{{ nick }}</b>…</p>
          <button type="button" class="bk-second" @click="stopAuto">Annulla</button>
        </div>
      </div>`,
    data() {
      const s = session || login;
      const listed = !BK.server || SERVERS.some((x) => x.id === BK.server.id);
      return {
        nick: written(s.nick || ''), password: secret(), age: s.age || '', sex: s.sex || '', city: s.city || '', motto: s.motto || '',
        // chi era gia' entrato prima della 0.21.3 riceve una volta sola i canali di partenza per adulti (base)
        channels: decodeURIComponent(location.hash || '') || (s.channels === undefined || (!session && s.base !== 2 && this.isUsual(s.channels)) ? this.usual(BK.server ? BK.server.id : 'simosnap', s.age) : s.channels),
        rules: !!session || login.rules === RULES, // chi rientra ha gia' confermato; "Ricordami" conserva la conferma
        keep: remember, typing: BK.typing, working: false, auto: !!session, first: !!(session && session.enter), error: '', trace: '', busyNick: '',
        message: ss.get('message') || '', info: 'insieme',
        servers: SERVERS, server: BK.server ? (listed ? BK.server.id : '*') : 'simosnap', custom: listed ? '' : BK.server.url, reach: '',
        mottoMax: BK.motto.MAX, open: false,
        minAge: state.getSetting('settings.plugin-asl.allowedAge').min,
      };
    },
    computed: {
      nickOk() { return /^[a-z_\\[\]{}^`|][a-z0-9_\-\\[\]{}^`|]*$/i.test(this.nick); },
      ageOk() { return this.age === '' || (Number.isInteger(this.age) && this.age >= this.minAge && this.age <= 99); },
      more() { return this.open || !!this.mottoBad; }, // un errore non resta mai nascosto
      // il canale in piu' per adulti, finche' e' quello proposto da noi
      adultRoom() { const r = this.row; return r && r.adult && this.usual(r.id, this.age) === r.adult && this.isUsual(this.channels) ? r.adult.split(', ').pop() : ''; },
      // i canali si dicono anche a dettagli chiusi; quello che riguarda la scheda sta dentro (scelta di Zafirho)
      summary() {
        const all = this.channels.split(',').map((x) => x.trim().split(/\s+/)[0]).filter(Boolean);
        const rooms = all.length > 3 ? all.slice(0, 2).join(', ') + ' e altri ' + (all.length - 2) : all.join(' e ');
        return rooms ? 'Entri in ' + rooms + (this.adultRoom ? ' (per adulti)' : '') + '.' : 'Non entri in nessun canale: lo scegli dopo.';
      },
      mottoBad() { return BK.motto.bad(BK.motto.clean(this.motto)); },
      ready() { return this.nickOk && this.ageOk && !this.mottoBad && !!this.place && this.rules; },
      row() { return SERVERS.find((x) => x.id === this.server); },
      address() { return this.server === '*' ? this.custom : this.row.url || state.settings.startupOptions.server; },
      // server scelto, o null se l'indirizzo scritto a mano non va
      place() {
        if (this.server !== '*') return this.row;
        try {
          const u = new URL(/^wss:\/\//i.test(this.custom) ? this.custom : 'wss://' + this.custom);
          return this.custom && /\./.test(u.hostname) ? { id: u.host + (u.pathname === '/' ? '' : u.pathname), name: u.hostname, url: u.href } : null;
        } catch (e) { return null; }
      },
      serverNote() {
        if (this.server === '*' && !this.place) return this.custom ? 'Indirizzo non valido: deve essere simile a wss://irc.esempio.org' : 'Scrivi l\'indirizzo per browser (wss://) della rete.';
        const check = { wait: ' Controllo se risponde…', si: ' Risponde.', no: '' }[this.reach] || '';
        if (this.reach === 'no') return 'Da questa pagina non risponde: forse accetta solo il proprio sito.';
        return (this.server === '*' ? 'Rete aggiunta da te.' : this.row.note) + check;
      },
    },
    watch: {
      place(now) {
        this.look();
        if (!now) return;
        const same = now.id === (BK.server ? BK.server.id : 'simosnap');
        this.password = same ? secret() : ''; // la password di una rete non va mandata a un'altra
        if (!this.channels || this.isUsual(this.channels)) this.channels = this.usual(now.id, this.age);
      },
      age(now) { if (this.place && this.isUsual(this.channels)) this.channels = this.usual(this.place.id, now); },
    },
    created() {
      ss.del('message');
      if (session) {
        if (session.password && !this.password) this.password = session.password;
        this.go(false);
      }
    },
    methods: {
      // canali di partenza: chi indica un'eta' da 18 anni in su ne trova uno in piu' (config.json, "adult")
      usual(id, age) {
        const x = SERVERS.find((s) => s.id === id) || {};
        return (Number(age) >= 18 && Number(age) <= 99 && x.adult) || x.channel || '';
      },
      isUsual(list) {
        const same = (a) => String(a || '').toLowerCase().replace(/\s*,\s*/g, ',');
        return !!list && SERVERS.some((x) => [x.channel, x.adult].some((c) => c && same(c) === same(list)));
      },
      look() {
        clearTimeout(this.lookTimer);
        const url = this.place && this.place.url;
        this.reach = url ? 'wait' : '';
        if (!url) return;
        this.lookTimer = setTimeout(async () => {
          const v = await probe(url);
          if (this.place && this.place.url === url) this.reach = v ? 'si' : 'no';
        }, this.server === '*' ? 900 : 0);
      },
      stopAuto() {
        ss.del('session');
        location.reload();
      },
      takeOver() {
        this.busyNick = '';
        if (chan) chan.postMessage({ type: 'take', from: tabId });
        this.working = true;
        setTimeout(() => { this.working = false; this.go(true); }, 1800);
      },
      setTyping: (on) => BK.setTyping(on),
      async go(force) {
        if (this.working || !this.ready) return;
        this.working = true;
        this.error = '';
        this.message = '';
        const id = BK.server ? BK.server.id : 'simosnap';
        if (this.place.id !== id) { // amici, bloccati e chat sono separati per server: si riparte coi dati giusti
          BK.setServer(this.place);
          this.store();
          session.enter = true;
          ss.set('session', session);
          location.reload();
          return;
        }
        if (!force) {
          this.busyNick = await otherTab();
          if (this.busyNick) {
            this.working = false;
            this.auto = false;
            return;
          }
        }
        this.store();
        this.prepare();
        const res = await connectAny();
        this.working = false;
        if (!res.ok) {
          this.auto = false;
          this.trace = trace.slice(-8).join('\n');
          this.error = res.refused
            ? 'Il server ha rifiutato l\'ingresso: ' + res.refused
            : BK.home ? 'Non riesco a raggiungere SimosNap. Controlla la connessione e riprova tra poco.'
              : BK.serverName + ' non risponde: potrebbe accettare solo il proprio sito, o essere spento. Riprova o scegli un altro server.';
          return;
        }
        this.finish();
      },
      store() {
        remember = this.keep;
        BK.keepSecrets(remember);
        if (!remember) BK.forgetChats();
        const sec = Object.assign({}, BK.read(K.SECRET) || {});
        if (this.password) sec.password = this.password;
        else delete sec.password;
        BK.storage.local.set({ [K.SECRET]: sec });
        const st = KBLC.sanitizeState(BK.read(K.STATE));
        st.myNick = this.password ? this.nick : ''; // il recupero serve solo ai nick registrati
        BK.storage.local.set({ [K.STATE]: st });
        const data = { nick: this.nick, age: this.age, sex: this.sex, city: this.city, motto: BK.motto.clean(this.motto), channels: this.channels, base: 2 };
        const was = session || login;
        if (!this.age && was.adult && low(was.nick) === low(this.nick)) data.adult = was.adult; // stessa persona: non si richiede
        login = remember ? Object.assign({ remember: true, route: login.route, rules: RULES }, data) : { route: login.route };
        BK.write(LOGIN, login);
        // la sessione della scheda basta a rientrare dopo un ricaricamento
        const had = session && low(session.nick) === low(this.nick) ? { had: session.had, enter: session.enter } : {};
        session = Object.assign(remember ? {} : { password: this.password }, data, had);
      },
      prepare() {
        const r = routes[0];
        const asl = this.age || this.sex || this.city
          ? '[' + [this.age || '*', this.sex || 'U'].concat(this.city ? this.city.replace(/[[\]/]/g, ' ') : []).join('/') + ']' : '';
        if (!net) {
          net = state.addNetwork(BK.serverName, this.nick, { server: r.server, port: r.port, tls: r.tls, direct: r.direct, path: r.path || '' });
          BK.askEcho(net.ircClient);
          net.ircClient.on('raw', (ev) => { if (ev && ev.from_server) lastLine = Date.now(); });
          net.ircClient.on('registered', () => { connectedAt = Date.now(); joining = 0; identifySoon(); setTimeout(welcomeBack, 1200); });
          net.ircClient.on('nick', (ev) => setTimeout(onNick, 0, ev));
          const change = net.ircClient.changeNick;
          net.ircClient.changeNick = function (n) { chosen = low(n); asked = String(n || ''); return change.apply(this, arguments); };
          net.ircClient.on('close', onGivenUp);
          net.ircClient.on('connecting', () => { barred = false; setKnown(false); joining = Date.now(); });
        }
        net.connection.nick = this.nick;
        net.username = ident();
        net.password = this.password; // usata solo se il server offre SASL
        // dopo la parentesi c'e' posto per un testo libero: ci riconosciamo da quello (userbox.js), col messaggio personale (motto.js)
        tag = asl;
        net.gecos = BK.motto.realname(asl, this.motto);
        const wanted = this.channels.split(',').map((x) => x.trim()).filter(Boolean);
        net.buffers.filter((b) => b.isChannel()).forEach((b) => state.removeBuffer(b));
        let first = null;
        for (const w of wanted) {
          const [raw, key] = w.split(/\s+/);
          const b = state.addBuffer(net.id, /^[#&]/.test(raw) ? raw : '#' + raw);
          b.enabled = true;
          if (key) b.key = key;
          first = first || b;
        }
        restoreChats();
        restoreRooms();
        const last = this.auto && ss.get('active');
        state.setActiveBuffer(net.id, (last && state.getBufferByName(net.id, last) ? { name: last } : first || net.serverBuffer()).name);
      },
      finish() {
        inChat = true;
        if (remember) BK.write(LOGIN, login);
        ss.set('session', session);
        state.persistence.watchStateForChanges();
        this.$emit('start');
        count('entrata-' + (BK.server && !SERVERS.some((x) => x.id === BK.server.id) ? 'altro-server' : BK.server ? BK.server.id : 'simosnap'), true);
      },
    },
  };
  kiwi.addStartup('better-kiwi', Start);

  // ---------------------------------------------------------------- pannello
  let panel = null;
  // Logo compatto: fetta e nome su una riga.
  const MARK = '<img src="bk/icons/icon-192.png" alt=""><img src="bk/icons/nome.svg" alt="Better Kiwi">';
  const phone = () => window.innerWidth <= 769;
  function togglePanel(show) {
    if (!panel) {
      panel = document.createElement('aside');
      panel.id = 'bk-panel';
      panel.setAttribute('aria-label', 'Pannello Better Kiwi');
      const bar = document.createElement('header');
      const logo = document.createElement('b');
      logo.className = 'bk-mark';
      logo.innerHTML = MARK;
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = '\u00d7';
      x.setAttribute('aria-label', 'Chiudi il pannello');
      x.onclick = () => togglePanel(false);
      bar.append(logo, x);
      const frame = document.createElement('iframe');
      frame.title = 'Pannello Better Kiwi';
      frame.src = 'bk/panel/index.html?v=' + conf.version; // mai il pannello vecchio dalla memoria del browser
      // Nella configurazione iniziale il logo grande sta dentro: qui sopra non si ripete.
      frame.addEventListener('load', () => {
        const body = frame.contentDocument.body;
        const sync = () => panel.classList.toggle('setup', body.classList.contains('setup'));
        new MutationObserver(sync).observe(body, { attributes: true, attributeFilter: ['class'] });
        sync();
        // telefono: con la tastiera aperta lo spazio e' poco, la riga dei contatti si toglie finche' si scrive
        const doc = frame.contentDocument;
        frame.contentWindow.addEventListener('keydown', (e) => { if (!panelKey(e) && BK.onKey) BK.onKey(e); }, true); // scorciatoie anche da qui
        const writes = () => { const e = doc.activeElement; return !!e && (e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && !/^(?:checkbox|radio|file|button|submit)$/.test(e.type))); };
        const typed = () => {
          const on = phone() && writes();
          panel.classList.toggle('typing', on);
          if (on === doc.body.classList.contains('typing')) return;
          doc.body.classList.toggle('typing', on); // via anche il logo grande della configurazione iniziale
          if (on) doc.activeElement.scrollIntoView({ block: 'center' });
        };
        frame.contentWindow.addEventListener('resize', () => { if (doc.body.classList.contains('typing')) doc.activeElement.scrollIntoView({ block: 'center' }); });
        doc.addEventListener('focusin', typed);
        doc.addEventListener('focusout', () => setTimeout(typed, 200));
      });
      const voice = document.createElement('div');
      voice.className = 'bk-voice';
      voice.innerHTML = VOICE_LINE;
      panel.append(bar, frame, voice);
      document.body.appendChild(panel);
      show = true;
    }
    const on = show === undefined ? !panel.classList.contains('on') : show;
    panel.classList.toggle('on', on);
    document.body.classList.toggle('bk-with-panel', on);
    window.dispatchEvent(new Event('resize'));
    if (on && phone()) state.$emit('statebrowser.hide');
  }
  BK.openPanel = (tab) => {
    BK.panelTab = tab; // letto dal pannello alla prima apertura
    if (BK.showTab) BK.showTab(tab);
    togglePanel(true);
  };
  BK.closePanelOnPhone = () => { if (phone()) togglePanel(false); };
  function panelKey(e) {
    if (!e.altKey || !e.shiftKey || e.code !== 'KeyK' || !inChat) return false;
    e.preventDefault();
    togglePanel();
    return true;
  }
  document.addEventListener('keydown', panelKey);

  kiwi.addUi('browser', {
    template: `
      <div class="bk-tools">
        <button type="button" class="bk-open bk-mark" title="Apri il pannello Better Kiwi" @click="open">${MARK}</button>
        <component :is="bell" v-if="bell"/>
        <button type="button" class="bk-exit" title="Esci dalla chat" aria-label="Esci dalla chat" @click="menu = !menu"><i class="fa fa-sign-out" aria-hidden="true"></i></button>
        <div v-if="menu" class="bk-menu">
          <button type="button" @click="exit(false)">Esci dalla chat</button>
          <button type="button" @click="exit(true)">Esci e cancella tutto da qui</button>
        </div>
      </div>`,
    data: () => ({ menu: false, bell: null }),
    created() { this.bell = BK.Bell; },
    methods: {
      open() { togglePanel(); },
      exit(wipe) {
        if (wipe && !window.confirm('Cancellare da questo dispositivo nick, password, blocchi, amici, impostazioni e chat private? Vengono tolti anche foto, audio e file che hai mandato e che sono ancora in rete.')) return;
        leave(wipe);
      },
    },
  });

  state.$watch('ui.is_touch', () => document.body.classList.add('bk-touch'));
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/who.js
try {
// Better Kiwi web - lista del canale: la provenienza accanto al nick e i filtri per genere, eta' e provenienza.
// I dati sono quelli che ognuno scrive entrando ([eta'/genere/citta'], letti dal plugin asl). La lista e' quella di
// Kiwi: build.mjs ci innesta <bk-lista> (i filtri), <bk-from> (la provenienza) e BK.who.ok (chi resta in elenco).
/* global kiwi, BK */
kiwi.plugin('better-kiwi-lista', (kiwi) => {
  'use strict';
  const { Vue, state } = kiwi;
  const ADULT = 18;
  const SEX = [['_female', 'Donna'], ['_male', 'Uomo'], ['_other', 'Altro']];
  const f = Vue.observable({ sex: [], from: '', to: '', place: '', pick: false, live: false }); // pick: provenienza scelta dall'elenco, quindi esatta
  const news = Vue.observable({ n: 0 }); // il plugin asl scrive i dati fuori da Vue: dopo di lui si avvisa la lista
  const bump = () => { news.n += 1; };
  kiwi.on('irc.wholist', bump);
  kiwi.on('irc.join', bump);
  kiwi.on('irc.setname', bump);

  // chi ha scritto, o sta scrivendo, negli ultimi minuti: il Kiwi di SimosNap li mette in un gruppo a parte
  const LIVE = 5 * 60000;
  const spoke = new Map(); // "rete/canale/nick" -> quando
  const spokeKey = (n, name, nick) => (n + '/' + name + '/' + nick).toLowerCase();
  const heard = (cmd, ev, n) => {
    const to = (ev.params || [])[0];
    if (!n || !ev.nick || !n.isChannelName(to || '') || (ev.tags && ev.tags.batch)) return; // batch: cronologia
    if (cmd === 'TAGMSG' && (ev.tags || {})['+typing'] !== 'active') return;
    const k = spokeKey(n.id, to, ev.nick);
    const fresh = !(Date.now() - spoke.get(k) < LIVE);
    spoke.set(k, Date.now());
    if (f.live && fresh) bump();
  };
  kiwi.on('irc.raw.PRIVMSG', heard);
  kiwi.on('irc.raw.TAGMSG', heard);
  setInterval(() => {
    let gone = false;
    spoke.forEach((t, k) => { if (Date.now() - t >= LIVE) { spoke.delete(k); gone = true; } });
    if (gone && f.live) bump();
  }, 15000);
  const live = (u) => { const b = state.getActiveBuffer(); return news.n >= 0 && !!b && spoke.has(spokeKey(b.networkid, b.name, u.nick)); };

  const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const asl = (u) => (news.n >= 0 && u && u.asl) || {};
  const place = (u) => { const l = String(asl(u).l || '').trim(); return /^[*\-.?/\s]*$/.test(l) ? '' : l; };
  const minor = (u) => Number(asl(u).a) > 0 && Number(asl(u).a) < ADULT;
  const on = () => !!(f.live || f.sex.length || Number(f.from) || Number(f.to) || f.place.trim());
  // Chi indica meno di 18 anni non si puo' cercare per genere, eta' o provenienza, e non ha i filtri.
  const barred = () => { const n = state.getActiveNetwork(); return !!n && BK.minors.stopped(n, n.nick) === 'io'; };
  const here = (u) => !f.place.trim() || (f.pick ? plain(place(u)) === plain(f.place) : plain(place(u)).includes(plain(f.place)));
  function fits(u) { // tutto tranne la provenienza
    if (minor(u) || (f.live && !live(u))) return false;
    const a = asl(u);
    const age = Number(a.a) || 0;
    if (f.sex.length && !f.sex.includes(a.s)) return false;
    if (Number(f.from) && !(age >= Number(f.from))) return false;
    if (Number(f.to) && !(age && age <= Number(f.to))) return false;
    return true;
  }
  const ok = (u) => !on() || barred() || (fits(u) && here(u));
  const clear = () => Object.assign(f, { sex: [], from: '', to: '', place: '', pick: false, live: false });
  BK.who = { ok, clear };

  Vue.component('bk-from', {
    props: ['user'],
    template: '<span v-if="place" class="bk-from" :title="place">{{ place }}</span>',
    computed: { place() { return place(this.user); } },
  });

  Vue.component('bk-lista', {
    props: ['nicklist'],
    template: `<div v-if="!barred" class="bk-lista" :class="{ 'bk-on': on }">
      <div class="bk-lista-top">
        <button type="button" class="bk-lista-go" :aria-expanded="String(open)" @click="open = !open"><i class="fa fa-filter" aria-hidden="true"></i> <span>{{ on ? said : 'Genere, età, provenienza' }}</span> <i class="fa" :class="open ? 'fa-angle-up' : 'fa-angle-down'" aria-hidden="true"></i></button>
        <button v-if="on" type="button" class="bk-lista-off" @click="clear">Togli</button></div>
      <div v-if="open" class="bk-lista-form">
        <button type="button" class="bk-lista-live" :aria-pressed="String(f.live)" title="Chi ha scritto, o sta scrivendo, negli ultimi 5 minuti" @click="f.live = !f.live">Attivi ora</button>
        <div class="bk-lista-sex" role="group" aria-label="Genere"><button v-for="s in SEX" :key="s[0]" type="button" :aria-pressed="String(f.sex.includes(s[0]))" @click="flip(s[0])">{{ s[1] }}</button></div>
        <div class="bk-lista-age"><label>Età da <input v-model="f.from" type="number" inputmode="numeric" min="18" max="99" placeholder="18"></label><label>a <input v-model="f.to" type="number" inputmode="numeric" min="18" max="99" placeholder="99"></label></div>
        <label class="bk-lista-place">Provenienza <input v-model="f.place" type="text" maxlength="40" autocomplete="off" placeholder="Scrivi o scegli" @input="f.pick = false"></label>
        <div v-if="places.length" class="bk-lista-places" role="group" aria-label="Provenienze presenti in canale"><button v-for="p in places" :key="p.key" type="button" :aria-pressed="String(chosen(p))" :title="p.name" @click="take(p)"><span>{{ p.name }}</span> <b>{{ p.n }}</b></button></div>
        <p v-else class="bk-lista-none">{{ f.place.trim() ? 'Nessuna provenienza corrisponde.' : 'Nessuna provenienza indicata.' }}</p></div>
      <p v-if="on" class="bk-lista-note" role="status">{{ count }}</p></div>`,
    data: () => ({ open: false, f, SEX }),
    computed: {
      barred,
      on,
      people() { return Object.values(this.nicklist.buffer.users); },
      // Le provenienze presenti, con quante persone: contano gli altri filtri; scrivendo l'elenco si accorcia.
      places() {
        if (!this.open) return [];
        const seen = new Map();
        for (const u of this.people) {
          const name = place(u);
          const key = plain(name);
          if (!key || !fits(u) || !(f.pick || here(u))) continue;
          const p = seen.get(key);
          if (!p) seen.set(key, { key, name, n: 1 });
          else { p.n += 1; if (p.name === p.name.toLowerCase()) p.name = name; } // meglio "Roma" di "roma"
        }
        return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
      },
      said() {
        const a = [Number(f.from) || 0, Number(f.to) || 0];
        const age = a[0] && a[1] ? `${a[0]}-${a[1]} anni` : a[0] ? `da ${a[0]} anni` : a[1] ? `fino a ${a[1]} anni` : '';
        return [SEX.filter((s) => f.sex.includes(s[0])).map((s) => s[1]).join(' o '), age, f.place.trim(), f.live && 'attivi ora'].filter(Boolean).join(', ');
      },
      count() {
        const all = this.people;
        const yes = all.filter(ok).length;
        const mute = all.filter((u) => (f.sex.length && !SEX.some((s) => s[0] === asl(u).s)) || ((Number(f.from) || Number(f.to)) && !Number(asl(u).a)) || (f.place.trim() && !place(u))).length;
        return `${yes || 'Nessuna'} ${yes > 1 ? 'persone' : 'persona'} su ${all.length}.` + (mute ? ` ${mute} non ${mute > 1 ? 'hanno' : 'ha'} indicato questi dati.` : '');
      },
    },
    methods: {
      clear,
      chosen: (p) => f.pick && plain(f.place) === p.key,
      take(p) { const off = this.chosen(p); Object.assign(f, { place: off ? '' : p.name, pick: !off }); },
      flip(s) { f.sex = f.sex.includes(s) ? f.sex.filter((x) => x !== s) : f.sex.concat(s); },
    },
  });
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/interest.js
try {
// Better Kiwi web - "Ignora": la chat privata si mette da parte per 24 ore, in silenzio.
// E' piu' leggero del blocco: niente avviso all'altra persona, niente comandi al server. I messaggi arrivano
// lo stesso ma restano nel gruppo chiuso "Ignorati": nessun suono, nessun numero, nessuna copia delle foto.
/* global kiwi, BK, KBLC */
kiwi.plugin('better-kiwi-interesse', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const HOURS = 24;
  const low = (s) => String(s || '').toLowerCase();
  const server = (BK.server ? BK.server.id : 'simosnap') + '/';

  // ================================================================ appunti sulle chat (qui e chats.js)
  // server/nome -> valore. Senza "Ricordami" valgono solo per questa scheda del browser. Seguono i cambi di nick.
  BK.shelf = (name) => {
    let kept = null;
    try { kept = JSON.parse(sessionStorage.getItem('bk:' + name)); } catch (e) { /* niente memoria */ }
    const box = Vue.observable({ map: BK.read(name) || kept || {} });
    const save = () => {
      if (BK.keepsData()) { BK.write(name, box.map); return; }
      try { sessionStorage.setItem('bk:' + name, JSON.stringify(box.map)); } catch (e) { /* niente memoria */ }
    };
    const shelf = {
      get: (nick) => box.map[server + low(nick)],
      set(nick, value) { Vue.set(box.map, server + low(nick), value); save(); },
      del(nick) { if (shelf.get(nick) !== undefined) { Vue.delete(box.map, server + low(nick)); save(); } },
      // toglie le voci scadute; over(valore) dice quali
      sweep(over) {
        const old = Object.keys(box.map).filter((k) => over(box.map[k]));
        old.forEach((k) => Vue.delete(box.map, k));
        if (old.length) save();
      },
    };
    kiwi.on('irc.nick', (ev) => {
      const v = shelf.get(ev.nick);
      if (v === undefined || low(ev.nick) === low(ev.new_nick)) return;
      shelf.del(ev.nick);
      shelf.set(ev.new_nick, v);
    });
    return shelf;
  };

  // ================================================================ messe da parte
  const shelf = BK.shelf('interesse_v1'); // 0 = "Inizia a chattare", altrimenti quando finisce
  const clock = Vue.observable({ now: Date.now(), n: 0 });
  setInterval(() => { clock.now = Date.now(); shelf.sweep((v) => v && v <= clock.now); }, 15000);
  BK.passedNick = (nick) => shelf.get(nick) > clock.now;
  BK.passed = (b) => !!b && b.isQuery() && BK.passedNick(b.name);
  BK.passedUntil = (nick) => shelf.get(nick);
  BK.resume = (nick) => { shelf.set(nick, 0); };
  BK.pass = (n, nick) => {
    const before = shelf.get(nick);
    clock.now = Date.now();
    shelf.set(nick, clock.now + HOURS * 3600000);
    const b = state.getBufferByName(n.id, nick);
    if (b) b.flag('unread', 0);
    if (state.ui.is_narrow) state.$emit('userbox.hide');
    // si passa a un'altra conversazione, altrimenti a un canale
    if (b && state.getActiveBuffer() === b) {
      const rest = n.buffers.filter((x) => x !== b && ((x.isQuery() && !BK.passed(x) && !BK.isBlocked(x.name)) || x.isChannel()));
      const next = rest.find((x) => x.isQuery() && x.flag('unread')) || rest.find((x) => x.isChannel()) || rest[0];
      if (next) state.setActiveBuffer(n.id, next.name);
    }
    // dopo il ridisegno: l'avviso deve stare sopra la barra della chat che si e' aperta
    Vue.nextTick(() => BK.toast('Chat con ' + nick + ' ignorata per ' + HOURS + ' ore. L\'altra persona non viene avvisata.', false, {
      label: 'Annulla',
      run: () => {
        if (!b) { shelf.del(nick); return; } // messa da parte dalla scheda, senza una chat aperta
        if (before === undefined) shelf.del(nick); else shelf.set(nick, before); state.addBuffer(n.id, nick); state.setActiveBuffer(n.id, nick); },
    }));
  };
  // inviti a giocare e reazioni: chi li manda non riceve risposta, come se la pagina fosse chiusa
  kiwi.on('irc.raw.TAGMSG', (cmd, ev, n) => {
    if (n && low((ev.params || [])[0]) === low(n.nick) && BK.passedNick(ev.nick)) ev.handled = true;
  });

  // ================================================================ domanda nelle chat nuove
  // Solo se a scrivere per primo e' un'altra persona, e finche' non si risponde. Chi scrive ha gia' scelto.
  const mine = (b, m) => low(m.nick) === low(b.getNetwork().nick);
  kiwi.on('message.new', ({ buffer: b, message: m }) => {
    if (!b || !b.isQuery() || m.type === 'nick') return;
    clock.n += 1;
    if (mine(b, m) && m.type === 'privmsg' && !(m.tags && m.tags['bk/saved']) && BK.passed(b)) BK.resume(b.name);
  });
  const friend = (nick) => KBLC.sanitizeState(BK.read(KBLC.KEYS.STATE)).friends.some((f) => low(f.nick) === low(nick));
  function fresh(b) {
    if (shelf.get(b.name) === 0 || BK.gate.on || BK.isService(b.name) || low(b.name) === 'reports' || BK.isBlocked(b.name) || friend(b.name)) return false;
    const said = b.getMessages().filter((m) => ['privmsg', 'action'].includes(m.type));
    return said.length > 0 && !said.some((m) => mine(b, m));
  }
  BK.fresh = (b) => clock.n >= 0 && fresh(b); // chi la usa si aggiorna a ogni messaggio (keys.js)
  const pad = (x) => String(x).padStart(2, '0');
  BK.hourOf = (t) => {
    const d = new Date(t);
    const at = pad(d.getHours()) + ':' + pad(d.getMinutes());
    return (d.toDateString() === new Date().toDateString() ? 'fino alle ' : 'fino a domani alle ') + at;
  };
  const Ask = {
    props: ['buffer', 'passed'],
    template: `<div class="bk-want" role="group" :aria-label="'Chat con ' + buffer.name">
      <template v-if="passed"><span>Ignori questa chat {{ until }}</span><button type="button" class="yes" @click="go">Riprendi</button></template>
      <template v-else><button type="button" class="no" @click="no"><i class="fa fa-times" aria-hidden="true"></i> Ignora</button><button type="button" class="yes" @click="go"><i class="fa fa-check" aria-hidden="true"></i> Inizia a chattare</button></template></div>`,
    computed: { until() { return BK.hourOf(BK.passedUntil(this.buffer.name)); } },
    methods: { go() { BK.resume(this.buffer.name); }, no() { BK.pass(this.buffer.getNetwork(), this.buffer.name); } },
  };
  const input = kiwi.require('components/ControlInput');
  const draw = input.render;
  input.render = function (h) {
    const root = draw.call(this, h);
    const b = this.buffer;
    if (!root || !root.children || !b || !b.isQuery() || clock.n < 0) return root;
    const passed = BK.passed(b);
    if (passed || fresh(b)) root.children.unshift(h(Ask, { key: 'bk-want', props: { buffer: b, passed } }));
    return root;
  };
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/presence.js
try {
// Better Kiwi web - il pallino sull'avatar dice sempre com'e' adesso la persona, anche accanto ai messaggi vecchi.
// Kiwi lega ogni messaggio alla scheda che la persona aveva in quel momento: chi esce e rientra ne riceve una nuova,
// e i messaggi di prima restavano "non in linea". Qui si ricollegano alla scheda di adesso.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-presenza', (kiwi) => {
  'use strict';
  const { state } = kiwi;
  const low = (s) => String(s || '').toLowerCase();
  function relink() {
    const b = state.getActiveBuffer();
    const n = b && b.getNetwork();
    if (!n || document.hidden || !(b.isQuery() || b.isChannel())) return;
    const now = new Map();
    let changed = false;
    for (const m of b.getMessages()) {
      if (!m.nick || m.nick === '*') continue;
      if (!now.has(m.nick)) now.set(m.nick, state.getUser(n.id, m.nick));
      const u = now.get(m.nick);
      if (u && m.user !== u) { m.user = u; changed = true; }
    }
    if (changed) BK.redraw();
  }
  let timer = null;
  const soon = () => { clearTimeout(timer); timer = setTimeout(relink, 300); };
  ['irc.join', 'irc.nick', 'irc.userlist', 'irc.message', 'buffer.new'].forEach((e) => kiwi.on(e, soon));
  state.$watch(() => state.ui && state.getActiveBuffer(), soon);
  document.addEventListener('visibilitychange', soon);
  setInterval(relink, 5000);

  // Risposta di ISON (chats.js) su chi ha una chat privata aperta. Se si e' insieme in un canale lo dicono gia'
  // entrate e uscite; altrimenti Kiwi non saprebbe che la persona e' uscita o tornata.
  BK.present = (n, nick, here) => {
    if (n.buffers.some((b) => b.isChannel() && b.joined && b.hasNick(nick))) return;
    const u = state.getUser(n.id, nick);
    if (here && !u) state.addUser(n.id, { nick });
    else if (here && u.isOffline()) u.away = '';
    else if (!here && u && !u.isOffline()) u.away = 'offline';
    else return;
    BK.redraw();
    relink();
  };
  // con chi si sta parlando in privato: nella chat aperta, o in tutte
  BK.peers = (n, all) => (all ? n.buffers : [state.getActiveBuffer()])
    .filter((b) => b && b.isQuery() && b.getNetwork() === n && !BK.isService(b.name) && low(b.name) !== low(n.nick)).map((b) => b.name);
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/chats.js
try {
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

} catch (e) { setTimeout(() => { throw e; }); }
// bk/userbox.js
try {
// Better Kiwi web - scheda utente: nick registrato o no, dati sempre completi, blocco e amici.
// E avatar: chi non ha caricato una foto ha sempre la sua iniziale.
/* global kiwi, BK, KBLC */
kiwi.plugin('better-kiwi-scheda', (kiwi) => {
  'use strict';
  const state = kiwi.state;
  const Vue = kiwi.Vue;
  const conf = state.settings.betterKiwi || {};
  const CHECK = conf.checknick || 'https://www.simosnap.org/rest/service.php/checknick/';
  const SLIDE = 280; // durata dell'apertura della scheda, con un po' di margine (client.css)
  const FRESH = 60000; // un WHOIS vale un minuto: riaprire la scheda non ne manda un altro
  const low = (s) => String(s || '').toLowerCase();
  const isService = (nick) => /^(?:nick|chan|memo|bot|host|oper|stat|help|group)serv$/i.test(nick);
  BK.isService = isService;

  // ================================================================ registrato o no
  const store = Vue.observable({ seen: {} }); // nick -> { at, ev, taken }; dentro un oggetto, cosi' Vue si accorge dei nick nuovi
  const key = (n, nick) => n.id + '/' + low(nick);
  const taken = new Map(); // nick -> Promise: qualcuno l'ha registrato?
  function isTaken(nick) {
    if (!BK.home) return Promise.resolve('no'); // il registro dei nick si puo' chiedere solo a SimosNap
    if (!taken.has(low(nick))) {
      const p = fetch(CHECK + encodeURIComponent(nick), { credentials: 'omit', referrerPolicy: 'no-referrer' })
        .then((r) => (r.ok ? r.json() : {}))
        .then((d) => d.registered || '', () => '');
      taken.set(low(nick), p);
      setTimeout(() => taken.delete(low(nick)), 5 * 60000);
    }
    return taken.get(low(nick));
  }
  kiwi.on('irc.whois', async (ev, n) => {
    if (!ev || !ev.nick) return;
    const k = key(n, ev.nick);
    if (!ev.hostname && !ev.ident && store.seen[k] && store.seen[k].ev.error && Date.now() - store.seen[k].at < 5000) return; // fine del WHOIS di chi non c'e'
    Vue.set(store.seen, k, { at: Date.now(), ev, taken: '' });
    const u = state.getUser(n.id, ev.nick);
    if (ev.error || ev.account || (u && u.account)) return;
    const row = store.seen[k];
    row.taken = await isTaken(ev.nick) || '?';
  });
  // WHOIS chiesti da qui: se la persona e' uscita lo dice la scheda, senza la riga rossa di errore in chat
  const quiet = new Map();
  const hush = (nick) => quiet.set(low(nick), Date.now());
  kiwi.on('irc.raw.401', (cmd, ev, n) => {
    const nick = (ev && ev.params && ev.params[1]) || '';
    if (!(Date.now() - quiet.get(low(nick)) < 10000)) return;
    quiet.delete(low(nick));
    ev.handled = true;
    Vue.set(store.seen, key(n, nick), { at: Date.now(), ev: { nick, error: 'not_found' }, taken: '' });
  });
  // chi e' e se c'e' adesso; { error } se non e' in linea
  BK.askWho = (n, nick) => new Promise((resolve) => {
    const k = key(n, nick);
    const start = Date.now();
    hush(nick);
    n.ircClient.whois(nick);
    const t = setInterval(() => {
      const w = store.seen[k];
      if ((!w || w.at < start) && Date.now() - start < 8000) return;
      clearInterval(t);
      resolve((w && w.ev) || {});
    }, 200);
  });
  // si: accesso fatto; altro: il nick e' di qualcuno, ma chi lo usa ora non ha fatto l'accesso; no: libero; '': non ancora noto
  function standing(n, user) {
    if (!n || !user) return '';
    const w = store.seen[key(n, user.nick)];
    if (user.account || (w && w.ev.account)) return 'si';
    if (!w || w.ev.error || !w.taken) return '';
    if (w.ev.registered_nick) return 'si';
    return w.taken === 'yes' ? 'altro' : 'no';
  }
  BK.standing = standing;
  const accountOf = (n, user) => user.account || ((store.seen[key(n, user.nick)] || {}).ev || {}).account || '';

  // ================================================================ scheda
  const PROPS = ['pluginProps', 'network', 'buffer', 'user', 'sidebarState'];
  // Il plugin asl legge eta', genere e citta' solo dall'elenco del canale. Di chi scrive in privato senza
  // canali in comune arriva solo il WHOIS: si leggono dal nome reale, nello stesso formato.
  function fromName(name) {
    const m = state.pluginASL.gecosTypes[0].regex.exec(name || '');
    const given = (v) => (v && v !== '*' ? v : '');
    return m ? { a: given(m[1]), s: { M: '_male', F: '_female', O: '_other' }[m[2]] || '', l: given(m[4]) } : {};
  }
  BK.ageOf = (n, nick) => {
    const u = state.getUser(n.id, nick);
    const w = store.seen[key(n, nick)];
    return (u && ((u.asl && u.asl.a) || fromName(u.realname).a)) || (w && fromName(w.ev.real_name).a) || '';
  };
  const GENDER = { _male: 'Uomo', _female: 'Donna', _other: 'Altro' };
  const lists = Vue.observable({ n: 0 });
  BK.storage.onChanged.addListener((c) => { if (c[KBLC.KEYS.STATE]) lists.n += 1; });

  // Chi usa Better Kiwi lo scrive nel nome reale (client.js), che arriva con l'elenco del canale o col WHOIS.
  // 'si', 'no', oppure '' quando ancora non si sa: in quel caso non si nega niente.
  // Fino alla 0.16 il nome era Better KiwiIrc: chi ha ancora la pagina vecchia aperta va riconosciuto.
  const OURS = /(^|\] )Better Kiwi(?:Irc)?(?:(?::| -).*)?$/; // dopo i due punti c'e' il messaggio personale (motto.js)
  const masks = () => !!BK.server && ((state.settings.betterKiwi || {}).servers || []).some((x) => x.id === BK.server.id && x.masks);
  function ours(n, nick) {
    const user = n && state.getUser(n.id, nick);
    const w = n && store.seen[key(n, nick)];
    const names = [user && user.realname, w && w.ev.real_name].map((x) => String(x || '').trim()).filter(Boolean);
    if (names.some((x) => OURS.test(x))) return 'si';
    if (w && w.ev.error) return '';
    if (masks()) return ''; // il server sostituisce il nome reale: non si puo' sapere
    return names.length ? 'no' : '';
  }
  BK.ours = ours;
  // Frasi da persona a persona, a turno: lo stesso testo a tutti sembra scritto da un bot, e i filtri antispam lo fermano.
  const INVITES = [
    'Ehi, ti mando il link di una versione migliore di questa chat :D ',
    'Ehi, io uso questa versione della chat e mi trovo molto meglio :) Prova anche tu: ',
    'Ti va di passare a questa versione della chat? Possiamo anche giocare insieme :D ',
  ];
  let turn = Math.floor(Math.random() * INVITES.length);
  // Prepara l'invito senza mandarlo: lo decide chi scrive. Solo in privato, perche' molti canali vietano di segnalare altri siti.
  BK.invite = (n, nick) => {
    const b = state.addBuffer(n.id, nick);
    state.setActiveBuffer(n.id, b.name);
    if (state.ui.is_narrow) state.$emit('userbox.hide');
    const link = BK.isKnown() ? 'https://betterkiwi.it/' : 'betterkiwi.it/';
    setTimeout(() => {
      const ed = document.querySelector('.kiwi-ircinput-editor');
      if (!ed || state.getActiveBuffer() !== b) return;
      ed.focus();
      if (!ed.textContent.includes('betterkiwi.it/')) document.execCommand('insertText', false, INVITES[turn++ % INVITES.length] + link);
      BK.toast('Invito pronto nel campo di scrittura: premi Invio per mandarlo.');
    }, 350);
  };
  BK.notOurs = (n, nick) => BK.toast(nick + ' non sta usando Better Kiwi :( Con un invito potreste giocare insieme.', false, { label: 'Invita', run: () => BK.invite(n, nick) });

  // stato del nick: una casella con la spiegazione che si apre al tocco
  function regOf(n, user) {
    const who = accountOf(n, user);
    const w = store.seen[key(n, user.nick)];
    switch (standing(n, user)) {
      case 'si': return { kind: 'si', icon: 'fa-check-circle', title: 'Nick registrato', text: who && low(who) !== low(user.nick) ? 'Accesso fatto con l\'account ' + who + '.' : 'Accesso fatto con password.' };
      case 'altro': return { kind: 'altro', icon: 'fa-exclamation-triangle', title: 'Accesso non fatto', text: 'Il nick è registrato, ma chi lo usa ora non ha dato la password: potrebbe non essere la stessa persona.' };
      case 'no': return BK.home
        ? { kind: 'no', icon: 'fa-user-o', title: 'Nick non registrato', text: 'Chiunque può usare questo nome quando è libero. Tienine conto per amici e blocchi.' }
        : { kind: 'no', icon: 'fa-user-o', title: 'Nessun accesso', text: 'Non risulta che chi usa questo nick abbia fatto l\'accesso: potrebbe non essere sempre la stessa persona.' };
      default: return w && w.ev.error
        ? { kind: 'no', icon: 'fa-power-off', title: 'Non è in linea', text: 'Ora non si può controllare se il nick è registrato.' }
        : { kind: 'no', icon: 'fa-spinner fa-spin', title: 'Controllo il nick…', text: 'La risposta arriva dal server.' };
    }
  }
  const Reg = {
    props: ['network', 'user'],
    template: `<button type="button" class="bk-reg" :class="reg.kind" :title="reg.text" @click="$emit('flip')"><i class="fa" :class="reg.icon" aria-hidden="true"></i> {{ reg.title }}</button>`,
    computed: { reg() { return regOf(this.network, this.user); } },
  };
  const regMixin = {
    components: { Reg },
    data: () => ({ why: null }), // null: aperta da sola solo quando e' un avviso
    computed: {
      reg() { return regOf(this.network, this.user); },
      said() { return this.why === null ? this.reg.kind === 'altro' : this.why; },
    },
  };

  kiwi.addUi('userbox_info', {
    props: PROPS,
    mixins: [regMixin],
    template: `<div class="kiwi-userbox-basicinfo bk-user">
      <p v-if="service" class="bk-ours"><i class="fa fa-cog" aria-hidden="true"></i><span><b>Servizio della rete</b></span></p>
      <div v-else-if="is" class="bk-ours" :class="is" role="status"><img src="bk/icons/icon-48.png" alt="" width="30" height="30">
        <span v-if="is === 'si'"><b>Usa Better Kiwi</b><small>{{ mine ? 'La riga qui sotto la legge chiunque, anche da altri client, alla voce Nome reale.' : 'Potete usare tutte le funzioni, anche i giochi.' }}</small></span>
        <span v-else><b>Non sta usando Better Kiwi :(</b><small>Invita {{ user.nick }} a usarlo per sfruttare le funzionalità aggiuntive!</small></span>
        <button v-if="is === 'no'" type="button" @click="invite">Invita</button></div>
      <template v-if="mine"><reg :network="network" :user="user" @flip="why = !said"/><p v-if="said" class="bk-why-reg">{{ reg.kind === 'altro' ? 'Il nick è registrato e non hai dato la password: chi apre la tua scheda vede questo avviso.' : reg.text }}</p></template>
      <p v-if="motto || (mine && is)" class="bk-motto">{{ motto || slogan }}</p>
      <button v-if="mine" type="button" class="bk-motto-go" @click="write"><i class="fa fa-pencil" aria-hidden="true"></i> {{ motto ? 'Cambia il messaggio personale' : 'Scrivi un messaggio personale' }}</button>
      <button v-if="mine && reg.kind === 'si'" type="button" class="bk-motto-go" @click="leave"><i class="fa fa-sign-out" aria-hidden="true"></i> Esci dall'account</button>
      <bk-bio v-if="bio" :account="bio" :mine="mine"/>
      <dl v-if="!service" class="bk-facts"><template v-for="f in facts"><dt :key="f[0]">{{ f[0] }}</dt><dd :key="f[0] + 1" :class="{ none: !f[1] }">{{ f[1] || 'non indicato' }}</dd></template></dl></div>`,
    data: () => ({ slogan: BK.motto.DEFAULT }),
    computed: {
      service() { return isService(this.user.nick); },
      mine() { return this.user === this.network.currentUser(); },
      bio() { return BK.home && !this.service ? accountOf(this.network, this.user) : ''; },
      is() { return ours(this.network, this.user.nick); },
      motto() {
        const w = store.seen[key(this.network, this.user.nick)];
        return BK.motto.read(this.user.realname) || (w && !this.user.realname ? BK.motto.read(w.ev.real_name) : '');
      },
      facts() {
        const a = this.user.asl || fromName(this.user.realname);
        const sex = GENDER[a.s] || (a.s === 'Non indicato' ? '' : a.s);
        return [['Età', a.a], ['Genere', sex], ['Città', a.l]];
      },
    },
    watch: { 'user.nick': { immediate: true, handler: 'look' } },
    methods: {
      invite() { BK.invite(this.network, this.user.nick); },
      write() { BK.openMotto(); },
      leave() { BK.leaveAccount(); },
      // informazioni generali subito aperte, senza toccare nulla
      look() {
        // sul telefono la richiesta parte a scheda ferma: la risposta ridisegna tutto e la farebbe scattare mentre entra
        const start = state.ui.is_narrow ? (f) => setTimeout(f, SLIDE) : (f) => this.$nextTick(f);
        const nick = this.user.nick;
        start(() => {
          if (this._isDestroyed || this.user.nick !== nick) return;
          const box = this.pluginProps && this.pluginProps.userbox;
          if (!box || box.whoisRequested || this.network.state !== 'connected') return;
          const w = store.seen[key(this.network, this.user.nick)];
          if (w && Date.now() - w.at < FRESH && this.user.hasWhois) box.whoisRequested = true;
          else { hush(this.user.nick); box.updateWhoisData(); }
        });
      },
    },
  });

  const ago = (s) => (s < 60 ? 'pochi secondi' : s < 3600 ? Math.round(s / 60) + ' min' : s < 86400 ? Math.floor(s / 3600) + ' h ' + Math.round((s % 3600) / 60) + ' min' : Math.floor(s / 86400) + ' giorni');
  kiwi.addUi('userbox_whois', {
    props: PROPS,
    template: `<dl class="bk-facts"><template v-for="r in rows"><dt :key="r[0]">{{ r[0] }}</dt><dd v-if="r[2]" :key="r[0] + 1"><template v-for="(c, i) in r[2]">{{ i ? ', ' : '' }}<a :key="c" class="bk-link" role="button" tabindex="0" @click="join(c)" @keydown.enter="join(c)">{{ c }}</a></template></dd><dd v-else :key="r[0] + 1">{{ r[1] }}</dd></template></dl>`,
    computed: {
      rows() {
        const w = this.user.whois || {};
        const ev = (store.seen[key(this.network, this.user.nick)] || {}).ev || {};
        if (ev.error) return [['Stato', 'Non è in linea']];
        const out = [['Stato', this.user.away ? 'Assente: ' + this.user.away : 'In linea']];
        const rooms = String(w.channels || '').split(/\s+/).map((c) => c.replace(/^[^#&]+/, '')).filter(Boolean).sort();
        out.push(rooms.length ? ['Canali', '', rooms] : ['Canali', 'nessuno visibile']);
        if (ev.idle !== undefined && ev.idle !== '') out.push(['Ultimo messaggio', ago(Number(ev.idle)) + ' fa']);
        if (Number(ev.logon)) out.push(['In linea da', ago(Math.max(0, Date.now() / 1000 - Number(ev.logon)))]);
        out.push(['Collegamento', w.secure ? 'cifrato' : 'cifratura non segnalata']);
        if (w.server) out.push(['Server', w.server]);
        const roles = [w.bot && 'bot', w.helpop && 'assistenza', w.operator && 'staff della rete'].filter(Boolean);
        if (roles.length) out.push(['Ruolo', roles.join(', ')]);
        return out;
      },
    },
    methods: {
      join(name) {
        state.addBuffer(this.network.id, name);
        this.network.ircClient.join(name);
        state.setActiveBuffer(this.network.id, name);
      },
    },
  });

  kiwi.addUi('userbox_button', {
    props: PROPS,
    mixins: [regMixin],
    template: `<div v-if="show" class="bk-useracts"><a class="kiwi-userbox-action bk-act-friend" role="button" tabindex="0" @click="friend" @keydown.enter="friend"><i class="fa" :class="isFriend ? 'fa-heart' : 'fa-heart-o'" aria-hidden="true"></i> {{ isFriend ? 'Togli dagli amici' : 'Aggiungi agli amici' }}</a>
      <reg :network="network" :user="user" @flip="why = !said"/>
      <a class="kiwi-userbox-action bk-act-block" role="button" tabindex="0" @click="block" @keydown.enter="block"><i class="fa fa-ban" aria-hidden="true"></i> {{ blocked ? 'Sblocca' : 'Blocca' }}</a>
      <p v-if="said" class="bk-why-reg">{{ reg.text }}</p>
      <a class="kiwi-userbox-action bk-act-tris" :class="{ off: !plays }" role="button" tabindex="0" :aria-disabled="String(!plays)" :title="plays ? '' : 'Serve Better Kiwi da entrambe le parti'" @click="play" @keydown.enter="play"><i class="fa fa-gamepad" aria-hidden="true"></i> Sfida a un gioco</a>
      <a class="kiwi-userbox-action bk-act-report" role="button" tabindex="0" @click="report" @keydown.enter="report"><i class="fa fa-flag-o" aria-hidden="true"></i> Segnala</a></div>`,
    computed: {
      show() { return this.user !== this.network.currentUser() && !isService(this.user.nick); },
      plays() { return ours(this.network, this.user.nick) !== 'no'; },
      blocked() { return lists.n >= 0 && BK.isBlocked(this.user.nick); },
      isFriend() { return lists.n >= 0 && KBLC.sanitizeState(BK.read(KBLC.KEYS.STATE)).friends.some((f) => low(f.nick) === low(this.user.nick)); },
    },
    methods: {
      friend() { state.$emit('input.raw', '/amico ' + this.user.nick); },
      block(e) { BK.askBlock(this.user.nick, e.currentTarget); },
      report() { BK.reportUser(this.network, this.user.nick); },
      play() {
        if (!this.plays) { BK.notOurs(this.network, this.user.nick); return; }
        const b = state.addBuffer(this.network.id, this.user.nick);
        state.setActiveBuffer(this.network.id, b.name);
        if (state.ui.is_narrow) state.$emit('userbox.hide');
        BK.tris(this.network, this.user.nick);
      },
    },
  });

  // ---------------------------------------------------------------- targhetta in cima alla chat privata
  kiwi.addUi('header_query', {
    template: '<div v-if="kind" class="bk-tag" :class="kind" :title="text"><i class="fa" :class="icon" aria-hidden="true"></i> <span>{{ text }}</span></div>',
    computed: {
      here() {
        const b = state.getActiveBuffer();
        const n = b && b.isQuery() && !isService(b.name) ? b.getNetwork() : null;
        return n ? { n, nick: b.name, on: n.state === 'connected' } : null;
      },
      kind() { return this.here ? standing(this.here.n, state.getUser(this.here.n.id, this.here.nick)) : ''; },
      text() { return { si: 'Registrato', no: BK.home ? 'Non registrato' : 'Nessun accesso', altro: 'Accesso non fatto' }[this.kind] || ''; },
      icon() { return { si: 'fa-check-circle', no: 'fa-user-o', altro: 'fa-exclamation-triangle' }[this.kind] || ''; },
    },
    watch: {
      here: {
        immediate: true,
        handler(h) {
          clearTimeout(this.t);
          if (!h || !h.on) return;
          const u = state.getUser(h.n.id, h.nick);
          const w = store.seen[key(h.n, h.nick)];
          if ((u && u.account) || (w && Date.now() - w.at < 10 * 60000)) return;
          this.t = setTimeout(() => { if (!h.n.ircClient.connected) return; hush(h.nick); h.n.ircClient.whois(h.nick); }, 1500); // non a raffica, passando da una chat all'altra
        },
      },
    },
    beforeDestroy() { clearTimeout(this.t); },
  });

  // ================================================================ avatar
  // A chi non ha caricato una foto SimosNap assegna una sagoma, scelta dalla prima cifra dell'indirizzo, e la
  // pagina non puo' leggere le immagini di SimosNap per riconoscerla. Il disegno pero' si': la maschera
  // sovrappone la foto in negativo, a meta', alla sagoma attesa. Se sono uguali viene grigio ovunque,
  // la foto resta nascosta e si vede l'iniziale sotto.
  const flat = Array.from({ length: 25 }, (_, i) => (i === 12 ? 0 : 1)).join(' ');
  const NS = 'x="0" y="0" width="100%" height="100%"';
  document.body.insertAdjacentHTML('beforeend', `<svg aria-hidden="true" style="position:absolute;width:0;height:0">
    <filter id="bk-ava-neg" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1"><feColorMatrix values="-1 0 0 0 1  0 -1 0 0 1  0 0 -1 0 1  0 0 0 .5 0"/></filter>
    <filter id="bk-ava-diff" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1">
      <feComponentTransfer x="10%" y="10%" width="80%" height="80%">${['R', 'G', 'B'].map((c) => `<feFunc${c} type="discrete" tableValues="${flat}"/>`).join('')}</feComponentTransfer>
      <feColorMatrix ${NS} values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1 1 1 0 0"/><feGaussianBlur ${NS} stdDeviation="30"/><feColorMatrix ${NS} values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 400 0"/></filter></svg>`);
  const common = kiwi.require('components/UserAvatarCommon');
  // Safari e tutti i browser di iPhone e iPad (stesso motore) non calcolano bene i filtri dentro una maschera SVG: le foto
  // vere potevano restare nascoste. Li' niente confronto: si vede l'immagine cosi' com'e', sagoma compresa, come nel Kiwi ufficiale.
  const plain = /^Apple/.test(navigator.vendor || '');
  let ids = 0;
  kiwi.replaceModule('components/UserAvatar', {
    name: 'UserAvatar',
    props: { user: Object, message: Object, network: Object, size: { type: String, default: 'small' }, forceShowStatus: Boolean, allowToggle: Boolean },
    data() { ids += 1; return { id: 'bk-ava-' + ids, still: this.size !== 'large' }; },
    // la foto grande con la maschera e' la parte piu' pesante della scheda: arriva quando la scheda e' ferma
    mounted() { if (!this.still) this.wait = setTimeout(() => { this.still = true; }, SLIDE); },
    beforeDestroy() { clearTimeout(this.wait); },
    computed: {
      nick() { return (this.message && this.message.nick) || (this.user && this.user.nick) || 'User'; },
      initials() { return this.nick.substring(0, Math.min(2, Math.max(1, state.setting('avatars.initials_length') || 1))).toUpperCase(); },
      image() { const a = this.user && this.user.avatar; return a ? a[this.size] || a.large || a.small : ''; },
      blank() { const m = !plain && this.image.startsWith(BK.AVATARS) && /\/default\/([0-9a-f])[0-9a-f]{31}\.png/.exec(this.image); return m ? BK.AVATARS + 'default/' + m[1] + '0'.repeat(31) + '.png' : ''; },
      colour() { return this.user ? this.user.getColour() : undefined; },
      known() { return !!(this.user && this.user.account); },
      ours() { return !!(this.network && this.user) && ours(this.network, this.user.nick) === 'si'; },
      status() {
        if (!this.network || !this.user) return false;
        if (this.forceShowStatus) return true;
        if (this.network.state !== 'connected' || !state.setting('showAwayStatusIndicators')) return false;
        return !!(state.setting('buffers.who_loop') || this.network.ircClient.network.cap.isEnabled('away-notify'));
      },
      turn: () => (common.getAvatarTransform ? common.getAvatarTransform() : 'rotate(45 50 50)'),
    },
    template: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" class="kiwi-avatar">
      <mask v-if="blank && still" :id="id" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><g filter="url(#bk-ava-diff)"><image :href="blank" width="100" height="100"/><image :href="image" width="100" height="100" filter="url(#bk-ava-neg)"/></g></mask>
      <g clip-path="url(#kiwi-avatar-clip)" :mask="status ? 'url(#kiwi-avatar-mask)' : null">
        <rect width="100" height="100" class="kiwi-avatar-background" :style="{ fill: colour }"/>
        <text :font-size="initials.length === 1 ? '64px' : '44px'" x="50" y="50" dy="0.36em" text-anchor="middle" class="kiwi-avatar-initials">{{ initials }}</text>
        <image v-if="image && (still || !blank)" :href="image" :mask="blank ? 'url(#' + id + ')' : null" width="100" height="100" preserveAspectRatio="xMidYMid slice" class="kiwi-avatar-image" @error="failed"/>
      </g>
      <circle v-if="status" :transform="turn" r="12" cx="50" cy="0" class="kiwi-avatar-status" :class="{ 'kiwi-avatar-status--toggle': allowToggle, 'kiwi-avatar-status--away': user.isAway(), 'kiwi-avatar-status--offline': user.isOffline() }" @click.stop="toggle"/>
      <g v-if="known" class="bk-ava-known"><title>Nick registrato</title><circle cx="83" cy="83" r="15" fill="#1b7a3d" stroke="#fff" stroke-width="3.5"/><path d="M75.5 83l6 6 10-11" fill="none" stroke="#fff" stroke-width="5"/></g>
      <g v-if="ours" class="bk-ava-ours"><title>Usa Better Kiwi</title><circle cx="17" cy="83" r="15" fill="#2a2d20" stroke="#fff" stroke-width="3.5"/><image href="bk/icons/icon-48.png" x="5.5" y="71.5" width="23" height="23"/></g></svg>`,
    methods: {
      failed() { BK.photoFailed(this.user); },
      toggle() {
        if (!this.allowToggle || this.user.away === 'offline') return;
        this.network.ircClient.raw('AWAY', this.user.isAway() ? '' : 'Currently away');
      },
    },
  });
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/tris.js
try {
// Better Kiwi web - tris e Forza 4 nelle chat private, con tempo a scelta e punteggio. Solo tra due Better Kiwi:
// sfida e mosse sono messaggi invisibili (TAGMSG) che passano dal server della chat, come i messaggi normali.
// Chi usa un altro programma non riceve nulla: se non arriva risposta lo dico a chi ha sfidato.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-tris', (kiwi) => {
  'use strict';
  const state = kiwi.state;
  const Vue = kiwi.Vue;
  const PAGE = 'https://betterkiwi.it/';
  const TIMES = [10, 20, 30, 60, 0]; // secondi per mossa, 0 = senza limite
  const HELLO = 8; // secondi entro cui un Better Kiwi risponde da solo
  const WAIT = 120; // secondi per accettare la sfida
  const GRACE = 6; // ritardo della rete tollerato prima di dire che il tempo e' finito
  const low = (s) => String(s || '').toLowerCase();
  // I due giochi condividono sfida, tempo e punteggio: cambiano segnale, tavola e regole.
  // Il segnale separato serve anche a chi ha una versione vecchia: la sfida a Forza 4 non gli arriva come tris.
  const COLS = 7;
  const ROWS = 6;
  const GAMES = {
    tris: {
      tag: '+betterkiwiirc.github.io/tris', name: 'Tris', at: 'a Tris', size: 9,
      lines: [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]],
      free: (cells, i) => !cells[i],
      side: (me) => 'sei ' + me,
    },
    forza4: {
      tag: '+betterkiwiirc.github.io/forza4', name: 'Forza 4', at: 'a Forza 4', size: COLS * ROWS,
      lines: fours(),
      // il gettone cade: la casella sotto deve essere piena
      free: (cells, i) => !cells[i] && (i >= COLS * (ROWS - 1) || !!cells[i + COLS]),
      side: (me) => (me === 'X' ? 'hai i gialli' : 'hai i rossi'),
    },
  };
  function fours() {
    const out = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const line = [0, 1, 2, 3].map((k) => [r + dr * k, c + dc * k]);
      if (line.every(([y, x]) => y < ROWS && x >= 0 && x < COLS)) out.push(line.map(([y, x]) => y * COLS + x));
    }
    return out;
  }
  const rules = (g) => GAMES[g.kind];
  // una partita per chat: phase = scelta (del tempo) | attesa (sfida mandata) | invito (ricevuta) | gioco | fine | chiusa
  const games = Vue.observable({});
  const clock = Vue.observable({ now: Date.now() });

  const buffer = (g) => state.getBufferByName(g.net, g.nick);
  const online = (g) => { const n = state.getNetwork(g.net); return n && n.state === 'connected' ? n : null; };
  const tags = (g) => { const n = online(g); return !!n && n.ircClient.network.cap.isEnabled('message-tags'); };
  const signal = (n, nick, kind, parts) => n.ircClient.tagmsg(nick, { [GAMES[kind].tag]: parts.join('.') });
  function send(g, ...parts) { if (tags(g)) signal(online(g), g.nick, g.kind, [g.id, ...parts]); }
  const winner = (g) => rules(g).lines.find((line) => g.cells[line[0]] && line.every((i) => g.cells[i] === g.cells[line[0]])) || null;
  const empty = (kind) => Array(GAMES[kind].size).fill('');
  function tell(g, text) { if (state.getActiveBuffer() !== buffer(g)) BK.toast(text); }

  function make(net, nick, id, phase, secs, kind) {
    const old = games[low(nick)];
    const g = {
      net, nick, id, phase, secs, kind, last: -1, host: phase !== 'invito', here: false, sent: 0, small: false, round: 0,
      me: 'X', turn: false, cells: empty(kind), line: null, until: Date.now() + WAIT * 1000,
      won: '', why: '', rung: false, alone: false, again: false, asked: false, score: old && old.net === net && old.kind === kind ? old.score : { me: 0, other: 0, even: 0 },
    };
    Vue.set(games, low(nick), g);
    return games[low(nick)];
  }
  const limit = (g) => { g.until = g.secs ? Date.now() + g.secs * 1000 : Infinity; g.rung = false; };
  const ringAt = (g) => (g.secs > 10 ? 5000 : 3000); // campanella: quanti millisecondi prima della fine
  // chi inizia ha la X; la prima volta tocca a chi e' stato sfidato, poi a turno
  function begin(g, round) {
    const mine = (round % 2 === 1) !== g.host;
    Object.assign(g, { phase: 'gioco', round, me: mine ? 'X' : 'O', turn: mine, cells: empty(g.kind), last: -1, line: null, won: '', why: '', again: false, asked: false });
    limit(g);
    if (mine) BK.gameCue('turno');
  }
  function end(g, won, why) {
    if (g.phase !== 'gioco') return;
    Object.assign(g, { phase: 'fine', won, why, turn: false });
    g.score[won] += 1;
    BK.gameCue({ me: 'vinta', other: 'persa', even: 'pari' }[won]);
  }
  function stop(g, why, alone) { Object.assign(g, { phase: 'chiusa', why, alone: !!alone, turn: false }); }
  function put(g, i, mark) {
    Vue.set(g.cells, i, mark);
    g.last = i;
    g.turn = mark !== g.me;
    limit(g);
    g.line = winner(g);
    if (g.line) end(g, mark === g.me ? 'me' : 'other', '');
    else if (g.cells.every(Boolean)) end(g, 'even', '');
    else BK.gameCue(g.turn ? 'turno' : 'mossa');
  }
  const ready = (g) => { const ok = tags(g); if (!ok) BK.toast('Ora non si può giocare: riprova appena torna la connessione.'); return ok; };

  // ================================================================ azioni
  BK.tris = (n, nick) => { // apre la scelta del gioco e del tempo
    const g = games[low(nick)];
    if (g && g.net === n.id && g.phase !== 'chiusa') { g.small = false; return; }
    if (BK.isBlocked(nick)) { BK.toast('Hai bloccato ' + nick + ': sblocca per giocare.'); return; }
    if (n.state === 'connected' && !n.ircClient.network.cap.isEnabled('message-tags')) { BK.toast('Su questo server i giochi non funzionano.'); return; }
    if (BK.ours(n, nick) === 'no') { BK.notOurs(n, nick); return; }
    const last = BK.read('tris_v1');
    const kind = BK.read('gioco_v1');
    make(n.id, nick, '', 'scelta', TIMES.includes(last) ? last : 30, GAMES[kind] ? kind : 'tris');
  };
  function challenge(g) {
    if (!ready(g)) return;
    BK.write('tris_v1', g.secs);
    BK.write('gioco_v1', g.kind);
    const id = Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
    Object.assign(g, { id, phase: 'attesa', sent: Date.now(), until: Date.now() + WAIT * 1000 });
    send(g, 'i', g.secs);
  }
  function accept(g) {
    if (g.phase !== 'invito' || !ready(g)) return;
    send(g, 'a');
    begin(g, 1);
  }
  function move(g, i) {
    if (g.phase !== 'gioco' || !g.turn || !rules(g).free(g.cells, i) || !ready(g)) return;
    send(g, 'm', g.round, i);
    put(g, i, g.me);
  }
  function rematch(g) {
    if (g.phase !== 'fine' || !ready(g)) return;
    g.again = true;
    send(g, 'r', g.round + 1);
    if (g.asked) begin(g, g.round + 1);
  }
  function close(g) {
    if (!['chiusa', 'scelta'].includes(g.phase)) send(g, g.phase === 'invito' ? 'n' : 'q');
    Vue.delete(games, low(g.nick));
  }
  // per chi usa un altro programma: un messaggio normale, e solo se chi sfida lo vuole
  function propose(g) {
    const b = buffer(g);
    if (!online(g)) { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    Vue.delete(games, low(g.nick));
    if (b) BK.deliver(b, PAGE, 'Giochiamo ' + rules(g).at + '? Entra in chat da qui: ');
  }

  // ================================================================ segnali in arrivo
  function invited(n, nick, id, secs, kind) {
    const old = games[low(nick)];
    const g = old && old.net === n.id ? old : null;
    if (g && g.phase === 'gioco') { signal(n, nick, kind, [id, 'n']); return; }
    const both = g && g.phase === 'attesa'; // sfide incrociate: vale quella col codice minore
    if (both && g.id < id) return;
    if (!state.getBufferByName(n.id, nick)) state.addBuffer(n.id, nick);
    signal(n, nick, kind, [id, 'h']);
    const x = make(n.id, nick, id, 'invito', TIMES.includes(secs) ? secs : 30, kind);
    if (both) { accept(x); return; }
    tell(x, nick + ' ti sfida ' + rules(x).at + ': apri la chat per rispondere.');
    if (!BK.muted(buffer(x))) BK.playSound();
  }
  kiwi.on('irc.tagmsg', (ev, n) => {
    const kind = ev && ev.tags && Object.keys(GAMES).find((k) => ev.tags[GAMES[k].tag]);
    if (!kind || !ev.nick || low(ev.target) !== low(n.nick) || BK.isBlocked(ev.nick)) return;
    const [id, cmd, a, c] = String(ev.tags[GAMES[kind].tag]).split('.');
    if (cmd === 'i') {
      if (/^[a-z0-9]{6}$/.test(id)) invited(n, ev.nick, id, Number(a), kind);
      return;
    }
    const g = games[low(ev.nick)];
    if (!g || g.net !== n.id || g.id !== id || g.kind !== kind) return;
    const round = Number(a);
    if (cmd === 'h' && g.phase === 'attesa') g.here = true;
    else if (cmd === 'a' && g.phase === 'attesa') begin(g, 1);
    else if (cmd === 'n' && g.phase === 'attesa') stop(g, g.nick + ' ora non può giocare.');
    else if (cmd === 'q' && g.phase !== 'chiusa') stop(g, g.nick + ' ha chiuso la partita.');
    else if (cmd === 'r' && g.phase === 'fine' && round === g.round + 1) {
      g.asked = true;
      if (g.again) begin(g, round);
      else tell(g, g.nick + ' vuole la rivincita ' + rules(g).at + '.');
    } else if (g.phase === 'gioco' && round === g.round) {
      const i = Number(c);
      if (cmd === 'm' && !g.turn && /^\d{1,2}$/.test(c) && i < rules(g).size && rules(g).free(g.cells, i)) {
        put(g, i, g.me === 'X' ? 'O' : 'X');
        tell(g, rules(g).name + ' con ' + g.nick + (g.phase === 'gioco' ? ': tocca a te.' : ': partita finita.'));
      } else if (cmd === 't' && !g.turn) end(g, 'me', 'tempo scaduto');
      else if (cmd === 'w' && g.turn) end(g, 'other', 'tempo scaduto');
    }
  });

  // chi e' di turno e fa scadere il tempo perde la partita
  setInterval(() => {
    const now = Date.now();
    let live = false;
    for (const g of Object.values(games)) {
      if (!['gioco', 'attesa', 'invito'].includes(g.phase)) continue;
      live = true;
      if (g.phase === 'attesa' && !g.here && now > g.sent + HELLO * 1000) stop(g, g.nick + ' non sembra usare Better Kiwi' + (g.kind === 'tris' ? ': a Tris si gioca solo tra chi lo usa.' : ', oppure ha la pagina aperta da prima di Forza 4: basta ricaricarla.'), true);
      else if (g.phase === 'attesa' && now > g.until) stop(g, g.nick + ' non ha risposto alla sfida.');
      else if (g.phase === 'invito' && now > g.until) stop(g, 'La sfida è scaduta.');
      else if (g.phase === 'gioco' && g.turn && now > g.until) {
        send(g, 't', g.round);
        end(g, 'other', 'tempo scaduto');
      } else if (g.phase === 'gioco' && !g.turn && now > g.until + GRACE * 1000) {
        send(g, 'w', g.round);
        end(g, 'me', 'tempo scaduto');
      } else if (g.phase === 'gioco' && g.turn && g.secs && !g.rung && g.until - now <= ringAt(g)) {
        g.rung = true;
        BK.gameCue('tempo');
      }
    }
    if (live) clock.now = now;
  }, 250);
  kiwi.on('irc.nick', (ev, n) => { // la partita segue chi cambia nome
    const g = games[low(ev.nick)];
    if (!g || g.net !== n.id || low(ev.nick) === low(ev.new_nick)) return;
    Vue.delete(games, low(ev.nick));
    g.nick = ev.new_nick;
    Vue.set(games, low(g.nick), g);
  });
  kiwi.on('irc.quit', (ev, n) => {
    const g = games[low(ev.nick)];
    if (g && g.net === n.id && !['chiusa', 'scelta'].includes(g.phase)) stop(g, g.nick + ' ha lasciato la chat.');
  });
  kiwi.on('buffer.close', (ev) => { const g = ev && ev.buffer && games[low(ev.buffer.name)]; if (g && g.net === ev.buffer.networkid) close(g); });

  // ================================================================ tavola
  const Board = Vue.extend({
    data: () => ({ games, clock, at: { left: 0, top: 0 }, room: 217, max: 300, away: false, typing: false, peek: false, sound: BK.sound }),
    computed: {
      g() { const b = state.getActiveBuffer(); const x = b && b.isQuery() && this.games[low(b.name)]; return x && x.net === b.networkid ? x : null; },
      shut() { return !!this.g && (this.g.small || (this.typing && !this.peek)); }, // solo la barra
      // la tavola si adatta allo spazio: forza 4 e' 7x6, il tris quadrato
      grid() { return Math.min(this.max - 26, this.g.kind === 'forza4' ? Math.round(this.room * 7 / 6) : this.room); },
      left() { return Math.max(0, Math.min(this.g.secs, Math.ceil((this.g.until - this.clock.now) / 1000))); },
      wide() { return this.g.phase === 'gioco' ? Math.max(0, Math.min(100, (this.g.until - this.clock.now) / (this.g.secs * 10))) : 0; },
      name() { return rules(this.g).name; },
      cols() { return Array.from({ length: COLS }, (_, c) => Array.from({ length: ROWS }, (__, r) => r * COLS + c)); },
      pace() { return this.g.secs ? this.g.secs + ' secondi per mossa' : 'Senza limite di tempo'; },
      say() {
        const g = this.g;
        if (g.phase === 'scelta') return 'Quanto tempo per ogni mossa?';
        if (g.phase === 'invito') return g.nick + ' ti sfida ' + rules(g).at + '.';
        if (g.phase === 'attesa') return 'Aspetto la risposta di ' + g.nick + '.';
        if (g.phase === 'chiusa') return g.why;
        if (g.phase === 'gioco') return g.turn ? 'Tocca a te: ' + rules(g).side(g.me) : 'Tocca a ' + g.nick;
        return { me: 'Hai vinto!', other: 'Ha vinto ' + g.nick + '.', even: 'Pareggio.' }[g.won] + (g.why ? ' (' + g.why + ')' : '');
      },
    },
    template: `<div v-if="g" v-show="!away" id="bk-tris" :class="{ shut, mine: g.phase === 'gioco' && g.turn }" :style="{ left: at.left + 'px', top: at.top + 'px', width: Math.min(max, Math.max(340, grid + 26)) + 'px', '--bk-tavola': grid + 'px' }" role="region" :aria-label="'Partita: ' + name">
      <header><b :role="shut || g.phase === 'gioco' ? 'status' : null">{{ shut || g.phase === 'gioco' ? say : name + ' con ' + g.nick }}</b><span v-if="g.phase === 'gioco' && g.secs" class="bk-secs">{{ left }} s</span>
        <button type="button" class="bk-tris-snd" :aria-label="sound.game ? 'Togli i suoni del gioco' : 'Attiva i suoni del gioco'" @click="hush"><i class="fa" :class="sound.game ? 'fa-volume-up' : 'fa-volume-off'" aria-hidden="true"></i></button>
        <button type="button" :aria-label="shut ? 'Apri la partita' : 'Riduci'" @click="flip"><i class="fa" :class="shut ? 'fa-chevron-down' : 'fa-chevron-up'" aria-hidden="true"></i></button>
        <button type="button" aria-label="Chiudi la partita" @click="close(g)">×</button></header>
      <template v-if="!shut">
        <div v-if="g.phase === 'scelta'" class="bk-times bk-kinds" role="group" aria-label="Gioco"><button v-for="(k, id) in kinds" :key="id" type="button" :aria-pressed="String(g.kind === id)" @click="turnTo(id)">{{ k.name }}</button></div>
        <p v-if="g.phase !== 'gioco'" role="status"><b>{{ say }}</b></p>
        <template v-if="g.phase === 'scelta'">
          <div class="bk-times"><button v-for="t in times" :key="t" type="button" :aria-pressed="String(g.secs === t)" @click="g.secs = t">{{ t ? t + ' s' : 'Senza limite' }}</button></div>
          <button type="button" class="bk-enter" @click="challenge(g)">Sfida {{ g.nick }}</button></template>
        <template v-if="g.phase === 'gioco' || g.phase === 'fine'">
          <div v-if="g.secs" class="bk-clock"><i :style="{ width: wide + '%' }"></i></div>
          <div v-if="g.kind === 'forza4'" class="bk-four"><button v-for="(col, c) in cols" :key="c" type="button" :disabled="!g.turn || !!g.cells[c]" :aria-label="'Colonna ' + (c + 1) + ': ' + told(col)" @click="drop(c)"><i v-for="i in col" :key="i" :class="{ x: g.cells[i] === 'X', o: g.cells[i] === 'O', won: g.line && g.line.includes(i), last: g.last === i }"></i></button></div>
          <div v-else class="bk-cells"><button v-for="(c, i) in g.cells" :key="i" type="button" :class="{ o: c === 'O', won: g.line && g.line.includes(i) }" :disabled="!g.turn || !!c" :aria-label="'Casella ' + (i + 1) + (c ? ': ' + c : ', libera')" @click="move(g, i)">{{ c }}</button></div>
          <div class="bk-score"><span>Tu <b>{{ g.score.me }}</b></span><span>Pari <b>{{ g.score.even }}</b></span><span>{{ g.nick }} <b>{{ g.score.other }}</b></span></div>
        </template>
        <p v-if="g.phase === 'attesa' || g.phase === 'invito'">{{ pace }}.</p>
        <template v-if="g.phase === 'invito'"><button type="button" class="bk-enter" @click="accept(g)">Gioca</button><button type="button" class="bk-plain" @click="close(g)">Non ora</button></template>
        <button v-if="g.phase === 'fine'" type="button" class="bk-enter" :disabled="g.again" @click="rematch(g)">{{ g.again ? 'Aspetto ' + g.nick + '…' : g.asked ? 'Accetta la rivincita' : 'Rivincita' }}</button>
        <button v-if="g.alone" type="button" class="bk-plain" @click="propose(g)">Manda il link per entrare da qui</button>
      </template></div>`,
    created() { this.times = TIMES; this.kinds = GAMES; },
    methods: {
      flip() { // aperto a mano mentre si scrive: resta aperto finche' non si riprende a scrivere
        if (!this.shut) { this.g.small = true; return; }
        this.g.small = false;
        this.peek = true;
        this.leave();
      },
      hush() { BK.setSound({ game: !BK.sound.game }); },
      turnTo(kind) { const { g } = this; if (g.kind !== kind) make(g.net, g.nick, '', 'scelta', g.secs, kind); },
      drop(c) { const i = this.cols[c].filter((x) => !this.g.cells[x]).pop(); if (i !== undefined) move(this.g, i); },
      told(col) { const full = col.filter((i) => this.g.cells[i]); return full.length ? 'dal basso ' + full.reverse().map((i) => (this.g.cells[i] === 'X' ? 'giallo' : 'rosso')).join(', ') : 'vuota'; },
      challenge, propose, move, accept, rematch, close,
    },
  });
  const view = new Board().$mount(document.body.appendChild(document.createElement('div')));
  BK.trisView = view;

  // In alto al centro della conversazione. La lista dei messaggi si accorcia di altrettanto (--bk-gioco, client.css):
  // il gioco non copre niente e gli ultimi messaggi restano in vista. Mentre si scrive resta solo la barra.
  const touch = window.matchMedia('(pointer: coarse)');
  const listOf = () => document.querySelector('.kiwi-messagelist');
  let bottom = true; // la chat e' in fondo: ci resta anche quando lo spazio cambia
  let taken = 0;
  document.addEventListener('scroll', (e) => {
    const l = e.target;
    if (l.classList && l.classList.contains('kiwi-messagelist')) bottom = l.scrollHeight - l.scrollTop - l.clientHeight < 60;
  }, true);
  BK.keepBottom = () => { const l = listOf(); if (l && bottom && l.scrollHeight - l.scrollTop - l.clientHeight > 1) l.scrollTop = l.scrollHeight; };
  function place() {
    const list = view.g && listOf();
    const wrap = document.querySelector('.kiwi-wrap');
    const drawer = window.innerWidth <= 769 && !!wrap && (wrap.classList.contains('kiwi-wrap--statebrowser-drawopen') || !!wrap.querySelector('.kiwi-container--sidebar-open'));
    view.away = !list || drawer; // sul telefono l'elenco delle chat e la scheda utente coprono la conversazione
    if (list) {
      const r = list.getBoundingClientRect();
      const call = (BK.vroom && BK.vroom.space) || { top: 0, left: 0 }; // videochiamata aperta in cima: il gioco sta sotto
      view.at = { left: Math.round(r.left + call.left + (r.width - call.left) / 2), top: Math.round(r.top + call.top + 8) };
      view.room = Math.max(120, Math.min(300, Math.round((r.height - call.top) * 0.5) - 100)); // meta' alla tavola, meta' ai messaggi
      view.max = Math.round(Math.min(340, r.width - call.left - 16));
    }
    const h = list && view.$el.offsetHeight ? view.$el.offsetHeight + 16 : 0;
    if (h !== taken) {
      taken = h;
      document.documentElement.style.setProperty('--bk-gioco', h + 'px');
    }
    if (list) BK.keepBottom();
  }
  const soon = () => Vue.nextTick(place);
  if (window.ResizeObserver) {
    const eye = new ResizeObserver(() => place());
    view.$watch('g', (g) => soon() && Vue.nextTick(() => { eye.disconnect(); if (g && view.$el.nodeType === 1) eye.observe(view.$el); }));
  }
  view.$watch(() => view.g && [view.g.phase, view.g.kind, view.g.nick, view.shut], soon);
  window.addEventListener('resize', soon);

  // si scrive: al computer se c'e' del testo, sul telefono anche solo con la tastiera aperta
  const editor = () => { const e = document.activeElement; return e && e.closest && e.closest('.kiwi-ircinput-editor') ? e : null; };
  let tall = 0;
  let wide = 0;
  let since = 0; // la tastiera ci mette un attimo a salire
  document.addEventListener('focusin', () => { if (editor()) { since = Date.now(); look(); } });
  function look() {
    if (!view.g) { view.typing = false; view.peek = false; return; }
    const e = editor();
    const v = window.visualViewport;
    const h = v ? v.height * v.scale : window.innerHeight;
    if (window.innerWidth !== wide) { wide = window.innerWidth; tall = 0; }
    tall = Math.max(tall, h);
    const text = !!e && !!(e.textContent.trim() || e.querySelector('img'));
    const now = !!e && (text || (touch.matches && (h < tall - 120 || Date.now() - since < 1500)));
    if (!now) view.peek = false;
    view.typing = now;
  }
  document.addEventListener('input', () => { if (editor()) { view.peek = false; look(); } });
  state.$on('input.raw', () => { // mandato: il gioco si riapre, e sul telefono si chiude la tastiera per fargli posto
    setTimeout(() => {
      const e = view.g && editor();
      if (e && touch.matches && !view.g.small) e.blur();
      look();
    }, 60);
  });
  view.leave = () => { const e = editor(); if (e && touch.matches) e.blur(); };
  let was = '';
  setInterval(() => {
    look();
    const b = state.getActiveBuffer();
    const id = b ? b.id : '';
    if (id !== was) { was = id; bottom = true; }
    if (view.g || taken) place();
  }, 300);

  kiwi.addUi('header_query', {
    template: `<div v-if="on" class="bk-head"><a class="bk-tris-go" :class="{ off }" :title="off ? 'Giochi: serve Better Kiwi da entrambe le parti' : 'Gioca: Tris o Forza 4'" :aria-label="off ? 'Giochi: serve Better Kiwi da entrambe le parti' : 'Gioca: Tris o Forza 4'" role="button" tabindex="0" @click="go" @keydown.enter.prevent="go" @keydown.space.prevent="go"><i class="fa fa-gamepad" aria-hidden="true"></i></a></div>`,
    computed: { on() { const b = state.getActiveBuffer(); return !!b && b.isQuery() && !BK.isService(b.name); }, off() { const b = state.getActiveBuffer(); return !!b && BK.ours(b.getNetwork(), b.name) === 'no'; } },
    methods: { go() { const b = state.getActiveBuffer(); BK.tris(b.getNetwork(), b.name); } },
  });
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/reply.js
try {
// Better Kiwi web - rispondere a un singolo messaggio, nei canali e in privato: trascinandolo di lato col dito o
// col mouse, o con la freccetta che compare passando col mouse. Doppio tocco o doppio clic: cuoricino (react.js).
// Stesso formato del Kiwi di SimosNap: il messaggio porta l'etichetta "+reply" col codice di quello citato e comincia
// con "Nick: ". Cosi' la citazione si vede da entrambe le parti, chi e' citato in un canale riceve l'avviso, e con un
// programma che non conosce le risposte si legge comunque a chi si parla.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-risposte', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const low = (s) => String(s || '').toLowerCase();
  const idOf = (m) => (m && m.tags && (m.tags.msgid || m.tags['draft/msgid'])) || '';
  const replyOf = (m) => (m && m.tags && (m.tags['+reply'] || m.tags['+draft/reply'])) || '';
  // i codici dei propri messaggi arrivano dopo: Vue non segue le etichette, quindi si conta qui
  const bus = Vue.observable({ ids: 0, chosen: {} }); // chosen: chat -> messaggio a cui si sta rispondendo
  const keyOf = (b) => b.networkid + '/' + low(b.name);
  const tagsOn = (n) => !!n && n.state === 'connected' && n.ircClient.network.cap.isEnabled('message-tags');

  const strip = (s) => String(s || '').replace(/\x03(\d{1,2}(,\d{1,2})?)?|\x04[0-9a-f]{6}|[\x02\x0f\x11\x16\x1d\x1e\x1f]/gi, '');
  // cosa mostrare del messaggio citato: mai il link di una foto o di un audio
  function gist(m, cited) {
    if (m.tags && m.tags['bk/gone']) return { icon: '', text: 'Messaggio eliminato' };
    let t = strip(m.message);
    if (cited && t.startsWith(cited.nick + ': ')) t = t.slice(cited.nick.length + 2);
    if (/^(?:nota )?audio\b.*(?:https?:|\/#)/i.test(t)) return { icon: 'fa-microphone', text: 'Nota audio' };
    if (/^foto\b.*(?:https?:|\/#|ibb)/i.test(t)) return { icon: 'fa-camera', text: 'Foto' };
    const up = /^Uploaded file: \S+\.(\w+)$/i.exec(t);
    if (up) return /^(?:jpe?g|png|gif|webp|avif)$/i.test(up[1]) ? { icon: 'fa-camera', text: 'Foto' } : /^(?:webm|ogg|mp3|m4a|wav|opus)$/i.test(up[1]) ? { icon: 'fa-microphone', text: 'Nota audio' } : { icon: 'fa-file-o', text: 'File' };
    if (/^file .*(?:https?:|\/#|\w\.\w+\/)/i.test(t)) return { icon: 'fa-file-o', text: t.replace(/:?\s*(?:https?:\/\/)?[\w.-]+\/\S*$/, '') };
    if (/\/v\/#[jytlw]\//.test(t)) return { icon: '', text: t.replace(/:?\s*(?:https?:\/\/)?[\w.-]+\/\S*$/, '') };
    return { icon: '', text: t.slice(0, 200) };
  }
  const find = (b, id) => (id ? b.getMessages().find((m) => idOf(m) === id) || null : null);

  // ================================================================ codici dei propri messaggi
  // Il server da' a ogni messaggio un codice, ma chi scrive lo sa solo se si fa rimandare la copia (echo-message).
  // Kiwi 1.7.1 mostra gia' da se' quello che si scrive: la copia serve solo per il codice e non va mostrata.
  BK.askEcho = (client) => { client.requestCap('echo-message'); client.requestCap('draft/message-redaction'); };
  const echoOn = (n) => n.ircClient.network.cap.isEnabled('echo-message');
  function echoed(cmd, ev, n) {
    if (!n || !ev || low(ev.nick) !== low(n.nick) || !echoOn(n)) return;
    const [to, body] = ev.params || [];
    const tags = ev.tags || {};
    const text = String(body || '').replace(/^\x01ACTION (.*?)\x01?$/, '$1');
    const b = state.getBufferByName(n.id, to);
    const mine = b && b.getMessages().filter((m) => low(m.nick) === low(n.nick) && !idOf(m) && !(m.tags && m.tags['bk/saved']));
    const m = mine && (mine.find((x) => x.message === text) || mine.find((x) => text && (String(x.message).startsWith(text) || (x.type === 'action' && String(x.message).endsWith(' ' + text)))));
    if (low(to) === low(n.nick) && !m) return; // messaggio a se stessi: la prima copia e' l'eco, la seconda e' quella vera
    ev.handled = true;
    const id = tags.msgid || tags['draft/msgid'];
    if (!m || !id) return;
    m.tags = Object.assign({}, m.tags, { msgid: id });
    bus.ids += 1;
    state.$emit('bk.msgid', b, m);
  }
  // TAGMSG: anche le mosse del tris tornano indietro, e non vanno prese per mosse dell'altra persona
  ['PRIVMSG', 'NOTICE', 'TAGMSG'].forEach((c) => kiwi.on('irc.raw.' + c, echoed));

  // ================================================================ freccetta e citazione su ogni messaggio
  function choose(b, m) {
    if (!tagsOn(b.getNetwork())) { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    Vue.set(bus.chosen, keyOf(b), Object.assign({ id: idOf(m), nick: m.nick }, gist(m, find(b, replyOf(m)))));
    state.$emit('bk.reply', b);
  }
  const drop = (b) => Vue.delete(bus.chosen, keyOf(b));
  kiwi.on('irc.nick', (ev, n) => { // la risposta in preparazione segue la chat
    const old = n.id + '/' + low(ev.nick);
    if (!bus.chosen[old] || low(ev.nick) === low(ev.new_nick)) return;
    Vue.set(bus.chosen, n.id + '/' + low(ev.new_nick), Object.assign({}, bus.chosen[old]));
    Vue.delete(bus.chosen, old);
  });
  function jump(ml, m) {
    ml.maybeScrollToId(m.id);
    flash(ml.$el, m);
  }
  function flash(box, m) {
    const row = box.querySelector('[data-message-id="' + CSS.escape(m.id) + '"]');
    if (!row) return;
    row.classList.remove('bk-found');
    void row.offsetWidth; // fa ripartire l'animazione
    row.classList.add('bk-found');
    setTimeout(() => row.classList.remove('bk-found'), 1800);
  }
  // nick, link, foto e pulsanti col doppio clic fanno quello che facevano gia'
  const plain = (el) => !el.closest('a, button, input, img, video, audio, [data-nick]:not(.kiwi-messagelist-message)');
  let finger = false; // l'ultimo tocco era col dito
  // doppio tocco o doppio clic: cuoricino, come su WhatsApp. Il secondo doppio tocco lo toglie.
  function love(b, m, at) {
    if (!BK.msg.heart || !BK.msg.heart(b, m)) return;
    const x = document.createElement('div');
    x.className = 'bk-heart';
    x.textContent = '\u2764\ufe0f';
    x.style.left = at.clientX + 'px';
    x.style.top = at.clientY + 'px';
    document.body.append(x);
    setTimeout(() => x.remove(), 700);
  }
  const hasClass = (v, c) => !!v.data && String(v.data.staticClass || '').split(' ').includes(c);
  const quiet = (f) => (e) => { e.stopPropagation(); e.preventDefault(); f(e); };
  // quello che serve a react.js e find.js; menu e draw li mette react.js
  BK.msg = { flash, idOf, find, quiet, choose, gist, strip, tagsOn, menu: null, draw: null };
  function quote(h, ml, m, id) {
    const c = find(ml.buffer, id);
    if (!c) {
      const me = strip(m.message).startsWith(ml.buffer.getNetwork().nick + ': ');
      return h('div', { staticClass: 'bk-quote' }, [h('span', {}, [me ? 'In risposta a un tuo messaggio che qui non c\'è più' : 'In risposta a un messaggio che qui non c\'è'])]);
    }
    const g = gist(c, find(ml.buffer, replyOf(c)));
    return h('div', {
      staticClass: 'bk-quote go',
      attrs: { role: 'button', tabindex: 0, title: 'Vai al messaggio' },
      on: { click: quiet(() => jump(ml, c)), keydown: (e) => { if (e.key === 'Enter') quiet(() => jump(ml, c))(e); } },
    }, [h('b', {}, [c.nick]), h('span', {}, [g.icon && h('i', { staticClass: 'fa ' + g.icon, attrs: { 'aria-hidden': 'true' } }, []), g.icon && ' ', g.text])]);
  }
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "Nick: " davanti al testo e' gia' detto dalla citazione
  const shorten = (html, nick) => html.replace(new RegExp('^((?:<[^>]+>)*)' + esc(nick) + '((?:</[^>]+>)*): '), '$1$2');
  function place(node, cite, nick) {
    const kids = node.children || [];
    const at = kids.findIndex((v) => hasClass(v, 'kiwi-messagelist-body'));
    if (at < 0) return kids.some((v) => place(v, cite, nick));
    const dom = kids[at].data.domProps;
    if (nick && dom && dom.innerHTML) dom.innerHTML = shorten(dom.innerHTML, nick);
    kids.splice(at, 0, cite);
    return true;
  }
  function after(node, extra) {
    const kids = node.children || [];
    const at = kids.findIndex((v) => hasClass(v, 'kiwi-messagelist-body'));
    if (at < 0) return kids.some((v) => after(v, extra));
    kids.splice(at + 1, 0, extra);
    return true;
  }
  // nelle bolle bastano ore e minuti; l'ora completa compare passandoci sopra e resta nell'esportazione
  function noSeconds(node) {
    if (hasClass(node, 'kiwi-messagelist-time')) (node.children || []).forEach((t) => { if (t.text) t.text = t.text.replace(/(\d\d:\d\d):\d\d/, '$1'); });
    else (node.children || []).forEach(noSeconds);
  }
  for (const name of ['Modern', 'Compact']) {
    const part = kiwi.require('components/MessageListMessage' + name);
    const draw = part.render;
    part.render = function (create, ctx) {
      // i messaggi ripresi dopo un rientro non sanno piu' di chi sono: serve per l'avatar
      const msg = ctx.props.message;
      if (!msg.user && msg.nick && ctx.props.ml.buffer.isQuery()) msg.user = state.getUser(ctx.props.ml.buffer.networkid, msg.nick) || msg.user;
      const root = draw.call(this, create, ctx);
      // nei componenti gia' compilati Vue non sistema i figli: testi e vuoti si preparano qui
      const h = (tag, data, kids) => create(tag, data, kids.filter(Boolean).map((k) => (typeof k === 'string' ? ctx._v(k) : k)));
      const { ml, message: m } = ctx.props;
      const b = ml.buffer;
      if (bus.ids < 0 || !root || !root.children || !(b.isChannel() || b.isQuery())) return root;
      // chat private: i temi a bolle (src/themes) si agganciano qui
      if (b.isQuery() && m.nick && m.nick !== '*' && ['privmsg', 'action', 'notice'].includes(m.type)) {
        root.data.staticClass += ' bk-dm' + (low(m.nick) === low(b.getNetwork().nick) ? ' bk-out' : '');
        if (/^Bolle/.test(kiwi.themes.currentTheme().name)) noSeconds(root);
        const left = root.children[0];
        if (hasClass(left, 'kiwi-messagelist-modern-left') && !(left.children || []).some((v) => v.tag)) left.children = [h('div', { staticClass: 'kiwi-avatar bk-initial', attrs: { 'aria-hidden': 'true' } }, [m.nick[0].toUpperCase()])];
      }
      const gone = !!(m.tags && m.tags['bk/gone']);
      const cited = !gone && ['privmsg', 'action'].includes(m.type) && replyOf(m);
      if (cited) {
        const c = find(b, cited);
        place(root, quote(h, ml, m, cited), c ? c.nick : '');
      }
      const far = !cited && !gone && m.tags && m.tags['bk/quote']; // risposta arrivata da Telegram: c'e' solo il testo (cards.js)
      if (far) place(root, h('div', { staticClass: 'bk-quote' }, [h('b', {}, [far.nick]), h('span', {}, [far.text])]), '');
      if (m.type === 'privmsg' && m.nick && idOf(m) && !gone) {
        root.data.staticClass += ' bk-can';
        const twice = root.data.on.dblclick;
        root.data.on.dblclick = (e) => {
          twice(e);
          if (finger || !plain(e.target)) return; // col dito ci pensa il doppio tocco, qui sotto
          getSelection().removeAllRanges(); // il doppio clic seleziona la parola
          love(b, m, e);
        };
        root.children.push(h('button', {
          staticClass: 'bk-reply',
          attrs: { type: 'button', title: 'Rispondi', 'aria-label': 'Rispondi a ' + m.nick },
          on: { click: quiet(() => choose(b, m)), dblclick: (e) => e.stopPropagation() },
        }, [h('i', { staticClass: 'fa fa-reply', attrs: { 'aria-hidden': 'true' } }, [])]));
      }
      if (BK.msg.draw) BK.msg.draw({ h, root, ml, m, after });
      return root;
    };
  }

  // ================================================================ messaggio trascinato di lato, col dito o col mouse
  // Col mouse, se si parte da una parola il testo si seleziona come in ogni pagina; si risponde partendo dallo spazio libero
  // del messaggio (o con la freccetta). Seleziona anche un trascinamento in verticale, o con Alt premuto.
  // In su e in giu' scorre la lista (touch-action in client.css); vicino ai bordi c'e' il gesto "indietro" del telefono.
  const EDGE = 24;
  const ENOUGH = 56;
  let drag = null;
  let held = 0; // tocco lungo: apre il menu del messaggio (react.js)
  const byRow = (row) => { const b = state.getActiveBuffer(); return [b, b && b.getMessages().find((x) => String(x.id) === row.dataset.messageId)]; };
  let swallow = false;
  document.addEventListener('click', (e) => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('contextmenu', (e) => { if (BK.touch() && e.target.closest('.bk-can') && !e.target.closest('a, img')) e.preventDefault(); });
  const mark = document.createElement('div');
  mark.id = 'bk-swipe';
  mark.hidden = true;
  mark.innerHTML = '<i class="fa fa-reply" aria-hidden="true"></i>';
  document.body.appendChild(mark);
  // il puntatore e' proprio sopra una lettera?
  function onWord(x, y) {
    let node;
    let at;
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      if (p) { node = p.offsetNode; at = p.offset; }
    } else if (document.caretRangeFromPoint) {
      const p = document.caretRangeFromPoint(x, y);
      if (p) { node = p.startContainer; at = p.startOffset; }
    }
    if (!node || node.nodeType !== 3) return false;
    const r = document.createRange(); // il segno piu' vicino puo' essere prima o dopo la lettera, e il punto anche lontano dal testo
    r.setStart(node, Math.max(0, at - 1));
    r.setEnd(node, Math.min(node.length, at + 1));
    return [...r.getClientRects()].some((b) => x >= b.left - 3 && x <= b.right + 3 && y >= b.top - 2 && y <= b.bottom + 2);
  }
  function release() {
    const { row } = drag;
    drag = null;
    mark.hidden = true;
    row.classList.remove('bk-pulled');
    row.style.transform = '';
    document.documentElement.classList.remove('bk-dragging');
  }
  document.addEventListener('pointerdown', (e) => {
    clearTimeout(held);
    swallow = false;
    finger = e.pointerType !== 'mouse';
    if (drag) release(); // secondo dito: niente risposta
    else if (!finger) {
      const row = e.button === 0 && !e.altKey && e.target.closest('.bk-can');
      if (row && !e.target.closest('a, button, input, img, audio, video, #bk-once') && !onWord(e.clientX, e.clientY)) drag = { row, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, on: false, mouse: true };
    } else if (e.isPrimary && e.clientX > EDGE && e.clientX < innerWidth - EDGE) {
      const row = e.target.closest('.bk-can');
      if (row && !e.target.closest('input, audio, video')) drag = { row, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, on: false };
      if (drag && BK.msg.menu && !e.target.closest('a, button, img')) {
        held = setTimeout(() => {
          if (!drag || drag.on) return;
          release();
          swallow = true; // il dito che si alza non deve premere niente
          const [b, m] = byRow(row);
          if (m) BK.msg.menu(b, m, row);
        }, 450);
      }
    }
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (Math.hypot(dx, e.clientY - drag.y) > 8) clearTimeout(held);
    if (!drag.on) {
      const dy = Math.abs(e.clientY - drag.y);
      if (drag.mouse && dy >= 10 && dy > Math.abs(dx)) { drag = null; return; }
      if (Math.abs(dx) < 10) return;
      if (dy > Math.abs(dx)) { drag = null; return; }
      drag.on = true;
      if (drag.mouse) { getSelection().removeAllRanges(); document.documentElement.classList.add('bk-dragging'); }
      drag.row.classList.add('bk-pulled');
      mark.hidden = false;
    }
    drag.dx = dx;
    const go = Math.sign(dx) * Math.min(Math.abs(dx), ENOUGH + 16);
    drag.row.style.transform = `translateX(${go}px)`;
    const box = drag.row.parentElement.getBoundingClientRect();
    const r = drag.row.getBoundingClientRect();
    mark.style.top = r.top + Math.min(r.height, 80) / 2 - 18 + 'px';
    mark.style.left = (dx > 0 ? box.left + 10 : box.right - 46) + 'px';
    mark.style.opacity = Math.min(1, Math.abs(dx) / ENOUGH);
    mark.classList.toggle('ok', Math.abs(dx) >= ENOUGH);
  });
  // Kiwi lascia evidenziati i messaggi anche quando la selezione non c'e' piu'
  document.addEventListener('selectionchange', () => {
    if (!getSelection().isCollapsed) return;
    const box = document.querySelector('.kiwi-messagelist-item--selected');
    const ml = box && box.closest('.kiwi-messagelist').__vue__;
    if (ml && ml.removeSelections) ml.removeSelections();
  });
  let last = null;
  function tap(e, row) {
    const near = last && last.id === row.dataset.messageId && Date.now() - last.t < 320 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30;
    last = near || swallow || !plain(e.target) ? null : { id: row.dataset.messageId, t: Date.now(), x: e.clientX, y: e.clientY };
    if (!near || swallow || !plain(e.target)) return;
    const [b, m] = byRow(row);
    if (m) love(b, m, e);
  }
  document.addEventListener('pointerup', (e) => {
    clearTimeout(held);
    if (!drag || e.pointerId !== drag.id) return;
    const { row, dx, on, mouse } = drag;
    release();
    if (!on && !mouse) tap(e, row);
    if (on && mouse) swallow = true;
    if (!on || Math.abs(dx) < ENOUGH) return;
    const [b, m] = byRow(row);
    if (m) choose(b, m);
  });
  document.addEventListener('pointercancel', () => { clearTimeout(held); if (drag) release(); });

  // il gesto non si vede: si dice una volta sola, al primo messaggio di un'altra persona
  const HINT = 'kbl_hint_gesti';
  kiwi.on('message.new', ({ buffer: b, message: m }) => {
    if (!m || m.type !== 'privmsg' || !idOf(m) || (m.tags && m.tags['bk/saved']) || b !== state.getActiveBuffer() || low(m.nick) === low(b.getNetwork().nick) || localStorage.getItem(HINT)) return;
    setTimeout(() => {
      const t = document.getElementById('bk-toast');
      if ((t && !t.hidden) || document.hidden || localStorage.getItem(HINT)) return;
      localStorage.setItem(HINT, '1');
      BK.toast(BK.touch() ? 'Trascina un messaggio di lato per rispondere. Doppio tocco: ❤️' : 'Per rispondere trascina un messaggio di lato, partendo dallo spazio vuoto. Doppio clic: ❤️');
    }, 1500);
  });

  // ================================================================ campo di scrittura
  const Bar = {
    props: { buffer: Object, cite: Object },
    template: `<div class="bk-cite-bar"><i class="fa fa-reply" aria-hidden="true"></i>
      <div><b>Rispondi a {{ cite.nick }}</b><span><i v-if="cite.icon" class="fa" :class="cite.icon" aria-hidden="true"></i> {{ cite.text }}</span></div>
      <button type="button" aria-label="Annulla la risposta" @click.stop="drop(buffer)">×</button></div>`,
    methods: { drop },
  };
  const input = kiwi.require('components/ControlInput');
  const submit = input.methods.submitForm;
  // Kiwi manda il testo con due chiamate, una per mostrarlo e una per il server: per il primo messaggio scritto
  // si aggiungono li' la citazione e il nome. I comandi come /me o /join restano come sono.
  input.methods.submitForm = function (...args) {
    const b = this.buffer;
    const cite = b && bus.chosen[keyOf(b)];
    const n = b && b.getNetwork();
    if (!cite || !tagsOn(n)) return submit.apply(this, args);
    const client = n.ircClient;
    const { say } = client;
    const { addMessage } = state;
    const start = cite.nick + ': ';
    const full = (t) => (t.startsWith(start) ? t : start + t);
    let shown = false;
    let sent = false;
    state.addMessage = function (to, msg, ...rest) {
      if (!shown && to === b && (msg.type || 'privmsg') === 'privmsg' && msg.nick === n.nick) {
        shown = true;
        return addMessage.call(this, to, Object.assign({}, msg, { message: full(msg.message), tags: Object.assign({}, msg.tags, { '+reply': cite.id }) }), ...rest);
      }
      return addMessage.call(this, to, msg, ...rest);
    };
    client.say = function (to, text, tags, ...rest) {
      if (!sent && to === b.name) {
        sent = true;
        return say.call(this, to, full(text), Object.assign({}, tags, { '+reply': cite.id }), ...rest);
      }
      return say.call(this, to, text, tags, ...rest);
    };
    try {
      return submit.apply(this, args);
    } finally {
      state.addMessage = addMessage;
      client.say = say;
      if (sent) drop(b);
    }
  };
  input.created = [].concat(input.created || [], function () {
    this.listen(state, 'bk.reply', (b) => { if (b === this.buffer && this.$refs.input) this.$refs.input.focus(); });
    this.listen(document, 'keydown', (e) => { if (e.key === 'Escape' && this.buffer && bus.chosen[keyOf(this.buffer)]) drop(this.buffer); });
  });
  const drawInput = input.render;
  input.render = function (h) {
    const root = drawInput.call(this, h);
    const cite = this.buffer && bus.chosen[keyOf(this.buffer)];
    if (cite && root && root.children) root.children.unshift(h(Bar, { key: 'bk-cite', props: { buffer: this.buffer, cite } }));
    return root;
  };
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/simosnap.js
try {
// Better Kiwi web - caricamento ufficiale di SimosNap (media.simosnap.com) per chi e' registrato.
// Il server dei file accetta solo le pagine nel suo elenco (CorsOrigins). Il client lo chiede ogni tanto:
// appena SimosNap aggiunge il nostro indirizzo, foto e note audio passano da qui senza aggiornamenti.
// Protocollo: tus 1.0.0 + EXTJWT, come il plugin fileuploader di KiwiIRC. Mai provato sul server vero.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-simosnap', (kiwi) => {
  'use strict';
  const conf = kiwi.state.settings.betterKiwi || {};
  const SERVER = (conf.files || 'https://media.simosnap.com').replace(/\/$/, '');
  const LIMITS = { image: 8e6, audio: 12e6 };
  let allowed = false;
  let checked = 0;

  async function check() {
    if (!BK.home || Date.now() - checked < 15 * 60000) return;
    checked = Date.now();
    try {
      await fetch(SERVER + '/better-kiwiirc/permesso', { credentials: 'omit', cache: 'no-store' });
      allowed = true; // la risposta e' leggibile: il nostro indirizzo e' nell'elenco
    } catch (e) {
      allowed = false;
    }
  }
  const network = () => kiwi.state.networks[0];
  const jwt = () => { const n = network(); return !!n && n.ircClient.network.options.EXTJWT === '1'; };
  const on = () => allowed && BK.isKnown() && !!network() && network().state === 'connected';

  function token() {
    return new Promise((resolve, reject) => {
      const n = network();
      let full = '';
      const timer = setTimeout(() => { kiwi.off('irc.raw.EXTJWT', got); reject(new Error('SimosNap non conferma il nick')); }, 10000);
      function got(cmd, ev, net) {
        if (net !== n) return;
        ev.handled = true;
        full += ev.params[ev.params.length - 1];
        if (ev.params.length === 4) return; // continua nel messaggio dopo
        clearTimeout(timer);
        kiwi.off('irc.raw.EXTJWT', got);
        resolve(full);
      }
      kiwi.on('irc.raw.EXTJWT', got);
      n.ircClient.raw('EXTJWT', '*');
    });
  }
  BK.simosnapToken = token;
  const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

  async function upload(blob, name) {
    const type = (blob.type || 'application/octet-stream').split(';')[0];
    const max = LIMITS[type.split('/')[0]];
    if (max && blob.size > max) throw new Error('il file supera il limite di SimosNap');
    const meta = { name, filename: name, type, filetype: type };
    if (jwt()) meta.extjwt = await token();
    const head = { 'Tus-Resumable': '1.0.0' };
    const r = await fetch(SERVER + '/', {
      method: 'POST',
      credentials: 'omit',
      headers: Object.assign({ 'Upload-Length': String(blob.size), 'Upload-Metadata': Object.keys(meta).map((k) => k + ' ' + b64(meta[k])).join(',') }, head),
    });
    if (r.status === 401) throw new Error('SimosNap chiede un nick registrato');
    const place = r.headers.get('Location');
    if (r.status !== 201 || !place) throw new Error('SimosNap ha risposto ' + r.status);
    const at = new URL(place, SERVER + '/').href;
    const w = await fetch(at, { method: 'PATCH', credentials: 'omit', headers: Object.assign({ 'Upload-Offset': '0', 'Content-Type': 'application/offset+octet-stream' }, head), body: blob });
    if (w.status !== 204) throw new Error('caricamento interrotto (' + w.status + ')');
    const id = at.replace(/\/$/, '').split('/').pop();
    return { url: `${SERVER}/files/${id}/${encodeURIComponent(name)}`, info: { size: blob.size, type, expires: Math.floor(Date.now() / 1000) + 7 * 86400 } };
  }
  function say(buffer, res) {
    if (buffer.getNetwork().state !== 'connected') throw new Error('non sei in linea, riprova appena torna la connessione');
    buffer.say('Uploaded file: ' + res.url, { tags: { '+kiwiirc.com/fileuploader': JSON.stringify(res.info) } });
  }
  BK.simos = { on, upload, say, check };
  kiwi.on('irc.raw.900', check);
  setInterval(() => { if (BK.isKnown()) check(); }, 60000);
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/tutela.js
try {
// Better Kiwi web - responsabilita' e tutela: durata scelta da chi invia, avviso chiaro,
// segnalazione di contenuti illegali senza conservare il file.
/* global kiwi, BK, KBLC, BKOnce */
kiwi.plugin('better-kiwi-tutela', (kiwi) => {
  'use strict';
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = (cls, text, run) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = run; return b; };

  function dialog(title, onClose) {
    const back = document.activeElement;
    const modal = el('div', 'bk-modal bk-over');
    const card = el('div', 'bk-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', title);
    const head = el('header');
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const close = (quiet) => {
      modal.remove();
      document.removeEventListener('keydown', esc, true);
      if (back && back.focus) back.focus();
      if (quiet !== true && onClose) onClose();
    };
    const x = button('bk-x', '\u00d7', () => close());
    x.setAttribute('aria-label', 'Chiudi');
    head.append(el('h1', '', title), x);
    card.append(head);
    modal.append(card);
    document.addEventListener('keydown', esc, true);
    document.body.append(modal);
    return { card, close };
  }

  BK.dialog = dialog;

  // ================================================================ durata
  const LIFE = 'life_v1';
  const hours = () => { const h = KBLC.sanitizeSettings(BK.read(KBLC.KEYS.SETTINGS)).uploadHours; return h ? (h === 1 ? '1 ora' : h + ' ore') : 'Sempre'; };
  const OPTIONS = {
    photo: () => [
      ['u', 'Una visualizzazione', 'Si apre una volta sola, poi viene cancellata dal sito.'],
      ['s', '10 secondi', 'Si apre una volta sola e sparisce dopo 10 secondi.'],
      ['m', '1 minuto', 'Si apre una volta sola e sparisce dopo 1 minuto.'],
      ['h', hours(), hours() === 'Sempre' ? 'Resta visibile finché non la cancelli.' : `Si può rivedere per ${hours()}.`],
    ],
    audio: () => [
      ['u', 'Un ascolto', 'Si ascolta una volta sola, poi viene cancellato dal sito.'],
      ['h', '2 ore', 'Si può riascoltare per 2 ore.'],
    ],
    file: () => [
      ['2', '2 ore', 'Si può scaricare per 2 ore.'],
      ['48', '2 giorni', 'Si può scaricare per 2 giorni.'],
    ],
  };
  const FIRST = { photo: 'u', audio: 'u', file: '48' };
  function life(what, buffer) {
    if (what !== 'file' && buffer && !buffer.isQuery()) return 'h'; // in un canale la vedrebbe solo chi arriva per primo
    const v = (BK.read(LIFE) || {})[what];
    return OPTIONS[what]().some((o) => o[0] === v) ? v : FIRST[what];
  }
  function lifePicker(what, buffer) {
    const box = el('fieldset', 'bk-life');
    box.append(el('legend', '', 'Quanto dura'));
    if (what !== 'file' && buffer && !buffer.isQuery()) {
      box.append(el('p', 'bk-hint', `Nei canali vale "${OPTIONS[what]().pop()[1]}". Le altre durate sono per le chat private.`));
      return box;
    }
    const hint = el('p', 'bk-hint');
    const now = life(what);
    const row = el('div');
    for (const [id, name, info] of OPTIONS[what]()) {
      const label = el('label');
      const r = el('input');
      r.type = 'radio';
      r.name = 'bk-life-' + what;
      r.value = id;
      r.checked = id === now;
      if (r.checked) hint.textContent = info;
      r.onchange = () => {
        BK.write(LIFE, Object.assign({}, BK.read(LIFE), { [what]: id }));
        hint.textContent = info;
      };
      label.append(r, el('span', '', name));
      row.append(label);
    }
    box.append(row, hint);
    return box;
  }
  BK.life = life;
  BK.lifePicker = lifePicker;
  // dove finisce il file: detto prima di mandarlo
  BK.lifeWhere = (what) => el('p', 'bk-hint', `Dove va: su ${BKOnce.HOST}, un sito gratuito esterno. È cifrato e si apre da una nostra pagina, che non conserva copie. ${what === 'file' ? '' : 'Per le durate brevi, se il sito è fermo te ne propongo uno di riserva. '}${what === 'file' ? 'Chi ha il link può scaricarlo' : `Con "${OPTIONS[what]().pop()[1]}" può vederlo chiunque abbia il link`}; se il sito è fermo passa da un altro, non cifrato.`);
  BK.lifeWarn = () => el('p', 'bk-warn', BKOnce.WARN);

  // ================================================================ avviso prima del primo invio
  const AGREED = 'avviso_v1';
  let asking = null;
  BK.agree = () => {
    if (BK.read(AGREED)) return Promise.resolve(true);
    if (asking) return asking;
    asking = new Promise((resolve) => {
      const done = (v) => { asking = null; resolve(v); };
      const d = dialog('Prima di mandare', () => done(false));
      const list = el('ul', 'bk-list');
      list.append(
        el('li', '', 'Chi riceve può tenere foto, audio e file, anche quelli a una visualizzazione. Può anche fotografare lo schermo o cercare la foto sul web.'),
        el('li', '', 'Chi riceve può segnalarli alla polizia con nick, data, ora e testo della chat.'),
        el('li', '', 'Rispondi di ciò che invii, anche in anonimato.'),
      );
      const yes = button('bk-go', 'Ho capito, manda', () => { BK.write(AGREED, Date.now()); d.close(true); done(true); });
      d.card.append(el('p', '', 'Una visualizzazione non vuol dire senza traccia.'), list, yes, button('bk-plain', 'Non mandare', () => d.close()));
      yes.focus();
    });
    return asking;
  };

  // Il sito dei file cifrati e' fermo: si puo' usare la riserva, che pero' vede il file. Si chiede una volta per
  // sessione; dopo il primo si' resta solo un avviso breve. Chi aspetta viene richiesto al prossimo invio.
  const PLAIN = 'bk:non-cifrato';
  let offering = null;
  BK.agreePlain = (kind) => {
    const audio = kind === 'audio';
    let said = false;
    try { said = !!sessionStorage.getItem(PLAIN); } catch (e) { /* niente memoria: si chiede ogni volta */ }
    if (said) {
      BK.toast(`${BKOnce.HOST} è ancora fermo: uso ${BKOnce.PLAIN}, non cifrato.`);
      return Promise.resolve(true);
    }
    if (offering) return offering;
    offering = new Promise((resolve) => {
      const done = (v) => { offering = null; resolve(v); };
      const d = dialog('Il sito cifrato non risponde', () => done(false));
      const list = el('ul', 'bk-list');
      list.append(
        el('li', '', `${audio ? 'L\'audio' : 'La foto'} non sarebbe cifrat${audio ? 'o' : 'a'}: chi gestisce ${BKOnce.PLAIN} potrebbe veder${audio ? 'lo' : 'la'}.`),
        el('li', '', 'La durata resta quella scelta: dopo l\'apertura chiediamo al sito di cancellare il file. Non possiamo verificare se ne tiene copie.'),
        el('li', '', 'Se il contenuto è intimo o riconoscibile, meglio aspettare.'),
      );
      const yes = button('bk-go', 'Manda non cifrat' + (audio ? 'o' : 'a'), () => { try { sessionStorage.setItem(PLAIN, '1'); } catch (e) { /* niente memoria */ } d.close(true); done(true); });
      const no = button('bk-second', 'Aspetta, non mandare', () => d.close());
      d.card.append(el('p', '', `${BKOnce.HOST} ora è fermo. Posso usare un sito gratuito di riserva, con questi limiti:`), list, yes, no,
        el('p', 'bk-hint', 'Se scegli di mandare, per questa sessione non te lo chiedo più.'));
      no.style.cssText = 'width:100%;min-height:44px;margin:8px 0 10px';
      no.focus();
    });
    return offering;
  };

  // ================================================================ foto vera o presa dal web?
  // Solo ricerca della stessa immagine. Niente riconoscimento dei volti: darebbe nome e profili di una persona
  // che in questa chat ha scelto l'anonimato. Le foto mandate da Better Kiwi sono cifrate e un motore non puo' leggerle
  // dal loro indirizzo: chi le riceve le ha gia' in chiaro, quindi e' il suo browser a consegnarne una copia, solo al tocco.
  const BYURL = 'https://lens.google.com/uploadbyurl?url=';
  const LENS = 'https://lens.google.com/v3/upload';
  // copia ridotta e senza dati nascosti (luogo, telefono): per il confronto basta e avanza
  async function light(blob, type) {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; // il jpeg non ha trasparenze
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    return new Promise((ok, no) => { c.toBlob((b) => (b ? ok(b) : no(new Error('foto'))), type || 'image/jpeg', 0.88); });
  }
  function hand(blob) { // un modulo in una scheda nuova: una fetch verso Google sarebbe rifiutata dal browser
    const f = el('form');
    f.method = 'post';
    f.enctype = 'multipart/form-data';
    f.action = LENS;
    f.target = '_blank';
    f.rel = 'noopener noreferrer';
    f.hidden = true;
    const i = el('input');
    i.type = 'file';
    i.name = 'encoded_image';
    const t = new DataTransfer();
    t.items.add(new File([blob], 'foto.jpg', { type: 'image/jpeg' }));
    i.files = t.files;
    f.append(i);
    document.body.append(f);
    f.submit();
    setTimeout(() => f.remove(), 1000);
  }
  // Fatta con l'intelligenza artificiale? La chiave di Sightengine in una pagina pubblica la leggerebbe chiunque, e il
  // piano gratuito basterebbe a poche persone: la foto finisce negli appunti e la si incolla sul loro sito.
  const AI = 'https://sightengine.com/riconoscere-immagini-ia';
  function askAi(card, get) {
    if (!(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem)) return;
    const go = button('bk-enter', 'Controlla se è fatta con l\'IA');
    const say = el('p', 'bk-hint');
    say.setAttribute('role', 'status');
    go.onclick = async () => {
      go.disabled = true;
      go.textContent = 'Copio la foto…';
      say.textContent = '';
      let lost = false; // la foto non si legge: diverso da "il browser non lascia copiare"
      // gli appunti dei browser accettano solo png; dando loro la promessa il tocco vale anche se la foto deve ancora arrivare
      const png = Promise.resolve().then(get).then((b) => light(b, 'image/png')).catch((e) => { lost = true; throw e; });
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      } catch (e) {
        go.disabled = false;
        go.textContent = 'Controlla se è fatta con l\'IA';
        say.textContent = lost ? 'La foto non si lascia copiare: riprova tra poco.' : 'Il browser non lascia copiare la foto.';
        return;
      }
      const a = link(AI, 'Apri Sightengine e incolla');
      a.className = 'bk-enter';
      go.replaceWith(a);
      a.focus();
      say.textContent = 'Foto copiata. Sulla pagina che si apre tocca "Incolla dagli appunti". Se il browser chiede il permesso, consenti.';
    };
    card.append(go, say);
  }
  // Le foto di SimosNap si possono mostrare ma non leggere da un altro sito: per copiarle, e solo al tocco, passano da
  // cors.dev come le pagine ImgBB. Il loro indirizzo e' gia' pubblico.
  const VIA = 'https://proxy.cors.dev/?url=';
  // Chi blocca le gif vuole sapere se una foto di SimosNap e' animata: senza quel blocco non la si manda a nessuno.
  BK.readable = (url) => (KBLC.mediaUrl(url) && KBLC.sanitizeSettings(BK.read(KBLC.KEYS.SETTINGS)).blockExts.includes('gif') ? VIA + encodeURIComponent(url) : url);
  // cors.dev risponde con 6 MiB al massimo e accetta le richieste a intervalli (cors.dev/docs, letto il 25/12/2026):
  // i file piu' grandi si leggono a parti, una dopo l'altra.
  const PART = 5e6;
  const TOP = 100e6;
  async function borrow(url, onProgress) {
    const parts = [];
    let have = 0;
    let all = 0;
    let type = '';
    do {
      const r = await fetch(VIA + encodeURIComponent(url), { headers: { Range: `bytes=${have}-${have + PART - 1}` }, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30000) });
      if (r.status === 404 || r.status === 410) throw new Error('non è più disponibile');
      if (!r.ok) throw new Error('il sito non la lascia copiare');
      const part = await r.blob();
      const m = r.status === 206 && /^bytes (\d+)-\d+\/(\d+)$/.exec(r.headers.get('content-range') || '');
      type = type || part.type;
      if (!m) { if (have) throw new Error('il sito non la lascia copiare'); return part; } // tutto in una volta
      all = Number(m[2]);
      if (Number(m[1]) !== have || !part.size || all > TOP) throw new Error('il sito non la lascia copiare');
      parts.push(part);
      have += part.size;
      if (onProgress) onProgress(Math.min(1, have / all));
    } while (have < all);
    return new Blob(parts, { type });
  }
  BK.borrow = borrow;
  // url: indirizzo pubblico della foto (niente per quelle cifrate); blob: il suo contenuto, se il browser puo' leggerlo
  BK.verify = (url, blob) => {
    const d = dialog('Controlla questa foto');
    d.card.append(el('p', '', 'Se la stessa foto è già su altri siti, forse non è di chi te l\'ha mandata.'));
    if (!url) {
      const go = button('bk-enter', 'Preparo la foto…');
      go.disabled = true;
      // pronta prima del tocco: Safari apre la scheda nuova solo se il modulo parte subito
      light(blob).then((b) => { go.disabled = false; go.textContent = 'Cerca con Google Lens'; go.onclick = () => hand(b); }, () => { go.textContent = 'Il browser non riesce a leggere questa foto'; });
      d.card.append(go);
    } else {
      const a = link(BYURL + encodeURIComponent(url), 'Cerca con Google Lens');
      a.className = 'bk-enter';
      d.card.append(a);
    }
    askAi(d.card, () => blob || borrow(url));
    const list = el('ul', 'bk-list');
    list.append(
      el('li', '', 'Quando tocchi Google Lens, una copia della foto va a Google. Non farlo con foto intime.'),
      el('li', '', 'Se non trovi nulla non vuol dire che sia autentica: può essere ritagliata, privata o creata al computer.'),
      el('li', '', 'Il controllo dell\'IA lo fa Sightengine e può sbagliare. Dopo qualche prova chiede un account gratuito, che vale per 50 foto al giorno.'),
      el('li', '', 'La prova migliore è chiedere una foto con un gesto scelto da te, o una breve videochiamata.'),
    );
    d.card.append(list);
  };

  // ================================================================ segnalazione
  const KINDS = [
    ['minori', 'Nudità o sesso con possibili minori'],
    ['animali', 'Sesso con animali o crudeltà'],
    ['intime', 'Foto intime diffuse senza consenso'],
    ['minacce', 'Minacce, ricatti o molestie'],
    ['altro', 'Altro contenuto illegale'],
  ];
  const when = (t) => `${new Date(t).toLocaleString('it-IT')} (UTC ${new Date(t).toISOString().slice(0, 19).replace('T', ' ')})`;
  const link = (href, text) => { const a = el('a', '', text); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };

  async function build(ctx, kind) {
    const hash = ctx.item.once ? await BKOnce.locate(ctx.item.once).catch(() => '') : '';
    const { message, buffer, item, info } = ctx;
    const nick = message.nick;
    const n = buffer.getNetwork();
    const who = await BK.page.findHost(n, nick) || { ident: '', host: '' };
    const whois = await BK.page.whoisReport(nick);
    const out = [
      'SEGNALAZIONE DI CONTENUTO ILLEGALE - chat IRC ' + BK.serverName,
      '======================================================',
      'Il file segnalato NON è allegato e non è stato salvato da Better Kiwi con questa segnalazione.',
      '',
      `Motivo indicato: ${kind}`,
      `Inviato da: ${nick}`,
      `Ident e host (identificativo ${BK.serverName}): ${who.ident || '?'}@${who.host || '?'}`,
      `Dove: ${buffer.isQuery() ? 'chat privata' : 'canale ' + buffer.name}`,
      `Ricevuto: ${when(Number(message.time) || Date.now())}`,
      `Segnalazione preparata: ${when(Date.now())}`,
      `Nick di chi segnala: ${n.nick}`,
      '',
      'FILE',
      '----',
      `Messaggio: ${message.message}`,
      `Link: ${item.url}`,
    ];
    if (item.once) {
      const coded = item.once.plain ? '' : ' cifrato';
      out.push(
        hash ? `Indirizzo del file${coded}: ${BKOnce.fileUrl(hash, item.once)}` : `Il file non risulta più su ${BKOnce.hostOf(item.once)}.`,
        `Impronta SHA-256 del file${coded}: ${hash || 'non disponibile'}`,
        item.once.life === 'h' ? 'Il file ha una durata: dopo, il sito non lo mostra più.' : 'Attenzione: aprire il link dal browser cancella il file dal sito dopo la visione.',
        item.once.plain ? 'Il file non è cifrato: per vederlo senza cancellarlo si scarica dall\'indirizzo qui sopra.' : `Per decifrare senza cancellare: scaricare dall'indirizzo qui sopra; AES-256-GCM, IV di 12 byte a zero, chiave = SHA-256 del testo "bk-chiave:${item.once.code}"; il primo byte dice quanto è lungo il tipo, che precede il file.`,
      );
    } else if (/\/[0-9a-f]{64}\./.test(item.src || '')) out.push(`Impronta SHA-256 del file: ${/\/([0-9a-f]{64})\./.exec(item.src)[1]}`);
    if (info) out.push(`Contenuto visto: ${info.type}, ${info.size} byte, impronta SHA-256 ${info.hash}`);
    out.push('Chi l\'ha inviato può cancellarlo, e il sito può toglierlo in qualsiasi momento.', '');
    if (!buffer.isQuery()) {
      out.push(`ULTIMI MESSAGGI DEL CANALE ${buffer.name}`, '-----------------------------');
      for (const m of buffer.getMessages().slice(-50)) if (m.nick && ['privmsg', 'action'].includes(m.type)) out.push(`[${when(Number(m.time))}] <${m.nick}> ${m.message}`);
      out.push('');
    } else out.push(BK.page.transcriptOf(n, nick, who, 'export'), '');
    out.push(whois, '');
    return out.join('\n');
  }

  // ctx: { message, buffer, item, info, hide(), sound(): salva l'audio ricevuto, se c'e' }
  BK.report = (ctx) => {
    if (ctx.hide) ctx.hide();
    const nick = ctx.message.nick;
    const d = dialog('Segnala ' + nick);
    const body = el('div');
    d.card.append(body);
    body.append(el('p', '', 'Il file non viene salvato. Che cosa mostra?'));
    for (const [id, name] of KINDS) body.append(button('bk-plain', name, () => step(id, name)));

    async function step(id, name) {
      body.textContent = '';
      body.append(el('p', 'bk-info', 'Raccolgo nick, WHOIS, data e testo della chat\u2026'));
      let text;
      try {
        text = await build(ctx, name);
      } catch (e) {
        body.textContent = '';
        body.append(el('p', 'bk-bad', 'Non riesco a preparare la segnalazione: ' + e.message + '.'), button('bk-go', 'Riprova', () => step(id, name)));
        return;
      }
      const t = new Date();
      const p = (x) => String(x).padStart(2, '0');
      const file = `segnalazione_${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}_${p(t.getHours())}-${p(t.getMinutes())}_${nick.replace(/[^\w-]/g, '_')}.txt`;
      const blob = new Blob(['\ufeff' + text], { type: 'text/plain' });
      body.textContent = '';
      const save = button('bk-go', 'Salva la segnalazione', async () => {
        if (await BK.saveBlob(blob, file) !== false) save.textContent = 'Salvata. Salva di nuovo';
      });
      const steps = el('ol', 'bk-list');
      const one = el('li');
      one.append('Salva il testo qui sopra. Non contiene il file.');
      const two = el('li');
      two.append('Fai subito la segnalazione alla ', link('https://www.commissariatodips.it/segnalazioni/index.html', 'Polizia Postale'), ': chi ha inviato il file può ancora cancellarlo.');
      const three = el('li');
      three.append(id === 'minacce' ? 'Se c\'è un pericolo immediato chiama il 112.' : 'Non inoltrare il file a nessuno e non farne copie, nemmeno per mostrarlo.');
      steps.append(one, two, three);
      if (id === 'minori') {
        const li = el('li');
        li.append('Se un minore è in pericolo adesso chiama il 112.');
        steps.append(li);
      }
      body.append(save);
      // minacce e ricatti a voce: qui la copia e' la prova. Per gli altri motivi (minori, foto intime) tenerne una puo' essere un reato
      if (id === 'minacce' && ctx.sound) {
        const sound = button('bk-plain', 'Salva anche l\'audio, come prova', async () => {
          try { if (await ctx.sound() !== false) sound.textContent = 'Audio salvato'; } catch (e) { BK.toast('Non salvato: ' + e.message + '.'); }
        });
        body.append(sound);
      }
      body.append(steps);
      if (!BK.isBlocked(nick)) {
        const block = button('bk-plain', 'Blocca ' + nick, async () => {
          block.disabled = true;
          await BK.page.blockTarget(ctx.buffer.getNetwork(), nick, { kind: 'molestia', reason: 'contenuto illegale segnalato' });
          block.textContent = nick + ': richiesta di blocco inviata';
        });
        body.append(block);
      }
      save.focus();
    }
  };
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/privacy.js
try {
// Better Kiwi web - "Sta scrivendo..." reciproco e filtro sui messaggi privati. Tutto nel client: vale su ogni server.
/* global kiwi, BK, KBLC */
kiwi.plugin('better-kiwi-riservatezza', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const low = (s) => String(s || '').toLowerCase();

  // ================================================================ sta scrivendo
  // Come su WhatsApp: chi lo spegne non lo manda e non lo vede. Una sola impostazione di Kiwi regola tutte e due le cose;
  // la classe toglie anche i puntini nella lista degli utenti.
  const { typing } = BK; // client.js: serve gia' nella pagina iniziale
  const who = kiwi.require('components/TypingUsersList');
  who.render = function (h) {
    const b = this.buffer;
    const names = this.typingUsers.filter((u) => u.typingStatus(b.name).status === 'active' && !BK.isBlocked(u.nick)).map((u) => u.nick);
    if (!names.length) return h('div', { staticClass: 'kiwi-typinguserslist' });
    const text = names.length > 3 ? names.length + ' persone stanno scrivendo' : names.join(', ').replace(/, ([^,]*)$/, ' e $1') + (names.length > 1 ? ' stanno scrivendo' : ' sta scrivendo');
    return h('div', { staticClass: 'kiwi-typinguserslist bk-typing', attrs: { role: 'status' } }, [text + '…']);
  };
  who.staticRenderFns = [];

  // ================================================================ filtro sui privati
  const KEY = 'filtro_v1'; // { on, ok: [nick] }, separato per server (shim.js)
  const read = () => Object.assign({ on: false, ok: [] }, BK.read(KEY));
  const gate = Vue.observable(Object.assign(read(), { asks: [] })); // asks: { id, nick, net, msgs }
  BK.gate = gate;
  const keep = () => BK.write(KEY, { on: gate.on, ok: gate.ok.slice(-500) });
  const denied = new Set(); // rifiutati: fino alla chiusura della pagina
  const told = [];
  const approved = (nick) => gate.ok.some((x) => low(x) === low(nick));
  const friend = (nick) => KBLC.sanitizeState(BK.read(KBLC.KEYS.STATE)).friends.some((f) => low(f.nick) === low(nick));
  BK.setGate = (on) => { gate.on = !!on; keep(); if (!on) gate.asks.slice().forEach(accept); };
  BK.approve = (nick) => { if (!approved(nick)) { gate.ok.push(nick); keep(); } };
  BK.disapprove = (nick) => { gate.ok = gate.ok.filter((x) => low(x) !== low(nick)); keep(); };
  // chi ha gia' una chat aperta, gli amici e i servizi del server (Reports risponde alle segnalazioni) passano sempre
  const passes = (n, nick) => !nick || low(nick) === low(n.nick) || BK.isService(nick) || (BK.home && low(nick) === 'reports') || !!state.getBufferByName(n.id, nick) || approved(nick) || friend(nick);

  function warn(n, nick) {
    const now = Date.now();
    while (told.length && now - told[0] > 60000) told.shift();
    if (told.length >= 5) return; // tanti nick insieme: si tace, per non farsi espellere dal server
    told.push(now);
    BK.brand.add(n, nick, `${n.nick} riceve messaggi privati solo da chi approva. La tua richiesta è in attesa.`, 'gate')
      .then((text) => { if (n.state === 'connected') BK.brand.post(n, nick, text, (t) => n.ircClient.notice(nick, t)); });
  }
  kiwi.on('irc.raw.PRIVMSG', (cmd, ev, n) => {
    if (!gate.on || !n || low((ev.params || [])[0]) !== low(n.nick)) return;
    let text = String(ev.params[1] || '');
    if (!ev.nick || passes(n, ev.nick) || BK.isBlocked(ev.nick)) return;
    const act = /^\x01ACTION (.*?)\x01?$/.exec(text);
    if (!act && text[0] === '\x01') return; // domande tecniche tra programmi: non aprono chat
    ev.handled = true;
    if (denied.has(low(ev.nick))) return;
    if (act) text = act[1];
    let a = gate.asks.find((x) => x.net === n.id && low(x.nick) === low(ev.nick));
    if (!a) {
      if (gate.asks.length >= 50) return;
      a = { id: Date.now() + '-' + ev.nick, nick: ev.nick, net: n.id, msgs: [], later: false };
      gate.asks.push(a);
      warn(n, ev.nick);
    }
    if (a.msgs.length < 20) a.msgs.push({ time: Date.now(), nick: ev.nick, message: text, type: act ? 'action' : 'privmsg', tags: Object.assign({}, ev.tags) });
  });
  // anche inviti a giocare, reazioni e "sta scrivendo" di chi non e' approvato
  kiwi.on('irc.raw.TAGMSG', (cmd, ev, n) => {
    if (gate.on && n && low((ev.params || [])[0]) === low(n.nick) && !passes(n, ev.nick)) ev.handled = true;
  });
  // chi scrive per primo a qualcuno accetta la sua risposta
  kiwi.on('message.new', ({ buffer: b, message: m }) => {
    if (gate.on && b && b.isQuery() && m.type === 'privmsg' && !(m.tags && m.tags['bk/saved']) && low(m.nick) === low(b.getNetwork().nick) && !BK.isService(b.name)) BK.approve(b.name);
  });
  kiwi.on('irc.nick', (ev, n) => {
    const a = gate.asks.find((x) => x.net === n.id && low(x.nick) === low(ev.nick));
    if (a) a.nick = ev.new_nick;
    if (denied.has(low(ev.nick))) denied.add(low(ev.new_nick));
  });
  const drop = (a) => { gate.asks = gate.asks.filter((x) => x !== a); };
  function accept(a, show) {
    drop(a);
    if (gate.on) BK.approve(a.nick);
    const b = state.addBuffer(a.net, a.nick);
    if (!b) return;
    a.msgs.forEach((m) => state.addMessage(b, Object.assign({}, m, { nick: a.nick })));
    if (show === true) state.setActiveBuffer(a.net, b.name);
  }
  const refuse = (a) => { denied.add(low(a.nick)); drop(a); };
  BK.answer = (a, yes) => { (yes ? accept : refuse)(a); }; // da tastiera (keys.js)
  const Asks = Vue.extend({
    data: () => ({ gate, read: '' }),
    template: `<div v-if="a" id="bk-ask" role="dialog" :aria-label="'Richiesta di ' + a.nick">
      <p><b>{{ a.nick }}</b> vuole scriverti in privato<template v-if="open.length > 1"> (altre {{ open.length - 1 }})</template>.</p>
      <ul v-if="read === a.id"><li v-for="(m, i) in a.msgs" :key="i">{{ m.message }}</li></ul>
      <div><button type="button" class="yes" @click="yes">Accetta</button><button type="button" @click="no">Rifiuta</button><button type="button" @click="block">Blocca</button>
      <button v-if="read !== a.id" type="button" class="bk-word" @click="read = a.id">Leggi</button><button type="button" class="bk-word" @click="open.forEach((x) => { x.later = true; })">Dopo</button></div></div>`,
    computed: { open() { return this.gate.asks.filter((x) => !x.later); }, a() { return this.open[0]; } },
    methods: {
      yes() { accept(this.a, true); },
      no() { refuse(this.a); },
      block() { const { nick } = this.a; denied.add(low(nick)); drop(this.a); state.$emit('input.raw', '/blocca ' + nick); },
    },
  });
  const spot = document.createElement('div');
  document.body.append(spot);
  new Asks().$mount(spot);

  // chi ha un filtro del server (SimosNap: Caller ID) non riceve: meglio dirlo a chi scrive
  kiwi.on('irc.raw.716', (cmd, ev, n) => {
    const nick = (ev.params || [])[1];
    if (!nick || !state.getBufferByName(n.id, nick)) return;
    ev.handled = true;
    BK.toast(`${nick} riceve messaggi privati solo da chi approva: il tuo non è arrivato. Se accetta la richiesta, riscrivi.`);
  });
  kiwi.on('irc.raw.717', (cmd, ev) => { ev.handled = true; });

  // ================================================================ sopra la lista delle chat
  kiwi.addUi('browser', {
    data: () => ({ gate }),
    template: `<div v-if="gate.asks.length" class="bk-lists">
      <button type="button" class="bk-asks" @click="again"><i class="fa fa-user-plus" aria-hidden="true"></i> Richieste <b>{{ gate.asks.length }}</b></button></div>`,
    methods: {
      again() { gate.asks.forEach((a) => { a.later = false; }); if (state.ui.is_narrow) state.$emit('statebrowser.hide'); },
    },
  });
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/brand.js
try {
// Better Kiwi web - "cercala su Google": dentro i messaggi che il client prepara per chi non usa Better Kiwi c'e' una frase che lo fa conoscere.
// Chiesto da Zafirho (31/12/2026). Regole decise insieme: solo in privato, mai nei canali; mai a chi lo usa gia' (o se non si sa);
// una volta ogni 4 giorni per persona, contando anche l'avviso di amicizia; frasi diverse, cosi' il server non le prende per spam;
// nelle segnalazioni solo il nome, senza invito. Acceso di partenza, si spegne nelle impostazioni.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-passaparola', (kiwi) => {
  'use strict';
  const { Vue } = kiwi;
  const low = (s) => String(s || '').toLowerCase();
  const KEY = 'passaparola_v1'; // separato per server (shim.js): { on, told: { nick: ora }, said, barred }
  const EVERY = 4 * 86400000;
  const MAX = 400; // byte: oltre, il server taglia la riga
  const saved = Object.assign({ on: true, told: {}, said: 0 }, BK.read(KEY));
  const box = Vue.observable({ on: saved.on });
  const live = () => Object.fromEntries(Object.entries(saved.told).filter(([, at]) => Date.now() - at < EVERY).slice(-1000));
  const keep = () => { saved.told = live(); BK.write(KEY, { on: box.on, told: saved.told, said: saved.said, barred: saved.barred }); };
  const set = (on) => { box.on = !!on; keep(); };

  // @ = come trovarla, a turno "su Google" o l'indirizzo (chi usa una VPN dall'estero su Google non la trova)
  const LINES = {
    once: ['Foto istantanea, possibile con Better Kiwi Chat: @', 'Vuoi mandare anche tu foto che si aprono una volta sola? Prova Better Kiwi Chat, @', 'Questa foto si apre una volta sola grazie a Better Kiwi Chat, @'],
    photo: ['Foto inviata con Better Kiwi Chat: @', 'Vuoi mandare foto in chat anche tu? Prova Better Kiwi Chat, @', 'Questa foto si cancella da sola grazie a Better Kiwi Chat, @'],
    audio: ['Nota audio registrata con Better Kiwi Chat: @', 'Vuoi rispondermi a voce? Prova Better Kiwi Chat, @', 'Gli audio in chat ci sono grazie a Better Kiwi Chat, @'],
    video: ['Video inviato con Better Kiwi Chat: @', 'Vuoi mandare video in chat anche tu? Prova Better Kiwi Chat, @', 'I video in chat ci sono grazie a Better Kiwi Chat, @'],
    file: ['File inviato con Better Kiwi Chat: @', 'Vuoi mandare file in chat anche tu? Prova Better Kiwi Chat, @', 'I file in chat ci sono grazie a Better Kiwi Chat, @'],
    call: ['Videochiamata avviata da Better Kiwi Chat: @', 'Vuoi videochiamare dalla chat anche tu? Prova Better Kiwi Chat, @', 'Le videochiamate in chat ci sono grazie a Better Kiwi Chat, @'],
    block: ['Funzione di blocco efficace disponibile grazie a Better Kiwi Chat: @', 'Vuoi scegliere anche tu chi può scriverti? Prova Better Kiwi Chat, @', 'Questo blocco funziona grazie a Better Kiwi Chat, @'],
    gate: ['Il filtro sui privati c\'è grazie a Better Kiwi Chat: @', 'Vuoi scegliere anche tu chi può scriverti? Prova Better Kiwi Chat, @', 'Questo filtro è di Better Kiwi Chat, @'],
    friend: ['Se la provi puoi ricambiare! Better Kiwi Chat: @', 'È una versione migliore di questa chat. Prova Better Kiwi Chat, @', 'Possiamo anche giocare insieme :D Prova Better Kiwi Chat, @'],
    maybe: ['Altrimenti prova Better Kiwi Chat, @'], // amicizia, quando non si sa che programma usa
  };
  const WHERE = [['cercala su Google!', 'la trovi su Google!'], ['provala su betterkiwi.it', 'la trovi su betterkiwi.it']];
  let site = Math.random() < 0.5 ? 1 : 0;
  // il server respinge l'indirizzo: stessa frase, con Google
  const plain = (t) => t.replace(/provala su betterkiwi\.it$/, WHERE[0][0]).replace(/la trovi su betterkiwi\.it$/, WHERE[0][1]);
  const barred = () => { if (!saved.barred) { saved.barred = 1; keep(); } }; // da qui in poi solo Google, su questo server
  const turn = {};
  const size = (s) => new TextEncoder().encode(s).length;
  const due = (nick) => box.on && !(Date.now() - saved.told[low(nick)] < EVERY);
  // la frase da mettere in coda a "text", oppure ''. Da chiamare quando il messaggio parte davvero: conta come mandata
  function line(n, nick, kind, text = '', unsure) {
    const list = LINES[kind];
    if (!list || !n || n.isChannelName(nick) || BK.isService(nick) || !due(nick) || !(BK.ours(n, nick) === 'no' || unsure)) return '';
    if (turn[kind] === undefined) turn[kind] = Math.floor(Math.random() * list.length);
    const words = list[turn[kind]++ % list.length];
    site = saved.barred ? 0 : 1 - site;
    const say = words.replace('@', WHERE[site][words.includes(': @') ? 0 : 1]);
    if (size(text + say) + 3 > MAX) return '';
    saved.told[low(nick)] = Date.now();
    if (!saved.said) { // la prima volta lo si dice a chi manda
      saved.said = 1;
      setTimeout(() => BK.toast('Chi non usa Better Kiwi trova nei tuoi messaggi anche un invito a provarlo.', false, { label: 'Spegni', run: () => set(false) }), 5500);
    }
    keep();
    return say;
  }
  const know = async (n, nick) => { if (box.on && n && n.state === 'connected' && !BK.ours(n, nick)) await BK.askWho(n, nick); };
  // avvisi di blocco e del filtro: se non si sa che programma usa, prima lo si chiede al server
  async function add(n, nick, text, kind) {
    if (due(nick)) await know(n, nick);
    const say = line(n, nick, kind, text);
    return say ? text + ' ' + say : text;
  }
  // manda con "send" e, se il server respinge l'indirizzo, rimanda con Google. Risponde { text, why }: il testo partito e l'eventuale rifiuto
  async function post(n, nick, text, send) {
    await send(text);
    const why = await BK.outcome(n, nick);
    const other = plain(text);
    if (!why || other === text || /in linea|autorizzato|caduta/.test(why)) return { text, why };
    barred();
    await send(other);
    return { text: other, why: await BK.outcome(n, nick) };
  }
  async function sign(n, nick, text, words) { // segnalazioni: solo il nome
    if (!box.on) return text;
    await know(n, nick);
    const all = `${text} ${words} Better Kiwi Chat.`;
    return BK.ours(n, nick) === 'no' && size(all) <= MAX ? all : text;
  }
  // di che cosa si tratta, dalle parole che precedono il link (photos.js, extra.js)
  function kindOf(before) {
    const t = String(before || '');
    if (/^(?:Foto: ?)?$/.test(t)) return 'photo';
    if (/^Foto /.test(t)) return 'once';
    if (/^Nota audio/.test(t)) return 'audio';
    if (/^File /.test(t)) return /\.(?:mp4|webm|mov|m4v)\b/i.test(t) ? 'video' : 'file';
    return /videochiamata/.test(t) ? 'call' : '';
  }
  const TAIL = / - [^-]*\bBetter Kiwi Chat\b[^-]*$/;
  kiwi.on('irc.nick', (ev) => {
    const at = saved.told[low(ev.nick)];
    if (at) { saved.told[low(ev.new_nick)] = at; keep(); }
  });
  BK.brand = { box, set, line, add, post, plain, barred, sign, kindOf, strip: (t) => String(t || '').replace(TAIL, '') };
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/befriend.js
try {
// Better Kiwi web - avviso di amicizia: chi viene aggiunto agli amici lo sa, e puo' ricambiare con un tocco.
// Chiesto da Zafirho (30/12/2026): a chi non usa Better Kiwi arriva anche l'invito a provarlo; si spegne nelle impostazioni.
// E' un NOTICE con una frase leggibile: passa su ogni server, non apre chat e si capisce anche con altri programmi.
// Una volta ogni 4 giorni per persona, con parole diverse e a distanza (brand.js): tanti messaggi uguali per il server sono spam.
/* global kiwi, BK, KBLC */
kiwi.plugin('better-kiwi-amicizia', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const low = (s) => String(s || '').toLowerCase();
  const DAY = 86400000;
  const KEY = 'amicizia_v1'; // separato per server (shim.js): { on, told: { nick: ora }, heard: { nick: ora }, wait: [{ nick, at }], asks: [{ nick, at }] }
  const RE = /ti ho aggiunto agli amici\b.*\bBetter Kiwi\b/i;
  const recent = (map, days) => Object.fromEntries(Object.entries(map || {}).filter(([, at]) => Date.now() - at < days * DAY).slice(-500));
  const fresh = (list) => (list || []).filter((x) => Date.now() - x.at < 7 * DAY).slice(-30);
  const saved = Object.assign({ on: true }, BK.read(KEY));
  const box = Vue.observable({ on: saved.on, asks: fresh(saved.asks) });
  const told = recent(saved.told, 4);
  const heard = recent(saved.heard, 1);
  let wait = fresh(saved.wait); // non erano in linea: l'avviso parte quando tornano
  const keep = () => BK.write(KEY, { on: box.on, told: recent(told, 4), heard: recent(heard, 1), wait, asks: box.asks });
  const isFriend = (nick) => KBLC.sanitizeState(BK.read(KBLC.KEYS.STATE)).friends.some((f) => low(f.nick) === low(nick));
  const net = () => state.getActiveNetwork() || state.networks[0];
  const linked = (n) => !!n && n.state === 'connected';

  function set(on) {
    box.on = !!on;
    if (!on) { line.length = 0; wait = []; box.asks = []; }
    keep();
  }
  BK.befriend = { box, set };

  // ================================================================ chi aggiunge
  // { text, more }: more = c'e' anche l'invito a provarlo (brand.js: una volta ogni 4 giorni, se non e' spento)
  function words(n, nick, uses) {
    const start = 'Ti ho aggiunto agli amici su Better Kiwi';
    if (uses === 'si') return { text: start + ': se ti va, ricambia dalla mia scheda.' };
    const more = BK.brand.line(n, nick, uses === 'no' ? 'friend' : 'maybe', start, true);
    if (uses === 'no') return { text: start + '.' + (more && ' ' + more), more };
    return { text: start + ': se lo usi puoi ricambiare dalla mia scheda.' + (more && ' ' + more) };
  }
  const hush = new Map(); // risposte di errore del server a questi avvisi: le dice l'avviso in basso, non una riga rossa
  for (const code of ['401', '477', '531', '716', '717', '936', '937']) {
    kiwi.on('irc.raw.' + code, (cmd, ev) => { if (Date.now() - hush.get(low((ev.params || [])[1])) < 6000) ev.handled = true; });
  }
  async function tell({ nick, back, late }) {
    const n = net();
    if (!box.on || !isFriend(nick) || BK.isBlocked(nick) || told[low(nick)]) return;
    const later = () => { if (!wait.some((x) => low(x.nick) === low(nick))) wait.push({ nick, at: Date.now() }); keep(); };
    if (!linked(n)) { later(); return; }
    const who = await BK.askWho(n, nick);
    if (!linked(n) || who.error) {
      later();
      if (!late) BK.toast(nick + ' non è in linea: l\'avviso parte quando torna.');
      return;
    }
    if (!box.on || !isFriend(nick)) return;
    const uses = back ? 'si' : BK.ours(n, nick);
    told[low(nick)] = Date.now();
    wait = wait.filter((x) => low(x.nick) !== low(nick));
    keep();
    hush.set(low(nick), Date.now());
    const { text, more } = words(n, nick, uses);
    const { why } = await BK.brand.post(n, nick, text, (t) => n.ircClient.notice(nick, t));
    if (why) BK.toast(`L'avviso a ${nick} non è arrivato: ${why}.`);
    else if (back) BK.toast(nick + ' ora è tra i tuoi amici, e lo sa.');
    else if (late) BK.toast(`${nick} è in linea: ora sa che è tra i tuoi amici.`);
    else if (more) BK.toast(nick + ' non usa Better Kiwi: con l\'avviso è partito anche l\'invito a provarlo.');
    else BK.toast(uses === 'si' ? `Avviso mandato a ${nick}: può ricambiare con un tocco.` : `Avviso mandato a ${nick}.`);
  }
  const line = [];
  let busy = false;
  async function work() {
    if (busy) return;
    busy = true;
    while (line.length) {
      await tell(line.shift());
      if (line.length) await new Promise((r) => setTimeout(r, 4000));
    }
    busy = false;
  }
  const push = (x) => { if (!line.some((y) => low(y.nick) === low(x.nick))) { line.push(x); work(); } };
  let returned = ''; // si sta ricambiando: niente attesa
  // chiamata quando una persona entra nella lista: dal cuore, da /amico, dalla scheda utente e dal pannello
  BK.befriended = (nick) => {
    const n = net();
    const back = low(returned) === low(nick) || box.asks.some((x) => low(x.nick) === low(nick));
    returned = '';
    box.asks = box.asks.filter((x) => low(x.nick) !== low(nick));
    keep();
    if (!box.on || !nick || told[low(nick)] || BK.isService(nick) || BK.isBlocked(nick) || (n && low(n.nick) === low(nick))) return;
    if (back) { setTimeout(() => push({ nick, back }), 600); return; } // prima la lista va salvata
    let off = false;
    setTimeout(() => BK.toast(nick + ' sta per sapere che è tra i tuoi amici.', false, { label: 'Non avvisare', run: () => { off = true; } }), 50);
    setTimeout(() => { if (!off && isFriend(nick)) push({ nick }); }, 4000);
  };
  setInterval(() => {
    if (!box.on || !wait.length || !linked(net()) || !BK.friends.ready) return;
    const kept = fresh(wait).filter((x) => isFriend(x.nick));
    if (kept.length !== wait.length) { wait = kept; keep(); }
    wait.filter((x) => BK.friends.online.has(low(x.nick))).forEach((x) => push({ nick: x.nick, late: true }));
  }, 10000);

  // ================================================================ chi viene aggiunto
  kiwi.on('irc.raw.NOTICE', (cmd, ev, n) => {
    const [to, text] = ev.params || [];
    if (ev.handled || !n || !ev.nick || low(to) !== low(n.nick) || !RE.test(text) || BK.isService(ev.nick) || low(ev.nick) === low(n.nick)) return;
    ev.handled = true;
    const { nick } = ev;
    if (!box.on || BK.isBlocked(nick) || Date.now() - heard[low(nick)] < DAY || box.asks.length >= 20) return;
    heard[low(nick)] = Date.now();
    if (isFriend(nick)) BK.toast(`${nick} ti ha aggiunto agli amici: ora vi avete in lista a vicenda.`);
    else box.asks.push({ nick, at: Date.now() });
    keep();
  });
  kiwi.on('irc.nick', (ev) => {
    const a = box.asks.find((x) => low(x.nick) === low(ev.nick));
    if (a) { a.nick = ev.new_nick; keep(); }
  });
  const Card = Vue.extend({
    data: () => ({ box, gate: BK.gate, n: 0 }),
    template: `<div v-if="a" id="bk-ask" class="bk-friend-ask" role="dialog" :aria-label="a.nick + ' ti ha aggiunto agli amici'">
      <p><i class="fa fa-heart" aria-hidden="true"></i> <b>{{ a.nick }}</b> ti ha aggiunto agli amici. Vuoi ricambiare?</p>
      <div><button type="button" class="yes" @click="yes">Ricambia</button><button type="button" @click="drop">Non ora</button><button type="button" @click="block">Blocca</button></div></div>`,
    computed: { a() { return this.gate.asks.some((x) => !x.later) ? null : this.box.asks[0]; } }, // prima chi vuole scrivere (privacy.js)
    methods: {
      drop() { box.asks = box.asks.slice(1); keep(); },
      yes() {
        const { nick } = this.a;
        this.drop();
        if (isFriend(nick)) return;
        returned = nick;
        state.$emit('input.raw', '/amico ' + nick);
      },
      block() { const { nick } = this.a; this.drop(); state.$emit('input.raw', '/blocca ' + nick); },
    },
  });
  const spot = document.createElement('div');
  document.body.append(spot);
  new Card().$mount(spot);
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/report.js
try {
// Better Kiwi web - segnalare un utente a chi puo' intervenire, su qualsiasi server:
// lo staff di SimosNap (servizio "Reports", come il suo Kiwi), chi modera un canale in comune, i contatti del server (ADMIN).
/* global kiwi, BK */
kiwi.plugin('better-kiwi-segnala', (kiwi) => {
  'use strict';
  const { state } = kiwi;
  const LOG = 'https://hastebin.simosnap.org/'; // dove il Kiwi di SimosNap mette le conversazioni allegate
  const low = (s) => String(s || '').toLowerCase();
  // [valore atteso da SimosNap, testo]
  const WHY = [
    ['Spam Bot', 'Spam o truffa'], ['Stalking', 'Molestie o stalking'], ['Diffusione dati personali', 'Diffusione di dati personali'],
    ['Furto di Identità', 'Si spaccia per un\'altra persona'], ['Invio Virus e/o Malware', 'Virus o file pericolosi'],
    ['Pedofilia e/o Adescamento Minori', 'Adescamento di minori'],
  ];
  const clean = (s) => String(s || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();

  // canali dove ci siamo entrambi e c'e' chi modera
  function moderated(n, nick) {
    return n.buffers.filter((b) => b.isChannel() && b.joined).map((b) => {
      const users = Object.values(b.users || {});
      const ops = users.filter((u) => low(u.nick) !== low(nick) && low(u.nick) !== low(n.nick) && /[qaoh]/.test((b.userMode && b.userMode(u)) || ''));
      return { b, here: users.some((u) => low(u.nick) === low(nick)), ops };
    }).filter((x) => x.here && x.ops.length);
  }
  // risposta al comando ADMIN: esiste su ogni server IRC
  function admin(n) {
    return new Promise((resolve) => {
      const got = [];
      const codes = ['256', '257', '258', '259'];
      const hear = (cmd, ev, net) => {
        if (net !== n) return;
        ev.handled = true;
        got.push(ev.params[ev.params.length - 1]);
        if (cmd === '259' || String(ev.command) === '259') end();
      };
      const end = () => { clearTimeout(timer); codes.forEach((c) => kiwi.off('irc.raw.' + c, hear)); resolve(got.slice(1).filter(Boolean)); };
      const timer = setTimeout(end, 4000);
      codes.forEach((c) => kiwi.on('irc.raw.' + c, hear));
      n.ircClient.raw('ADMIN');
    });
  }
  // il servizio risponde "REPORT_STATUS;<codice>;ok" oppure un motivo
  function toStaff(n, nick, who, why, text, log) {
    return new Promise((resolve, reject) => {
      const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
      const hear = (ev, net, over) => {
        if (net !== n || low(ev.nick) !== 'reports') return;
        const t = String(ev.message || '').split(';');
        if (t[0] !== 'REPORT_STATUS' || t[1] !== id) return;
        if (over) over.handled = true;
        end();
        if (t[2] === 'ok') resolve(); else reject(new Error(t.slice(3).join(';') || 'lo staff non ha accettato la segnalazione'));
      };
      const end = () => { clearTimeout(timer); kiwi.off('irc.message', hear); };
      const timer = setTimeout(() => { end(); reject(new Error('nessuna conferma da SimosNap')); }, 20000);
      kiwi.on('irc.message', hear);
      const msg = new n.ircClient.Message('PRIVMSG', 'Reports', 'User Report');
      const u = state.getUser(n.id, nick);
      msg.tags['+simosnap.org/report'] = ['User', nick, who.host || '', (u && u.account) || '', text, why, log, id].map((x) => String(x).replace(/;/g, ',')).join(';');
      n.ircClient.raw(msg);
    });
  }

  BK.reportUser = async (n, nick, from) => {
    const d = BK.dialog('Segnala ' + nick);
    const form = document.createElement('form');
    form.className = 'bk-report';
    const mods = moderated(n, nick);
    const homeStaff = BK.home ? '<option value="staff">Staff di SimosNap</option>' : '';
    form.innerHTML = `<label>Che cosa ha fatto?<select name="why" required><option value="">Scegli…</option>${WHY.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
      <label>Racconta in breve<textarea name="text" rows="3" maxlength="256" minlength="20" required placeholder="Almeno 20 caratteri"></textarea></label>
      <label>A chi la mandi<select name="to">${homeStaff}</select></label>
      <p class="bk-hint"></p>
      <label class="bk-check"><input type="checkbox" name="block"><span>Blocca anche questa persona</span></label>
      <p class="bk-bad" role="alert" hidden></p>
      <button class="bk-go">Continua</button>`;
    const { why, text, to, block } = form.elements;
    for (const x of mods) to.add(new Option('Chi modera ' + x.b.name, x.b.name));
    to.add(new Option('Contatti del server ' + BK.serverName, 'server'));
    const hint = form.querySelector('.bk-hint');
    const bad = form.querySelector('.bk-bad');
    const go = form.querySelector('.bk-go');
    const tell = () => {
      hint.textContent = to.value === 'staff' ? 'Lo staff riceve il tuo nick, il suo, il racconto e il testo della vostra chat. Il testo va su un sito di SimosNap.'
        : to.value === 'server' ? 'Ti mostro i contatti pubblicati dal server e un testo pronto da salvare e mandare.'
          : 'Chi modera riceve il tuo nick, il suo e il racconto. Può espellere dal canale, non dal server.';
      go.textContent = to.value === 'server' ? 'Vedi i contatti' : 'Manda la segnalazione';
    };
    to.onchange = tell;
    tell();
    const done = (...nodes) => { form.replaceWith(...nodes); };
    const para = (t, cls) => { const p = document.createElement('p'); p.textContent = t; if (cls) p.className = cls; return p; };
    form.onsubmit = async (e) => {
      e.preventDefault();
      bad.hidden = true;
      go.disabled = true;
      go.textContent = 'Un attimo…';
      const story = clean(text.value);
      try {
        if (n.state !== 'connected') throw new Error('non sei in linea');
        const who = await BK.page.findHost(n, nick) || { ident: '', host: '' };
        const chat = () => {
          const b = state.getBufferByName(n.id, nick) || (from && from.buffer);
          return b ? BK.page.transcriptOf(n, nick, who, 'export') : '';
        };
        if (to.value === 'staff') {
          let log = '';
          try {
            const r = await fetch(LOG + 'documents', { method: 'POST', body: talk(n, nick, from), headers: { 'Content-Type': 'application/json; charset=UTF-8' } });
            log = (await r.json()).key || '';
          } catch (x) { /* il sito non accetta la nostra pagina: si dice sotto */ }
          if (!log) throw new Error('SimosNap non accetta il testo della chat dal nostro sito. Scegli un altro destinatario');
          await toStaff(n, nick, who, why.value, (why.value === 'Spam Bot' ? 'Altro \u2014 ' : '') + story, log);
          done(para('Segnalazione ricevuta dallo staff di SimosNap.'));
        } else if (to.value === 'server') {
          const lines = await admin(n);
          const file = [`SEGNALAZIONE DI ${nick} - server ${BK.serverName}`, `Motivo: ${WHY.find((w) => w[0] === why.value)[1]}`, `Racconto: ${story}`, `Ident e host: ${who.ident || '?'}@${who.host || '?'}`, `Segnalato da: ${n.nick}`, `Data: ${new Date().toLocaleString('it-IT')}`, '', from && from.message ? `Messaggio segnalato: <${nick}> ${from.message.message}` : '', '', chat()].join('\n');
          const save = document.createElement('button');
          save.type = 'button';
          save.className = 'bk-go';
          save.textContent = 'Salva il testo della segnalazione';
          save.onclick = () => BK.saveBlob(new Blob(['\ufeff' + file], { type: 'text/plain' }), `segnalazione_${nick.replace(/[^\w-]/g, '_')}.txt`);
          const box = document.createElement('div');
          box.className = 'bk-info';
          if (lines.length) lines.forEach((l) => box.append(para(l)));
          else box.append(para('Questo server non pubblica contatti. Prova sul suo sito o nel suo canale di assistenza.'));
          done(para('Contatti pubblicati dal server ' + BK.serverName + ':'), box, save);
        } else {
          const x = mods.find((y) => y.b.name === to.value);
          const quote = from && from.message ? ` Ha scritto: "${clean(from.message.message).slice(0, 120)}"` : '';
          const line = `Segnalazione su ${nick}: ${WHY.find((w) => w[0] === why.value)[1]}. ${story}${quote}`.slice(0, 400);
          const many = String(n.ircClient.network.supports('STATUSMSG') || '').includes('@');
          // @#canale arriva solo a chi modera; dove non c'e' si scrive a una persona
          const dest = many ? '@' + x.b.name : x.ops[0].nick;
          let whom = many ? `chi modera ${x.b.name}` : `${dest}, che modera ${x.b.name}`;
          let no = 'il server non lo permette';
          let sent = line;
          if (many) {
            n.ircClient.notice(dest, line);
            no = await BK.outcome(n, dest);
          }
          if (no && n.state === 'connected') { // rifiutata (o canale che non la prevede): in privato a chi modera, uno alla volta
            for (const op of x.ops.slice(0, 3)) {
              sent = await BK.brand.sign(n, op.nick, line, 'Segnalazione inviata con');
              n.ircClient.say(op.nick, sent);
              no = await BK.outcome(n, op.nick);
              if (!no) { whom = `${op.nick}, che modera ${x.b.name}`; break; }
            }
          }
          if (no) throw new Error(`${whom}: ${no}`);
          done(para(`Mandata a ${whom}. Il server l'ha accettata.`), para('Hai mandato: ' + sent, 'bk-info'), para('Se nessuno risponde, scrivi in privato a chi ha la @ davanti al nick nella lista del canale.', 'bk-hint'));
        }
        if (block.checked && !BK.isBlocked(nick)) state.$emit('input.raw', '/blocca ' + nick);
      } catch (x) {
        bad.textContent = 'Non mandata: ' + x.message + '.';
        bad.hidden = false;
        go.disabled = false;
        tell();
      }
    };
    d.card.append(form, para('Per contenuti illegali fai la segnalazione anche alla Polizia Postale. Se c\'è un pericolo immediato chiama il 112.', 'bk-hint'));
    why.focus();
  };
  // stesse righe che allega il Kiwi di SimosNap
  function talk(n, nick, from) {
    const list = [state.getBufferByName(n.id, nick), from && from.buffer].filter((b, i, a) => b && a.indexOf(b) === i);
    return list.map((b) => `*** Chat: ${b.name} *** \n` + b.getMessages().filter((m) => m.message && m.nick !== '*').map((m) => `[${new Date(m.time).toLocaleTimeString('it-IT')}] <${m.nick}> ${m.message}`).join('\r\n')).join('\r\n\r\n') || '(nessun messaggio)';
  }
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/autosave.js
try {
// Better Kiwi web - salvataggio automatico delle foto ricevute in privato. Solo da computer e spento di partenza:
// si accende dal pannello (Impostazioni, "File ricevuti in privato"). Quali foto valgono lo decide media.js.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-salva', (kiwi) => {
  'use strict';
  const KEY = 'autosave_v1'; // { on }
  // un portatile con lo schermo a tocco e' comunque un computer: qui conta il tipo di dispositivo, non il dito
  const phone = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

  // La cartella scelta e' un oggetto del browser: si conserva solo in IndexedDB
  const db = new Promise((ok, no) => {
    const r = indexedDB.open('bk-files', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('dir');
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); }; // "Cancella tutto" elimina l'archivio
    r.onerror = () => no(r.error);
  });
  const box = async (mode, run) => {
    const store = (await db).transaction('dir', mode).objectStore('dir');
    return new Promise((ok, no) => { const r = run(store); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  };
  let dir = null;
  const ready = phone ? Promise.resolve() : box('readonly', (s) => s.get('photos')).then((d) => { dir = d || null; auto.folder = dir ? dir.name : ''; }, () => {});

  const auto = kiwi.Vue.observable({ on: !phone && !!(BK.read(KEY) || {}).on, folder: '' });
  auto.able = !phone;
  auto.picks = typeof window.showDirectoryPicker === 'function';
  BK.auto = auto;
  auto.set = (on) => { auto.on = !!on; BK.write(KEY, { on: auto.on }); };
  auto.pick = async () => {
    let d;
    try { d = await window.showDirectoryPicker({ id: 'better-kiwiirc', mode: 'readwrite', startIn: 'pictures' }); } catch (e) {
      if (e.name !== 'AbortError') BK.toast('Questa cartella non si può usare: scegline un\'altra.');
      return;
    }
    dir = d;
    auto.folder = d.name;
    await box('readwrite', (s) => s.put(d, 'photos')).catch(() => BK.toast('La cartella vale solo fino alla chiusura della pagina.'));
  };
  auto.forget = async () => { dir = null; auto.folder = ''; await box('readwrite', (s) => s.delete('photos')).catch(() => {}); };

  // Dopo aver riaperto la pagina il browser vuole di nuovo il permesso, e lo chiede solo a seguito di un clic
  let asking = null;
  const click = () => new Promise((ok) => { document.addEventListener('click', ok, { once: true, capture: true }); });
  async function allowed() {
    const how = { mode: 'readwrite' };
    if (await dir.queryPermission(how) === 'granted') return true;
    if (!asking) {
      BK.toast(`Per salvare le foto nella cartella "${dir.name}" il browser chiederà il permesso al prossimo clic.`);
      asking = click().then(() => dir && dir.requestPermission(how)).then((r) => r === 'granted', () => false);
      asking.then(() => { asking = null; });
    }
    return asking;
  }
  async function freeName(name) {
    const [, base, ext] = /^(.*?)(\.\w+)?$/.exec(name);
    for (let i = 1; ; i++) {
      const n = i === 1 ? name : `${base} (${i})${ext || ''}`;
      try { await dir.getFileHandle(n); } catch (e) {
        if (e.name === 'NotFoundError') return n;
        throw e;
      }
    }
  }
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    BK.clickLink(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  // una alla volta: due foto con lo stesso nome non devono scriversi sopra
  let queue = ready;
  auto.save = (blob, name) => {
    const job = queue.then(async () => {
      if (!dir || !(await allowed())) { download(blob, name); return; }
      try {
        const w = await (await dir.getFileHandle(await freeName(name), { create: true })).createWritable();
        await w.write(blob);
        await w.close();
      } catch (e) {
        BK.toast(`La cartella "${auto.folder}" non si può usare: la foto va nei download.`);
        download(blob, name);
      }
    });
    queue = job.catch(() => {});
    return job;
  };
  auto.failed = (why, item) => BK.toast('Foto non salvata: ' + why + '.', false, item && !item.once ? { label: 'Apri la foto', run: () => window.open(item.src || item.url, '_blank', 'noopener') } : undefined);
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/minori.js
try {
// Better Kiwi web - tutela dei minori: chi indica meno di 18 anni chatta, ma non manda e non apre
// foto, audio, video, file, videochiamate e inviti su altre app. Vale nei due sensi: nemmeno chi e' maggiorenne
// puo' mandargliene, e quelli che arrivano da chi ha indicato meno di 18 anni restano chiusi.
// Chi non ha indicato l'eta' deve dichiarare di avere almeno 18 anni prima del primo file da mandare o da aprire.
// Limite: conta l'eta' dichiarata, e solo dentro Better Kiwi. Gli altri client e i siti esterni non dipendono da noi.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-minori', (kiwi) => {
  'use strict';
  const { state } = kiwi;
  const ADULT = 18;
  const WHAT = 'foto, audio, video, file e videochiamate';
  const under = (age) => Number(age) > 0 && Number(age) < ADULT;
  const Vue = kiwi.Vue;
  const said = Vue.observable({ n: 0 }); // cambia a ogni risposta: le schede gia' in chat si aggiornano
  // 'io' ha meno di 18 anni, 'chiedi' non l'ha ancora detto, '' puo' condividere
  const self = () => {
    if (said.n < 0) return '';
    if (BK.age()) return under(BK.age()) ? 'io' : '';
    return BK.adult() === 'si' ? '' : BK.adult() === 'no' ? 'io' : 'chiedi';
  };
  const theirs = (n, nick) => !!n && !!nick && String(nick).toLowerCase() !== String(n.nick).toLowerCase() && under(BK.ageOf(n, nick));
  // perche' qui non si condivide: 'io', 'altro', 'chiedi' oppure ''
  const stopped = (n, nick) => (self() === 'io' ? 'io' : theirs(n, nick) ? 'altro' : self());
  const inChat = (b) => (b ? stopped(b.getNetwork(), b.isQuery() ? b.name : '') : self());

  let asking = null;
  function ask() {
    if (self() !== 'chiedi') return Promise.resolve(!self());
    if (asking) return asking;
    asking = new Promise((resolve) => {
      const d = BK.dialog('Hai almeno 18 anni?', () => done(false));
      const done = (v) => { asking = null; resolve(v); };
      const answer = (v) => {
        BK.setAdult(v);
        said.n += 1;
        d.close(true);
        if (v === 'no') BK.toast(`Va bene: puoi chattare, ma ${WHAT} non sono disponibili.`);
        done(v === 'si');
      };
      const el = (tag, cls, text, run) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; if (run) { e.type = 'button'; e.onclick = run; } return e; };
      const no = el('button', 'bk-second bk-under', 'No, ho meno di 18 anni', () => answer('no'));
      d.card.append(
        el('p', '', 'All\'ingresso non hai indicato l\'età. Foto, audio, video, file e videochiamate sono riservati a chi ha almeno 18 anni.'),
        el('p', '', 'Rispondendo sì lo dichiari sotto la tua responsabilità.'),
        el('button', 'bk-go', 'Sì, dichiaro di avere almeno 18 anni', () => answer('si')), no,
        el('p', 'bk-hint', 'Serve a tutelare chi è minorenne. La risposta resta in questo browser.'),
      );
      no.focus();
    });
    return asking;
  }
  // true, con un avviso, se in questa chat non si puo' mandare niente
  let next = null; // cosa rifare dopo un si'
  function refuse(b) {
    const why = inChat(b);
    const again = next;
    if (why === 'chiedi') {
      ask().then((yes) => { if (yes && again) again(); });
      return true;
    }
    if (why) BK.toast(why === 'io' ? `Hai indicato meno di 18 anni: puoi chattare, ma ${WHAT} non sono disponibili.` : `${b.name} ha indicato meno di 18 anni: ${WHAT} non si possono mandare.`);
    return !!why;
  }
  // run() puo' fermarsi per chiedere l'eta': dopo un si' riparte da solo
  function guard(run) {
    next = run;
    try { return run(); } finally { next = null; }
  }
  BK.minors = { stopped, refuse, ask, guard };

  // link scritti o incollati a mano
  const FILE = /\.(?:jpe?g|png|gifv?|webp|avif|heic|bmp|mp4|m4v|mov|webm|mkv|avi|mp3|m4a|ogg|opus|wav|pdf|txt|docx?|zip|rar|7z)(?:[?#]|$)/i;
  BK.minors.link = (url) => FILE.test(url) || !!BK.linkKind(url);
  const carries = (text) => (String(text).match(/https?:\/\/[^\s<>"']+/gi) || []).some(BK.minors.link) || !!BK.linkIn(text);
  BK.minors.carries = carries;
  function stopLink(cmd, ev, b) {
    next = () => state.$emit('input.raw', `/${cmd} ${ev.params}`);
    try { return refuse(b); } finally { next = null; }
  }
  for (const cmd of ['msg', 'query', 'action', 'me', 'notice']) {
    kiwi.on('input.command.' + cmd, (ev) => {
      if (ev.handled || !carries(ev.raw || ev.params || '')) return;
      const n = state.getActiveNetwork();
      const to = cmd === 'me' || cmd === 'action' ? null : String(ev.params || '').split(' ')[0];
      const b = (to && n && state.getBufferByName(n.id, to)) || state.getActiveBuffer();
      if (stopLink(cmd, ev, b)) ev.handled = true;
    });
  }
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/receipts.js
try {
// Better Kiwi web - che fine fanno le foto, gli audio e i file mandati in privato: arrivati, visti, scartati, scaduti.
// Tra due Better Kiwi lo dice chi riceve, con un TAGMSG invisibile: codice del messaggio e stato.
// Con gli altri programmi si puo' capire solo per i file a tempo breve: chi li apre li cancella dal sito.
// Vale da tutte e due le parti, come "sta scrivendo": chi lo spegne non manda conferme e non le vede.
// Una segnalazione non si dice MAI a chi ha mandato il file: vede quello che vedeva prima.
/* global kiwi, BK, BKOnce, KBLC */
kiwi.plugin('better-kiwi-conferme', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const { idOf, find, tagsOn } = BK.msg;
  const TAG = '+betterkiwiirc.github.io/foto';
  const KEY = 'conferme_v1'; // { on, told }
  const NOTE = 'bk/foto'; // sul messaggio: { a: arrivato, v: visto, d: scartato, g: sparito dal sito, c: ultimo controllo, n: respinto dal server } (orari)
  const HOUR = 3600000;
  const MIN = 60000;
  const low = (s) => String(s || '').toLowerCase();
  const saved = Object.assign({ on: true, told: 0 }, BK.read(KEY));
  const box = Vue.observable({ on: saved.on, n: 0, now: Date.now() });
  setInterval(() => { box.now = Date.now(); }, 30000);
  const keep = () => BK.write(KEY, { on: box.on, told: saved.told });
  const mine = (b, m) => low(m.nick) === low(b.getNetwork().nick);
  const noteOf = (m) => (m.tags && m.tags[NOTE]) || {};
  function note(b, m, change) {
    const next = Object.assign({}, noteOf(m), change);
    Object.keys(next).forEach((k) => { if (!next[k]) delete next[k]; });
    m.tags = Object.assign({}, m.tags, { [NOTE]: next });
    box.n += 1;
    state.$emit('bk.extra', b, m); // client.js lo conserva con la chat
  }

  // ================================================================ chi riceve
  const hush = new Map();
  kiwi.on('irc.raw.401', (cmd, ev) => { // chi ha mandato la foto e' uscito: niente riga rossa in chat
    const nick = low((ev.params || [])[1]);
    if (Date.now() - hush.get(nick) < 3000) ev.handled = true;
    hush.delete(nick);
  });
  const line = []; // un comando ogni tanto: il server espelle chi ne manda troppi insieme
  let timer = null;
  function next() {
    const f = line.shift();
    if (f) f();
    timer = line.length ? setTimeout(next, 700) : null;
  }
  const may = (b, m) => box.on && b.isQuery() && !mine(b, m) && !!idOf(m) && b.getNetwork().state === 'connected' && tagsOn(b.getNetwork())
    && Date.now() - m.time < 24 * HOUR && !BK.isBlocked(m.nick) && !BK.passed(b) && !BK.minors.stopped(b.getNetwork(), m.nick);
  function tell(b, m, word) {
    line.push(() => {
      if (!may(b, m)) return;
      hush.set(low(b.name), Date.now());
      b.getNetwork().ircClient.tagmsg(b.name, { '+reply': idOf(m), [TAG]: word });
    });
    if (!timer) next();
  }
  function arrived(b, m) {
    if (!may(b, m) || line.length > 4) return; // una raffica: bastano le prime
    tell(b, m, 'arrivata');
  }
  function seen(b, m) {
    if (!may(b, m) || noteOf(m).v) return;
    note(b, m, { v: Date.now() });
    tell(b, m, 'vista');
    if (saved.told) return;
    saved.told = 1;
    keep();
    BK.toast('Chi te l\'ha mandata sa che l\'hai aperta. Vale anche per le tue: vedi se le aprono.', false, { label: 'Spegni', run: () => set(false) });
  }
  const dropped = (b, m) => { if (may(b, m)) tell(b, m, 'scartata'); };
  const back = (b, m) => { if (may(b, m)) tell(b, m, 'ripresa'); };

  // ================================================================ chi ha mandato
  kiwi.on('irc.tagmsg', (ev, n) => {
    const word = (ev.tags || {})[TAG];
    if (!word || !box.on || !ev.nick || low(ev.target) !== low(n.nick) || low(ev.nick) === low(n.nick) || BK.isBlocked(ev.nick)) return;
    const b = state.getBufferByName(n.id, ev.nick);
    const m = b && b.isQuery() && find(b, ev.tags['+reply']);
    if (!m || !mine(b, m) || !m.bodyTemplateProps || !m.bodyTemplateProps.item) return;
    const was = noteOf(m);
    const now = Date.now();
    if (word === 'arrivata') note(b, m, { a: was.a || now });
    else if (word === 'vista') note(b, m, { v: was.v || now });
    else if (word === 'scartata') {
      if (!was.d) note(b, m, { d: now });
      // "cancellata dal sito" lo si scrive solo dopo averlo controllato da qui
      const { item } = m.bodyTemplateProps;
      if (brief(item)) check({ b, m, item });
    }
    else if (word === 'ripresa') note(b, m, { d: 0 });
  });

  // Chi usa un altro programma non manda conferme: per i file a tempo breve si guarda sul sito se la pagina v/ ha lasciato
  // il segno di apertura e se il file c'e' ancora (si cancella alla chiusura, anche minuti dopo).
  const brief = (item) => item.kind === 'once' && item.once.life !== 'h';
  const watched = new Set(); // { b, m, item } dei propri messaggi sullo schermo
  const waits = (x) => {
    const s = noteOf(x.m);
    return box.on && !s.g && !s.n && BKOnce.stateOf(x.item.once) !== 'ritirata' && Date.now() - x.m.time < 24 * HOUR;
  };
  async function check(x) {
    if (!waits(x)) return;
    x.at = Date.now();
    try {
      if (!noteOf(x.m).v) {
        const v = await BKOnce.signed(x.item.once).catch(() => 0);
        if (v && waits(x) && !noteOf(x.m).v) note(x.b, x.m, { v: Math.max(v, x.m.time) });
      }
      const there = await BKOnce.there(x.item.once);
      if (waits(x)) note(x.b, x.m, there ? { c: Date.now() } : { g: Date.now() });
    } catch (e) { /* sito fermo: non si sa niente, si riprova */ }
  }
  setInterval(() => { // al massimo una domanda al sito ogni 15 secondi
    if (document.hidden) return;
    const now = Date.now();
    const due = [...watched].filter((x) => {
      const age = now - x.m.time;
      return waits(x) && age > 30000 && now - Math.max(x.at || 0, noteOf(x.m).c || 0) > (noteOf(x.m).a || age > 10 * MIN ? 5 * MIN : MIN);
    }).sort((x, y) => (x.at || 0) - (y.at || 0))[0];
    if (due) check(due);
  }, 15000);
  // l'altra persona scrive: forse sta commentando la foto. Si guarda subito, non al prossimo giro
  kiwi.on('message.new', ({ buffer: b, message: m }) => {
    if (!b || !b.isQuery() || mine(b, m) || !['privmsg', 'action'].includes(m.type)) return;
    const x = [...watched].filter((w) => w.b === b && waits(w) && !noteOf(w.m).v && Date.now() - (w.at || 0) > 20000).pop();
    if (x) { x.at = Date.now(); setTimeout(() => check(x), 1500); }
  });
  function follow(b, m, item) {
    if (!b.isQuery() || !brief(item)) return () => {};
    const x = { b, m, item };
    watched.add(x);
    return () => watched.delete(x);
  }

  const clock = (t) => {
    const d = new Date(t);
    const day = d.toDateString() === new Date().toDateString() ? '' : ' del ' + d.toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' });
    return 'alle ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) + day;
  };
  const WORDS = { // visto, scartato, senza aprirlo, non ancora
    image: ['Visualizzata', 'scartata', 'aprirla', 'aperta', 'Scaduta'],
    audio: ['Ascoltata', 'scartata', 'ascoltarla', 'ascoltata', 'Scaduta'],
    video: ['Visualizzato', 'scartato', 'aprirlo', 'aperto', 'Scaduto'],
    file: ['Scaricato', 'scartato', 'aprirlo', 'scaricato', 'Scaduto'],
  };
  // null se non si sa niente
  function fate(b, m, item) {
    if (!b.isQuery() || box.n < 0) return null;
    const s = noteOf(m);
    if (s.n) return { icon: 'fa-exclamation-circle', done: true, text: 'Non è arrivat' + ((item.kind === 'once' ? item.once.kind : item.kind) in { image: 1, page: 1 } ? 'a' : 'o') };
    if (!box.on) return null;
    const kind = item.kind === 'once' ? item.once.kind : item.kind === 'page' ? 'image' : item.kind;
    const w = WORDS[kind];
    if (!w) return null;
    const off = s.g ? 'cancellata dal sito' : ''; // solo foto e audio a tempo breve
    if (s.d) return { icon: 'fa-trash-o', done: true, text: (s.v ? `${w[0]} ${clock(s.v)}, poi ${w[1]}` : `${w[1][0].toUpperCase() + w[1].slice(1)} senza ${w[2]}`) + (off && ' e ' + off) };
    if (s.v) return { icon: 'fa-eye', done: true, text: `${w[0]} ${clock(s.v)}` + (off && ', poi ' + off) };
    if (s.g) return { icon: 'fa-eye', done: true, text: `Già ${w[3]} e ${off}` };
    if (!s.a && !s.c) return null;
    const hours = brief(item) ? 24 : KBLC.sanitizeSettings(BK.read(KBLC.KEYS.SETTINGS)).uploadHours;
    if (hours && box.now - m.time > hours * HOUR) return { icon: 'fa-clock-o', done: true, text: `${w[4]}: non risulta ${w[3]}` };
    // ha gia' risposto ma dal suo programma non si sa niente: dire "non aperta" sarebbe falso
    if (!s.a && b.getMessages().some((x) => x.time > m.time && x.type === 'privmsg' && !mine(b, x))) return { icon: 'fa-check', done: false, text: 'Apertura non confermata' };
    return { icon: 'fa-check', done: false, text: (s.a ? 'Non ancora ' : 'Non risulta ancora ') + w[3] }; // senza conferme dell'altro programma non e' una certezza
  }
  function set(on) { box.on = !!on; keep(); }
  const failed = (b, m) => note(b, m, { n: Date.now() });
  BK.receipts = { box, failed, set, arrived, seen, dropped, back, follow, check, fate, gone: (b, m) => { if (!noteOf(m).g) note(b, m, { g: Date.now() }); } };
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/film.js
try {
// Better Kiwi web - video ricevuti. Gli iPhone registrano in HEVC, che molti browser non leggono: in quel caso il
// video si converte qui, nel dispositivo di chi guarda (bk/lib/video.js, caricato solo se serve). Se non ci si riesce
// resta sempre un modo per scaricarlo o aprirlo altrove.
/* global kiwi, BK, KBLC, BKOnce */
kiwi.plugin('better-kiwi-video', (kiwi) => {
  'use strict';
  const { Vue } = kiwi;
  const jobs = new Map(); // indirizzo -> stato: Kiwi rifa' spesso l'elenco dei messaggi, il lavoro fatto non si perde
  const CODEC = 'Questo browser non legge il formato del video, di solito quello degli iPhone.';

  function jobOf(src) {
    if (!jobs.has(src)) jobs.set(src, Vue.observable({ step: '', src: '', pct: 0, error: '', tries: 0, blob: null, urls: [] }));
    return jobs.get(src);
  }
  const local = (j, blob) => { const u = URL.createObjectURL(blob); j.urls.push(u); return u; };
  BK.forgetVideo = (src) => {
    const j = jobs.get(src);
    if (j) j.urls.forEach((u) => URL.revokeObjectURL(u));
    jobs.delete(src);
  };

  // .mov e .mp4 sono lo stesso contenitore, ma alcuni browser rifiutano il nome "video/quicktime"
  async function named(blob) {
    const h = String.fromCharCode(...new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
    return h.slice(4, 8) === 'ftyp' ? new Blob([blob], { type: 'video/mp4' }) : blob;
  }
  async function convert(j, blob) {
    j.step = 'converto';
    j.pct = 0;
    const { convert: run } = await import(new URL('bk/lib/video.js', document.baseURI).href);
    const out = await run(blob, { onProgress: (p) => { j.pct = Math.round(p * 100); } });
    j.src = local(j, out.blob);
    j.step = 'ok';
  }

  async function start(item, j) {
    j.error = '';
    j.tries = 0;
    if (!item.read) { j.src = item.src; j.step = 'ok'; return; } // SimosNap: si puo' mostrare senza passare da nessuno
    j.step = 'carico';
    try {
      j.blob = Object.freeze(await named((await BK.loadFile(item.src)).blob));
      j.src = local(j, j.blob);
      j.step = 'ok';
      j.tries = 1;
    } catch (e) { j.step = 'ko'; j.error = BK.why(e); }
  }
  // Il browser non lo legge: prima il file vero (SimosNap non si legge da un altro sito: tramite cors.dev), poi la conversione.
  async function next(item, j) {
    if (j.step !== 'ok') return;
    j.src = '';
    const n = ++j.tries;
    try {
      if (!j.blob) {
        j.step = 'carico';
        j.pct = 0;
        j.blob = Object.freeze(await named(await BK.borrow(item.src, (p) => { j.pct = Math.round(p * 100); })));
      }
      if (n === 1) { j.src = local(j, j.blob); j.step = 'ok'; return; }
      if (n > 2) throw new Error('nemmeno la copia si legge');
      await convert(j, j.blob);
    } catch (e) {
      j.step = 'ko';
      j.error = CODEC + (j.blob ? ' Non sono riuscito nemmeno a convertirlo.' : '');
    }
  }
  async function fromDisk(j, file) {
    j.blob = Object.freeze(await named(file));
    j.src = local(j, j.blob);
    j.tries = 1;
    j.step = 'ok';
  }

  // Salva il video ricevuto; se la pagina non puo' leggerlo lo apre in un'altra scheda.
  BK.saveVideo = async (item, name) => {
    const j = jobs.get(item.src);
    const blob = (j && j.blob) || (item.read ? (await BK.loadFile(item.src)).blob : await BK.borrow(item.src).catch(() => null));
    if (blob) return BK.saveBlob(blob, name);
    window.open(item.src, '_blank', 'noopener');
    BK.toast('Si apre in un\'altra scheda: da lì premi Ctrl+S (Cmd+S su Mac) per salvarlo.');
    return true;
  };

  BK.Film = {
    props: ['item', 'name', 'own'],
    template: `<div class="bk-film">
      <video v-if="j.step === 'ok'" :key="j.src" :src="j.src" controls playsinline preload="metadata" @loadedmetadata="look" @error="bad" @play="$emit('seen')"></video>
      <p v-else-if="j.step === 'converto'" class="bk-film-note" role="status">Il browser non legge questo formato: preparo una copia che si vede. {{ j.pct }}%<progress max="100" :value="j.pct"></progress></p>
      <button v-else-if="j.step !== 'ko'" type="button" class="bk-pill" :disabled="j.step === 'carico'" @click="open"><i class="fa fa-play" aria-hidden="true"></i> {{ j.step === 'carico' ? 'Carico…' + (j.pct ? ' ' + j.pct + '%' : '') : 'Guarda il video' }}</button>
      <template v-else><p class="bk-film-note">{{ j.error }}</p>
        <div v-if="j.blob || !item.read" class="bk-film-do">
          <button v-if="j.blob" type="button" class="bk-pill" @click="save"><i class="fa fa-download" aria-hidden="true"></i> Scarica il video</button>
          <template v-else><a class="bk-pill" :href="item.src" target="_blank" rel="noopener noreferrer" @click="$emit('seen')"><i class="fa fa-external-link" aria-hidden="true"></i> Apri il video</a>
            <p class="bk-film-note">Per scaricarlo: tasto destro su "Apri il video" (sul telefono tieni premuto), poi salva il link. Si vede con VLC, oppure qui:</p>
            <button type="button" class="bk-pill" @click="$refs.file.click()"><i class="fa fa-folder-open" aria-hidden="true"></i> Scegli il video scaricato</button>
            <input ref="file" type="file" accept="video/*,.mov,.mp4,.m4v" hidden @change="disk"></template></div>
        <button v-else type="button" class="bk-pill" @click="open"><i class="fa fa-refresh" aria-hidden="true"></i> Riprova</button></template>
      <button v-if="!own && j.step !== 'ko'" type="button" class="bk-link" :disabled="saving" @click="save">{{ saving ? 'Scarico…' : 'Scarica il video' }}</button></div>`,
    data: () => ({ saving: false }),
    computed: { j() { return jobOf(this.item.src); } },
    methods: {
      open() { start(this.item, this.j); },
      bad() { next(this.item, this.j); },
      look(e) { if (!e.target.videoWidth) this.bad(); }, // Chrome senza HEVC fa partire il solo audio, senza dare errore
      disk(e) { const f = e.target.files[0]; if (f) fromDisk(this.j, f); },
      async save() { // sempre il file di partenza, anche se qui non si vede
        this.saving = true;
        try {
          await BK.saveVideo(this.item, this.name);
          this.$emit('seen');
        } catch (e) { BK.toast('Video non scaricato: ' + BK.why(e) + '.'); }
        this.saving = false;
      },
    },
  };
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/media.js
try {
// Better Kiwi web - foto, audio, video e file per tutti, anche senza nick registrato.
// Caricamento: server Blossom gratuiti (protocollo aperto, https://github.com/hzrd149/blossom).
// Non vogliono un account: ogni invio e' firmato con una chiave usa e getta, che poi serve a cancellarlo.
// In chat i file si aprono sul posto: lettore audio, foto, video, scarica.
/* global kiwi, BK, KBLC, BKOnce */
kiwi.plugin('better-kiwi-media', (kiwi) => {
  'use strict';
  const state = kiwi.state;
  const conf = state.settings.betterKiwi || {};
  const HOSTS = conf.blossom || ['nostr.download', 'blossom.primal.net'];
  const KNOWN = HOSTS.concat('24242.io'); // siti da cui i file si aprono in chat
  const MAX = 20e6;
  const SENT = 'sent_v1';
  const HOUR = 3600000;
  const lib = (f) => import(new URL('bk/lib/' + f, document.baseURI).href);

  // ================================================================ caricamento e cancellazione
  const { sha, hex, permit } = BKOnce;
  function put(host, blob, type, auth, onProgress) {
    return new Promise((done, fail) => {
      const x = new XMLHttpRequest();
      x.open('PUT', `https://${host}/upload`);
      x.timeout = 180000;
      x.setRequestHeader('Authorization', auth);
      x.setRequestHeader('Content-Type', type);
      if (onProgress) x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round(100 * e.loaded / e.total)); };
      x.onload = () => (x.status >= 200 && x.status < 300 ? done() : fail(new Error(host + ' ha risposto ' + x.status)));
      x.onerror = () => fail(new Error(host + ' non è raggiungibile'));
      x.ontimeout = () => fail(new Error(host + ' è troppo lento'));
      x.send(blob);
    });
  }
  const sent = () => (Array.isArray(BK.read(SENT)) ? BK.read(SENT) : []);
  // Restituisce { url, expires }. hours: dopo quanto cancellarlo (0 = mai).
  async function upload(blob, { ext, hours, onProgress }) {
    if (blob.size > MAX) throw new Error('il file supera i 20 MB');
    const type = (blob.type || 'application/octet-stream').split(';')[0];
    const hash = await sha(await blob.arrayBuffer());
    let last = null;
    for (const host of HOSTS) {
      const key = hex(crypto.getRandomValues(new Uint8Array(32)));
      try {
        await put(host, blob, type, await permit('upload', hash, key), onProgress);
        const expires = hours ? Date.now() + hours * HOUR : 0;
        if (expires) BK.write(SENT, sent().concat({ host, hash, key, expires }).slice(-300));
        return { url: `https://${host}/${hash}.${ext}`, expires };
      } catch (e) {
        last = e;
      }
    }
    throw last;
  }
  // foto, audio, video e documenti cifrati, con un link corto (vedi once.js). Se nessuno li apre, dopo un giorno (o alla scadenza) li cancella chi li ha mandati.
  async function once(blob, { kind, life, hours, onProgress }) {
    let f = await BKOnce.seal(blob, kind, life);
    if (f.body.size > MAX + 1000) throw new Error('il file supera i 20 MB');
    try {
      await put(f.host, f.body, f.body.type, await permit('upload', f.hash, f.key), onProgress);
    } catch (e) {
      if (life === 'h') throw e; // chi chiama passa da solo agli altri siti
      if (!(await BK.agreePlain(kind))) throw new Error('il sito dei file cifrati non risponde: riprova più tardi');
      f = await BKOnce.seal(blob, kind, life, true);
      try {
        await put(f.host, f.body, f.body.type, await permit('upload', f.hash, f.key), onProgress);
      } catch (x) {
        throw new Error(x.message + '. Non risponde nemmeno il sito di riserva: riprova più tardi');
      }
    }
    const expires = life === 'h' && !hours ? 0 : Date.now() + (life === 'h' ? hours : 24) * HOUR; // 0 = resta finche' non la si cancella
    if (expires) BK.write(SENT, sent().concat({ host: f.host, hash: f.hash, key: f.key, expires }).slice(-300));
    return { url: f.url, expires: life === 'h' ? expires : 1 }; // a tempo: ogni invio ha il suo file
  }
  let cleaning = false;
  async function clean(everything) {
    if (cleaning) return;
    cleaning = true;
    try {
      const now = Date.now();
      const due = sent().filter((r) => everything || r.expires <= now);
      const gone = await Promise.all(due.map(async (r) => {
        try {
          const a = await permit('delete', r.hash, r.key);
          const res = await fetch(`https://${r.host}/${r.hash}`, { method: 'DELETE', headers: { Authorization: a }, credentials: 'omit', keepalive: true });
          return res.ok || res.status === 404 || now - r.expires > 30 * 24 * HOUR;
        } catch (e) {
          return false; // si riprova piu' tardi
        }
      }));
      const done = new Set(due.filter((r, i) => gone[i]).map((r) => r.key));
      if (done.size) BK.write(SENT, sent().filter((r) => !done.has(r.key)));
    } finally {
      cleaning = false;
    }
  }
  setTimeout(clean, 8000);
  setInterval(clean, 5 * 60000);
  BK.host = { upload, once, clean, count: () => sent().length, hosts: HOSTS };

  // Il microfono registra in formati diversi da browser a browser: l'MP3 si sente ovunque.
  async function toMp3(blob) {
    const A = window.AudioContext || window.webkitAudioContext;
    const c = new A();
    let raw;
    try { raw = await c.decodeAudioData(await blob.arrayBuffer()); } finally { c.close(); }
    const RATE = 24000;
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(raw.duration * RATE)), RATE);
    const src = off.createBufferSource();
    src.buffer = raw;
    src.connect(off.destination);
    src.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    const { Mp3Encoder } = await lib('lame.js');
    const enc = new Mp3Encoder(1, RATE, 48);
    const out = [];
    for (let i = 0; i < pcm.length; i += 1152 * 40) {
      const part = pcm.subarray(i, i + 1152 * 40);
      const ints = new Int16Array(part.length);
      for (let j = 0; j < part.length; j++) ints[j] = Math.max(-1, Math.min(1, part[j])) * 32767;
      out.push(enc.encodeBuffer(ints));
      await new Promise((r) => setTimeout(r, 0)); // la chat resta fluida
    }
    out.push(enc.flush());
    return new Blob(out, { type: 'audio/mpeg' });
  }
  BK.toMp3 = toMp3;

  // ================================================================ cosa c'e' in un link
  const CALLS = /^(?:(?:www\.)?sylaps\.com|meet\.ffmuc\.net)$/i;
  const CHATS = /^(?:t\.me|teams\.live\.com|teams\.microsoft\.com)$/i;
  // programmi, script e pagine: chi riceve non trova ne' il pulsante ne' il link
  const RISKY = /^(?:exe|msi|msix|bat|cmd|com|scr|pif|cpl|ps1|vbs?|vbe|jse?|wsf|wsh|hta|jar|apk|xapk|ipa|app|dmg|pkg|deb|rpm|appimage|sh|run|lnk|url|reg|dll|iso|img|vhdx?|html?|xhtml|svg|docm|xlsm|pptm)$/i;
  function what(url) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    if (u.protocol !== 'https:' || u.pathname.length < 2) return null;
    const o = BKOnce.parse(u.href);
    if (o) return o.life === 'h' ? { kind: o.kind, url: u.href, src: u.href, once: o, read: true, ext: { image: 'jpg', audio: 'mp3', video: 'mp4', file: '' }[o.kind], name: '' } : { kind: 'once', url: u.href, once: o };
    const d = BKOnce.door(u.href);
    if (d) return d.app ? { kind: 'chat', url: d.url, app: d.app } : { kind: 'call', url: d.url };
    const host = u.hostname.toLowerCase();
    if (CALLS.test(host)) return { kind: 'call', url: u.href };
    if (CHATS.test(host)) return { kind: 'chat', url: u.href, app: host === 't.me' ? 'Telegram' : 'Teams' };
    if (/^(?:www\.)?ibb\.co$/.test(host)) return { kind: 'page', url: u.href };
    const m = KBLC.mediaUrl(url);
    const ours = KNOWN.includes(host) && /^\/[0-9a-f]{64}\.[a-z0-9]{1,8}$/i.test(u.pathname);
    if (!m && !ours && !/^i\.(?:ibb\.co|postimg\.cc)$/.test(host)) return null;
    const src = m ? m.direct : u.href;
    const ext = KBLC.extOf(m ? m.name : u.pathname);
    const cat = KBLC.categoryOf(ext);
    const kind = { immagine: 'image', audio: 'audio', video: 'video' }[cat] || 'file';
    return { kind, risky: RISKY.test(ext), url: m ? m.viewer : u.href, src, ext, name: m ? m.name : '', read: !m };
  }
  BK.linkKind = (url) => (what(url) || {}).kind || '';
  BK.linkIn = (text) => BK.linkKind(firstLink(String(text)));
  const BARE = /(^|[\s(])((?:betterkiwi\.it\/v|betterkiwiirc\.github\.io\/betterkiwiirc\/v|filebin\.net|(?:www\.)?sylaps\.com|meet\.ffmuc\.net|t\.me|teams\.live\.com|teams\.microsoft\.com|(?:i\.)?ibb\.co|i\.postimg\.cc|nostr\.download|blossom\.primal\.net|24242\.io)\/[^\s<>"']+)/i;
  const LINK = /https:\/\/[^\s<>"']+/i;
  function firstLink(text) {
    const m = LINK.exec(text);
    if (m) return m[0].replace(/[.,;:!?)]+$/, '');
    const b = BARE.exec(text);
    if (b) return 'https://' + b[2].replace(/[.,;:!?)]+$/, '');
    // "Foto su ibb, codice: XXXX" dell'addon: la pagina di ImgBB non si legge ne' si incornicia da un altro sito
    const sure = /\bFoto su ibb, codice: ([A-Za-z0-9]{4,20})\b/.exec(text); // frase esatta: vale anche un codice senza cifre
    if (sure) return 'https://ibb.co/' + sure[1];
    const c = KBLC.IMG_CODE_RE.exec(text);
    KBLC.IMG_CODE_RE.lastIndex = 0;
    return (c && KBLC.codeToUrl(c[1], c[2].replace(/[.,;:!?]+$/, ''))) || '';
  }
  // Chi non e' registrato manda i link senza https:// (altrimenti vengono respinti): qui restano cliccabili.
  // Se sotto c'e' gia' il lettore o la foto, l'indirizzo lungo diventa "apri".
  kiwi.on('message.blocks', (ev) => {
    for (let i = 0; i < ev.blocks.length; i++) {
      const b = ev.blocks[i];
      const m = (b.type && b.type !== 'text') || typeof b.content !== 'string' ? null : BARE.exec(b.content);
      if (!m) continue;
      const at = m.index + m[1].length;
      const link = m[2].replace(/[.,;:!?)]+$/, '');
      const part = (content, extra) => Object.assign({}, b, { content, containsContent: !!content }, extra);
      ev.blocks.splice(i, 1, part(b.content.slice(0, at)), part(link, { type: 'url', meta: { url: 'https://' + link } }), part(b.content.slice(at + link.length)));
      i += 1;
    }
    if (!ev.message.bodyTemplate) return;
    const { shut } = ev.message.bodyTemplateProps || {};
    if (shut && shut()) { // tutela dei minori: resta il testo, non l'indirizzo
      for (const b of ev.blocks) if (b.type === 'url' && b.meta && BK.minors.link(b.meta.url)) Object.assign(b, { type: 'text', content: '', containsContent: false, meta: {} });
      return;
    }
    // file di SimosNap: stesse parole dei nostri, e niente indirizzo, perche' sotto c'e' gia' tutto
    const up = ev.blocks.find((b) => b.type === 'url' && b.meta && KBLC.mediaUrl(b.meta.url));
    if (up) {
      const w = what(up.meta.url);
      const name = { image: 'Foto:', audio: 'Nota audio:' }[w.kind] || `File ${w.name}:`;
      for (const b of ev.blocks) if (typeof b.content === 'string' && b !== up) b.content = b.content.replace(/^\s*uploaded file:(?: \S+)?\s*$/i, name);
      Object.assign(up, { type: 'text', content: '', containsContent: false, meta: {} });
    }
    // sotto c'e' gia' il pulsante che la apre
    for (const b of ev.blocks) if (typeof b.content === 'string') b.content = b.content.replace(/ - per vederla scrivi nel browser ibb\.co\/ seguito dal codice/, '');
    for (const b of ev.blocks) {
      const w = b.type === 'url' && b.meta ? what(b.meta.url) : null;
      if (w && (w.once || w.risky || w.kind === 'call' || w.kind === 'chat')) Object.assign(b, { type: 'text', content: '', containsContent: false, meta: {} }); // si apre solo dal pulsante
      else if (w) b.content = 'apri';
    }
  });

  // ================================================================ lettura dei file
  const cache = new Map(); // indirizzo -> Promise({ blob, local })
  function load(src) {
    if (!cache.has(src)) {
      const p = (async () => {
        const o = BKOnce.parse(src);
        if (o) {
          const { blob } = await BKOnce.read(o);
          return { blob, local: URL.createObjectURL(blob) };
        }
        const r = await fetch(src, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout ? AbortSignal.timeout(180000) : undefined });
        if (r.status === 404 || r.status === 410) throw new Error('non è più disponibile');
        if (!r.ok) throw new Error('il sito ha risposto ' + r.status);
        const blob = await r.blob();
        return { blob, local: URL.createObjectURL(blob) };
      })();
      cache.set(src, p);
      p.catch(() => cache.delete(src));
      if (cache.size > 40) {
        const [k, old] = cache.entries().next().value;
        cache.delete(k);
        old.then((o) => URL.revokeObjectURL(o.local), () => {});
      }
    } else { // appena usato: e' l'ultimo da buttare
      const p = cache.get(src);
      cache.delete(src);
      cache.set(src, p);
    }
    return cache.get(src);
  }
  // Le pagine ibb.co non si leggono da un altro sito. Microlink (gratuito, senza chiave) dice qual e' la foto;
  // la foto poi arriva da ImgBB. Poche richieste al giorno per connessione: solo quando si tocca il pulsante.
  // Finite quelle resta la miniatura: ImgBB la serve a partire dal solo codice, con qualunque nome di file.
  function smallOf(page) {
    const m = /^\/([A-Za-z0-9]{4,20})\/?$/.exec(new URL(page).pathname);
    return m && Object.assign(what(`https://i.ibb.co/${m[1]}/foto.jpg`), { small: page });
  }
  async function photoOf(page, quiet) { // quiet: da sola, senza consumare le poche richieste a Microlink
    const key = 'bk:ibb:' + page;
    let src = null;
    try { src = sessionStorage.getItem(key); } catch (e) { /* niente memoria */ }
    if (!src) {
      const ok = (u) => (/^https:\/\/i\.ibb\.co\/[^\s"'<>]+$/.test(u || '') ? u : '');
      // ImgBB dice qual e' la foto (oembed.json), ma non alle pagine di altri siti: cors.dev fa da tramite
      // (forma ?url=: con l'indirizzo dopo la barra i browser ricevevano 400, provato il 23/12/2026).
      const o = await fetch('https://proxy.cors.dev/?url=' + encodeURIComponent(page.replace(/\/+$/, '') + '/oembed.json'), { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
      src = ok(o && o.url);
      // di riserva Microlink, che gratis risponde 5 volte al giorno
      if (!src && quiet) throw new Error('foto non trovata');
      const j = src ? null : await fetch('https://api.microlink.io/?filter=image&url=' + encodeURIComponent(page), { credentials: 'omit', referrerPolicy: 'no-referrer' })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
      src = src || ok(j && j.data && j.data.image && j.data.image.url);
      if (!src) {
        const small = smallOf(page);
        if (small) return small;
        throw new Error('foto non trovata: aprila su ImgBB');
      }
      try { sessionStorage.setItem(key, src); } catch (e) { /* niente memoria */ }
    }
    return what(src);
  }
  const why = (e) => (e instanceof TypeError ? 'sito non raggiungibile' : /^(?:Timeout|Abort)Error$/.test(e.name) ? 'il sito è troppo lento, riprova' : e.message);
  BK.why = why;
  BK.loadFile = load;
  const noGif = () => KBLC.sanitizeSettings(BK.read(KBLC.KEYS.SETTINGS)).blockExts;
  async function isGif(blob) {
    return BK.detect(new Uint8Array(await blob.slice(0, 64).arrayBuffer())) === 'gif'; // anche webp, png e avif animati
  }
  // gif arrivata in un file cifrato: page.js non puo' leggerla, quindi il blocco parte da qui. Per gli altri siti ci pensa lui.
  function gifCame(b, m) {
    const P = BK.page;
    const n = b.getNetwork();
    if (!P || !n || !P.isFresh(m) || P.friendOf(n.id, m.nick) || !P.autoScopeOk(b) || BK.isBlocked(m.nick)) return;
    P.blockTarget(n, m.nick, { kind: 'file', ext: 'gif', reason: 'ha inviato una gif' });
  }
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  let playing = null;
  // un solo suono alla volta: audio a ore, audio a un ascolto (once.js) e video
  const alone = (who) => window.dispatchEvent(new CustomEvent('bk-suona', { detail: who }));
  window.addEventListener('bk-suona', (e) => {
    if (playing && playing !== e.detail) playing.pause();
    document.querySelectorAll('.bk-film video').forEach((v) => { if (v !== e.detail) v.pause(); });
  });
  document.addEventListener('play', (e) => { if (e.target.closest && e.target.closest('.bk-film')) alone(e.target); }, true);

  const Player = {
    props: ['item', 'secs'],
    template: `<div class="bk-audio">
      <button type="button" class="bk-play" :aria-label="on ? 'Pausa' : 'Ascolta'" :disabled="busy" @click="flip"><i class="fa" :class="busy ? 'fa-spinner fa-spin' : on ? 'fa-pause' : 'fa-play'" aria-hidden="true"></i></button>
      <input type="range" min="0" :max="len || 1" step="0.1" :value="at" aria-label="Posizione" @input="seek(Number($event.target.value))">
      <span class="bk-time">{{ error || time }}</span>
      <button type="button" class="bk-speed" :aria-label="'Velocità ' + speed" @click="faster">{{ speed }}×</button></div>`,
    data() { return { on: false, busy: false, at: 0, len: this.secs || 0, speed: 1, error: '' }; },
    computed: { time() { return mmss(this.on || this.at ? this.at : this.len); } },
    mounted() { if (!this.len && !this.item.read) this.ready(); }, // SimosNap non scrive la durata: si legge dal file
    beforeDestroy() { if (this.a) this.a.pause(); },
    methods: {
      async ready() {
        if (this.a) return;
        const src = this.item.read ? (await load(this.item.src)).local : this.item.src;
        const a = new Audio(src);
        a.onplay = () => { this.on = true; this.$emit('seen'); };
        a.onpause = () => { this.on = false; };
        a.onended = () => { this.on = false; this.at = 0; };
        a.ontimeupdate = () => { if (!a.ended) this.at = a.currentTime; };
        a.ondurationchange = () => { if (Number.isFinite(a.duration)) this.len = a.duration; };
        a.onerror = () => { this.error = 'audio non leggibile'; if (this.a === a) this.a = null; }; // al prossimo tocco si riprova
        this.a = a;
      },
      async flip() {
        this.error = '';
        if (this.on) { this.a.pause(); return; }
        this.busy = true;
        try {
          await this.ready();
          playing = this.a;
          alone(this.a);
          this.a.playbackRate = this.speed;
          await this.a.play();
        } catch (e) {
          if (e.name !== 'AbortError') this.error = why(e);
        }
        this.busy = false;
      },
      async seek(t) {
        this.at = t;
        try { await this.ready(); this.a.currentTime = t; } catch (e) { this.error = why(e); }
      },
      faster() {
        this.speed = { 1: 1.5, 1.5: 2, 2: 1 }[this.speed];
        if (this.a) this.a.playbackRate = this.speed;
      },
    },
  };

  // foto o audio a tempo
  const Once = {
    props: ['item', 'own', 'fate', 'told', 'closed', 'seen', 'report', 'gif'], // fate: che cosa ne ha fatto l'altra persona; told: chi l'ha mandata lo sapra'
    template: `<div class="bk-once-card">
      <template v-if="own">
        <span class="bk-gone"><i v-if="state !== 'ritirata' && !note && fate" class="fa" :class="fate.icon" aria-hidden="true"></i> {{ state === 'ritirata' ? 'Cancellata: non si può più aprire' : note || (fate ? fate.text : 'Mandata') }}</span>
        <button v-if="state !== 'ritirata' && !over && !(fate && fate.done)" type="button" class="bk-link" :disabled="busy" @click="undo">{{ busy ? 'Cancello…' : 'Cancella ora' }}</button></template>
      <template v-else>
        <button v-if="!state && !over" type="button" class="bk-pill" :disabled="busy" @click="open"><i class="fa" :class="item.once.kind === 'audio' ? 'fa-volume-up' : 'fa-eye'" aria-hidden="true"></i> {{ busy ? 'Carico…' : item.once.kind === 'audio' ? 'Ascolta' : 'Apri la foto' }}</button>
        <span v-if="state" class="bk-gone">{{ said }}</span>
        <small v-if="told && !state && !over" class="bk-gone bk-told">Chi l'ha mandata saprà se {{ hear }}.</small>
        <small v-if="note" class="bk-gone">{{ note }}</small><div ref="place"></div>
        <div class="bk-acts"><button v-if="!state && !over && !busy" type="button" class="bk-link" @click="$emit('discard')">Scarta</button>
          <button type="button" class="bk-link" @click="report()">Segnala</button></div></template></div>`,
    data() { return { state: BKOnce.stateOf(this.item.once), busy: !this.own && BKOnce.loading(this.item.once), note: '', over: false }; },
    computed: {
      hear() { return this.item.once.kind === 'audio' ? 'l\'ascolti' : 'la apri'; },
      said() { return { aperta: 'Aperta', tenuta: 'Aperta e tenuta', segnalata: 'Segnalata', scartata: 'Aperta e scartata' }[this.state] || 'Già aperta'; },
    },
    created() { this.off = BKOnce.watch((code, s) => { if (code === this.item.once.code) { this.state = s; this.busy = false; } }); },
    mounted() {
      if (this.$refs.place) BKOnce.adopt(this.item.once, this.$refs.place);
      // la chat si e' ridisegnata mentre caricava: se non arriva niente torna il pulsante
      if (this.busy) this.t = setInterval(() => { if (!BKOnce.loading(this.item.once)) { clearInterval(this.t); this.busy = false; } }, 500);
    },
    beforeDestroy() { this.off(); clearInterval(this.t); },
    methods: {
      async open() {
        this.busy = true;
        this.note = '';
        try {
          await BKOnce.open(this.item.once, {
            into: this.$refs.place,
            // funzioni della scheda, non segnali: se si cambia chat questo componente viene distrutto e i segnali si perdono
            shown: this.seen,
            closed: this.closed,
            fit: (box) => { // il riquadro, non questo componente: la chat puo' essersi ridisegnata nel frattempo
              const list = box.closest('.kiwi-messagelist');
              if (!list) return;
              const below = box.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
              if (below > 0) list.scrollTop += below + 8;
            },
            report: this.report,
            save: (blob, name) => BK.saveBlob(blob, name),
            verify: (blob) => BK.verify('', blob),
            check: async (blob) => { if (!noGif().includes('gif') || !(await isGif(blob))) return ''; this.gif(); return 'gif non mostrata'; },
          });
        } catch (e) {
          this.note = e.message;
          this.over = e.message === BKOnce.GONE;
        }
        this.busy = false;
      },
      async undo() {
        this.busy = true;
        try {
          if (await BKOnce.remove(this.item.once) === 'ok') BKOnce.mark(this.item.once, 'ritirata');
          else { this.note = 'Già aperta o scaduta: sul sito non c\'è più'; this.over = true; this.$emit('lost'); }
        } catch (e) {
          this.note = 'Non cancellata: sito non raggiungibile, riprova';
        }
        this.busy = false;
      },
    },
  };

  // "Scarta" vale per sempre su questo dispositivo: la scelta sta nel messaggio (bk/off) e client.js la conserva.
  // Se il messaggio e' solo la foto o il file sparisce tutto; se c'e' anche altro testo, quello resta.
  // Il messaggio non viene distrutto: esportazione e segnalazioni lo hanno ancora, per chi deve tutelarsi.
  const LABEL = /^(?:foto(?: a [^:]{1,40})?:|foto su ibb, codice: \S+|nota audio(?: [^:(]{1,40})?(?: \([\d:]+\))?:|file .{1,80} \([^)]*\):|uploaded file:(?: \S+)?)?$/i;
  function bare(m) {
    const text = BK.brand.strip(m.message).replace(/ - per vederla scrivi nel browser ibb\.co\/ seguito dal codice.*$/, '');
    return LABEL.test(text.replace(LINK, ' ').replace(BARE, '$1 ').replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim());
  }
  function off(b, m, how) { // how: 'tutto', 'file', 'segnalata' oppure '' per tornare indietro
    m.tags = Object.assign({}, m.tags);
    if (how) m.tags['bk/off'] = how; else delete m.tags['bk/off'];
    m.ignore = how === 'tutto'; // Kiwi non mostra i messaggi ignorati
    b.message_count += 1; // fa rifare l'elenco
    state.$emit('bk.extra', b, m);
  }
  const OFF = { file: 'Scartata', segnalata: 'Segnalata' };
  function discard(b, m, undone) {
    const { item } = m.bodyTemplateProps;
    off(b, m, bare(m) ? 'tutto' : 'file');
    BK.receipts.dropped(b, m);
    // a tempo breve e mai aperta: passato il tempo per ripensarci si toglie anche dal sito
    const wipe = item.kind === 'once' && setTimeout(() => { BKOnce.refuse(item.once).then(() => BK.receipts.dropped(b, m)); }, 5000);
    const kind = item.kind === 'once' ? item.once.kind : item.kind;
    if (BK.page && BK.page.closeCard) BK.page.closeCard([item.src, item.url]);
    BK.toast({ image: 'Foto scartata.', page: 'Foto scartata.', audio: 'Audio scartato.', video: 'Video scartato.' }[kind] || 'File scartato.', false, { label: 'Annulla', run: () => { clearTimeout(wipe); off(b, m, ''); BK.receipts.back(b, m); if (undone) undone(); } });
  }
  // "Scarta" nell'anteprima in un angolo (page.js): vale anche per la foto in chat
  BK.discardUrl = (url, nick) => {
    for (const n of state.networks) {
      const b = state.getBufferByName(n.id, nick);
      const m = b && b.getMessages().slice().reverse().find((x) => x.bodyTemplateProps && x.bodyTemplateProps.item && !x.bodyTemplateProps.own && [x.bodyTemplateProps.item.src, x.bodyTemplateProps.item.url].includes(url));
      if (m) { discard(b, m); return; }
    }
  };

  state.$watch('ui.active_buffer', () => { const b = state.getActiveBuffer(); if (b && b.isQuery() && BK.page && BK.page.closeNick) BK.page.closeNick(b.name); });

  const FILES = ['once', 'image', 'audio', 'video', 'file', 'page'];
  const Card = {
    name: 'card',
    components: { Player, Once, Film: BK.Film },
    props: ['item', 'auto', 'label', 'secs', 'own', 'message', 'buffer', 'inner'],
    template: `<div class="bk-media">
      <div v-if="shut === 'chiedi' && !gone" class="bk-shut"><button type="button" class="bk-pill" @click="adult"><i class="fa fa-lock" aria-hidden="true"></i> Apri: serve avere 18 anni</button>
        <div v-if="!own"><button type="button" class="bk-link" @click="report()">Segnala</button></div></div>
      <div v-else-if="shut && !gone" class="bk-shut"><p class="bk-warn">{{ shut === 'io' ? 'Contenuto non mostrato: hai indicato meno di 18 anni.' : 'Contenuto non mostrato: chi lo ha mandato ha indicato meno di 18 anni.' }}</p>
        <button v-if="!own" type="button" class="bk-link" @click="report()">Segnala</button></div>
      <small v-else-if="gone" class="bk-gone">{{ gone }}</small>
      <card v-else-if="got" :item="got" :auto="true" :label="label" :own="own" :message="message" :buffer="buffer" :inner="true"/>
      <once v-else-if="item.kind === 'once'" :item="item" :own="own" :fate="fate" :told="told" :closed="closed" :seen="seen" :report="report" :gif="gif" @discard="discard" @lost="lost"/>
      <player v-else-if="item.kind === 'audio'" :item="item" :secs="secs" @seen="seen"/>
      <template v-else-if="item.kind === 'image'">
        <button v-if="img" ref="photo" type="button" class="bk-thumb" aria-label="Ingrandisci la foto" @click="big"><img :src="img" alt="Foto" @load="loaded" @error="error = 'foto non più disponibile'; img = ''"></button>
        <button v-else-if="!error" type="button" class="bk-pill" :disabled="busy" @click="show"><i class="fa fa-picture-o" aria-hidden="true"></i> {{ busy ? 'Carico…' : 'Mostra la foto' }}</button>
      </template>
      <template v-else-if="item.kind === 'video'">
        <film :item="item" :name="fileName" :own="own" @seen="seen"/>
      </template>
      <p v-else-if="item.risky" class="bk-warn">File .{{ item.ext }} fermato: può contenere un programma dannoso.</p>
      <button v-else-if="item.kind === 'file'" type="button" class="bk-pill" :disabled="busy" @click="save"><i class="fa fa-download" aria-hidden="true"></i> {{ busy ? 'Scarico…' : (item.read ? 'Scarica' : 'Apri') + (item.ext ? ' .' + item.ext : '') }}</button>
      <template v-else-if="item.kind === 'page'">
        <button type="button" class="bk-pill" :disabled="busy" @click="find"><i class="fa fa-picture-o" aria-hidden="true"></i> {{ busy ? 'Cerco la foto…' : 'Mostra la foto' }}</button>
        <a class="bk-link" :href="item.url" target="_blank" rel="noopener noreferrer">Apri su ImgBB</a></template>
      <template v-else-if="item.kind === 'vroom'"><button v-if="!own" type="button" class="bk-pill" @click="answer"><i class="fa fa-video-camera" aria-hidden="true"></i> Entra nella videochiamata</button></template>
      <a v-else-if="item.kind !== 'link'" class="bk-pill" :href="item.url" target="_blank" rel="noopener noreferrer"><i class="fa" :class="icon" aria-hidden="true"></i> {{ text }}</a>
      <small v-if="error && !shut" class="bk-gone">{{ error }}</small>
      <small v-if="item.small && !gone && !shut" class="bk-gone"><template v-if="img">Anteprima piccola. </template><a class="bk-link" :href="item.small" target="_blank" rel="noopener noreferrer">Apri quella grande su ImgBB</a></small>
      <small v-if="own && fate && !inner && !shut && item.kind !== 'once'" class="bk-gone bk-fate"><i class="fa" :class="fate.icon" aria-hidden="true"></i> {{ fate.text }}</small>
      <div v-if="!own && !gone && !shut && !got && file_ && item.kind !== 'once'" class="bk-acts">
        <button v-if="item.kind === 'image' && img" type="button" class="bk-link" @click="big">Ingrandisci</button>
        <button v-if="item.kind === 'audio'" type="button" class="bk-link" @click="keepAudio">Salva l'audio</button>
        <button type="button" class="bk-link" @click="discard">Scarta</button>
        <button v-if="item.kind === 'image' && !error" type="button" class="bk-link" @click="verify">Verifica</button>
        <button type="button" class="bk-link" @click="report()">Segnala</button></div></div>`,
    data: () => ({ img: '', busy: false, error: '', gone: '', got: null }),
    computed: {
      fate() { return this.own ? BK.receipts.fate(this.buffer, this.message, this.item) : null; },
      told() { return BK.receipts.box.on && this.buffer.isQuery(); },
      shut() { return BK.minors.stopped(this.buffer.getNetwork(), this.message.nick); },
      fileName() { return nameOf(this.item, this.label); },
      file_() { return FILES.includes(this.item.kind); },
      icon() { return this.item.kind === 'call' ? 'fa-video-camera' : this.item.app === 'Telegram' ? 'fa-telegram' : 'fa-users'; },
      text() { return { call: 'Entra nella videochiamata', chat: 'Continua su ' + this.item.app }[this.item.kind]; },
    },
    created() {
      this.gone = OFF[this.message.tags && this.message.tags['bk/off']] || '';
      if (!this.gone && !this.shut) this.begin();
      if (this.own) this.unfollow = BK.receipts.follow(this.buffer, this.message, this.item);
    },
    beforeDestroy() {
      if (this.unfollow) this.unfollow();
      if (this.eye) { this.eye.disconnect(); document.removeEventListener('visibilitychange', this.again); }
    },
    watch: { shut(v) { if (!v) keepCopy(this.buffer, this.message); if (!v && !this.gone && !this.img && !this.got) this.begin(); } },
    methods: {
      begin() { // in privato la foto compare da sola, da qualunque sito arrivi
        if (!this.auto) return;
        if (this.item.kind === 'image') this.show();
        else if (this.item.kind === 'page') this.find(null);
      },
      gif() { if (!this.own) gifCame(this.buffer, this.message); },
      adult() { BK.minors.ask(); },
      seen() { if (!this.own) BK.receipts.seen(this.buffer, this.message); },
      closed() { BK.receipts.dropped(this.buffer, this.message); }, // anche se intanto si e' cambiata chat
      lost() { BK.receipts.gone(this.buffer, this.message); },
      loaded() {
        this.fit();
        // vista quando e' davvero sullo schermo, non solo caricata piu' in su o in un'altra scheda del browser
        if (this.own || this.eye || !this.$refs.photo) return;
        this.eye = new IntersectionObserver((x) => {
          if (document.hidden || !x.some((e) => e.isIntersecting)) return;
          this.eye.disconnect();
          this.seen();
        }, { threshold: 0.5 });
        this.eye.observe(this.$refs.photo);
        this.again = () => { if (!document.hidden && this.$refs.photo) { this.eye.unobserve(this.$refs.photo); this.eye.observe(this.$refs.photo); } };
        document.addEventListener('visibilitychange', this.again);
      },
      discard() {
        this.drop('Scartata');
        discard(this.buffer, this.message, () => { this.gone = ''; this.begin(); });
      },
      async find(tap) {
        this.busy = true;
        this.error = '';
        try { this.got = await photoOf(this.item.url, !tap); } catch (e) { if (tap) this.error = why(e); }
        this.busy = false;
      },
      drop(why) { // via dallo schermo e dalla memoria di questa pagina
        this.img = '';
        this.gone = why;
        const old = cache.get(this.item.src);
        cache.delete(this.item.src);
        BK.forgetVideo(this.item.src);
        if (old) old.then((o) => URL.revokeObjectURL(o.local), () => {});
      },
      keepAudio() {
        BK.savable(this.message).run();
        if (!this.item.read) BK.toast('L\'audio si apre in un\'altra scheda: da lì usa il tasto destro, o i tre puntini del lettore, per salvarlo.'); // SimosNap non lo lascia leggere da qui
      },
      async verify() {
        const { src, once, read } = this.item;
        try {
          BK.verify(once ? '' : src, read ? (await load(src)).blob : null);
        } catch (e) { if (once) this.error = why(e); else BK.verify(src); }
      },
      report(info) {
        const { item, label } = this;
        const sound = info && info.blob && /^audio\//.test(info.type) ? () => BK.saveBlob(info.blob, info.name) : item.kind === 'audio' && item.read ? () => load(item.src).then((f) => BK.saveBlob(f.blob, nameOf(item, label))) : null;
        BK.report({ message: this.message, buffer: this.buffer, item: this.item, info, sound, hide: () => { if (this.item.kind !== 'once') { this.drop('Segnalata'); off(this.buffer, this.message, 'segnalata'); } else if (!info) BKOnce.mark(this.item.once, 'segnalata'); } });
      },
      async show(tap) {
        if (!this.item.read) {
          if (this.item.kind === 'image' && !this.own && noGif().includes('gif')) {
            this.busy = true;
            const r = await BK.checkType({ url: this.item.src });
            this.busy = false;
            if (r.ok && r.type === 'gif') { this.error = 'gif non mostrata'; return; }
            if (!r.ok && !tap) return; // controllo non riuscito: resta il pulsante, decide chi riceve
          }
          this.img = this.item.src;
          return;
        }
        this.busy = true;
        this.error = '';
        try {
          const f = await load(this.item.src);
          if (noGif().includes('gif') && await isGif(f.blob)) { this.error = 'gif non mostrata'; if (this.item.once) this.gif(); }
          else this.img = f.local;
        } catch (e) {
          this.error = why(e);
        }
        this.busy = false;
      },
      fit() {
        const list = this.$el.closest('.kiwi-messagelist');
        if (list && list.scrollHeight - list.scrollTop - list.clientHeight < 260) list.scrollTop = list.scrollHeight;
      },
      answer() { BK.vroom.open(this.buffer, false); },
      async big() { // con tante foto in chat la copia puo' essere uscita dalla memoria
        if (this.item.read) { const f = await load(this.item.src).catch(() => null); if (f && this.img) this.img = f.local; }
        if (this.img) BK.viewer(this.img, nameOf(this.item, this.label));
      },
      async save() { // solo i documenti: pulsante "Scarica"
        this.busy = true;
        this.error = '';
        try {
          if (this.item.read) {
            const { blob } = await load(this.item.src);
            const it = this.item.once ? Object.assign({}, this.item, { ext: BKOnce.extOf(blob.type) }) : this.item; // conta il contenuto, non il nome scritto in chat
            await BK.saveBlob(blob, nameOf(it, this.label));
          }
          else window.open(this.item.src || this.item.url, '_blank', 'noopener');
          this.seen();
        } catch (e) {
          this.error = why(e);
        }
        this.busy = false;
      },
    },
  };

  function nameOf(item, label) {
    return (item.name || label || 'chat-' + item.src.split('/').pop().replace(/\.\w{1,8}$/, '').replace(/[^\w-]/g, '').slice(0, 40)).replace(/\.[a-z0-9]{1,8}$/i, '') + '.' + (item.ext || 'bin');
  }
  // Audio e video non hanno un menu del browser da cui salvarli: la voce sta nel menu del messaggio (react.js).
  BK.savable = (m) => {
    const { item, own, label } = (m && m.bodyTemplateProps) || {};
    if (!item || own || m.bodyTemplateProps.shut()) return null;
    const held = item.kind === 'once' && item.once.kind === 'audio' && BKOnce.held(item.once);
    if (held) return { text: 'Salva l\'audio', run: () => BK.saveBlob(held.blob, held.name) };
    if (item.kind !== 'audio' && item.kind !== 'video') return null;
    if (item.kind === 'video') return { text: 'Scarica il video', run: () => BK.saveVideo(item, nameOf(item, label)).catch((e) => BK.toast('Non salvato: ' + why(e) + '.')) };
    if (!item.read) return { text: 'Apri in un\'altra scheda', run: () => window.open(item.src || item.url, '_blank', 'noopener') };
    return { text: 'Salva l\'audio', run: () => load(item.src).then((f) => BK.saveBlob(f.blob, nameOf(item, label))).catch((e) => BK.toast('Non salvato: ' + why(e) + '.')) };
  };

  // Salvataggio automatico (src/autosave.js): solo foto in privato, mai quelle a una visualizzazione
  async function autosave(item, m) {
    const f = item.kind === 'page' ? await photoOf(item.url) : item;
    const name = `${m.nick.replace(/[^\w-]/g, '_')}-${nameOf(f, '')}`.replace('-chat-', '-');
    if (f.read) {
      const { blob } = await load(f.src);
      if (!(noGif().includes('gif') && await isGif(blob))) await BK.auto.save(blob, name);
      return;
    }
    // SimosNap non lascia leggere le sue foto da un altro sito: la copia passa da cors.dev, come dice l'opzione
    if (await BK.addonSave(f.src, name)) return;
    const blob = await BK.borrow(f.src).catch(() => new Promise((ok) => { setTimeout(ok, 4000); }).then(() => BK.borrow(f.src)));
    if (!(noGif().includes('gif') && await isGif(blob))) await BK.auto.save(blob, name);
  }
  // una volta sola per messaggio; se la foto era chiusa per l'eta' non indicata, quando si apre
  function keepCopy(b, m) {
    const { item, own, shut } = m.bodyTemplateProps || {};
    if (!BK.auto.on || !item || own || !b.isQuery() || !['image', 'page'].includes(item.kind) || (m.tags && (m.tags['bk/saved'] || m.tags['bk/off'])) || shut() || kept.has(m) || BK.isBlocked(m.nick) || BK.passed(b)) return;
    kept.add(m);
    autosave(item, m).catch((e) => BK.auto.failed(why(e), item));
  }
  const kept = new WeakSet();

  // la frase su Better Kiwi Chat (brand.js) sta dopo il link: qui il link diventa la foto, e la frase va sotto
  function split(html) {
    if (!/Better Kiwi Chat/.test(html)) return [html, ''];
    const box = document.createElement('template');
    box.innerHTML = html;
    const all = box.content.textContent;
    let left = BK.brand.strip(all).length;
    if (left === all.length) return [html, ''];
    const walk = document.createTreeWalker(box.content, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const t = walk.currentNode;
      if (left > t.length) { left -= t.length; continue; }
      const r = document.createRange();
      r.setStart(t, left);
      r.setEndAfter(box.content.lastChild);
      const tail = document.createElement('div');
      tail.append(r.extractContents());
      return [box.innerHTML, tail.innerHTML.replace(/^\s*- /, '')];
    }
    return [html, ''];
  }
  const Body = kiwi.Vue.extend({
    components: { Card },
    props: ['buffer', 'message', 'idx', 'ml', 'item', 'auto', 'label', 'secs', 'own', 'shut'],
    data: () => ({ n: 0 }),
    computed: { closed() { return !!this.shut(); } },
    watch: { closed() { this.message.hasRendered = false; this.n += 1; } }, // gli indirizzi tornano, o spariscono
    template: '<div><span :key="n" v-html="parts()[0]"></span><card :item="item" :auto="auto" :label="label" :secs="secs" :own="own" :message="message" :buffer="buffer"/><small v-if="parts()[1]" class="bk-brand" v-html="parts()[1]"></small></div>',
    methods: { parts() { return split(this.ml.formatMessage(this.message)); } },
  });
  kiwi.on('message.new', (ev) => {
    const m = ev && ev.message;
    const b = ev && ev.buffer;
    if (!m || !b || m.ignore || m.bodyTemplate || !['privmsg', 'action', 'notice'].includes(m.type) || !m.nick || m.nick === '*') return;
    const n = b.getNetwork();
    let item = BK.vroom && BK.vroom.is(b, m) ? { kind: 'vroom' } : what(firstLink(String(m.message || '')));
    // per la tutela dei minori conta anche un file su un sito che qui di solito resta un semplice link
    if (!item && n && BK.minors.stopped(n, m.nick) && BK.minors.carries(m.message)) item = { kind: 'link', url: firstLink(m.message) };
    if (!item) return;
    const label = /^File (.{1,80}?) \(/.exec(m.message);
    if (item.once && item.kind === 'file' && label) item.ext = (/\.(pdf|txt)$/i.exec(label[1]) || ['', ''])[1].toLowerCase();
    const own = n && String(m.nick).toLowerCase() === String(n.nick || n.connection.nick).toLowerCase(); // al rientro le chat tornano prima del collegamento, quando n.nick e' ancora vuoto
    if (item.ext && !own && noGif().includes(item.ext)) return; // tipo vietato: ci pensano i blocchi
    const time = /\((\d+):(\d\d)\)/.exec(m.message);
    m.bodyTemplateProps = {
      item,
      own: !!own,
      shut: () => BK.minors.stopped(n, m.nick),
      auto: own || (b.isQuery() && !BK.isBlocked(m.nick) && !BK.passed(b)), // nei canali si apre solo se la tocchi
      label: label ? label[1] : '',
      secs: time ? Number(time[1]) * 60 + Number(time[2]) : 0,
    };
    m.bodyTemplate = Body;
    m.hasRendered = false;
    if (!own && !(m.tags && m.tags['bk/saved']) && FILES.includes(item.kind)) BK.receipts.arrived(b, m);
    if (m.tags && m.tags['bk/off'] === 'tutto') { // scartata prima di un rientro
      m.ignore = true;
      b.message_count += 1;
      return;
    }
    keepCopy(b, m);
  });
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/photos.js
try {
// Better Kiwi web - foto rapide: incolla, trascina o scegli una foto e parte subito nella chat aperta.
// SimosNap accetta caricamenti solo dal proprio sito, quindi la foto va su un server gratuito (vedi media.js).
// Lo storico tiene una copia sul dispositivo: se la foto online e' scaduta, si ricarica da sola.
/* global kiwi, BK, KBLC, BKOnce */
kiwi.plugin('better-kiwi-foto', (kiwi) => {
  'use strict';
  const SECRET = KBLC.KEYS.SECRET;
  const MAX = 60;
  const MAX_SIDE = 2048;
  const state = kiwi.state;

  // ---------------------------------------------------------------- storico (IndexedDB, o solo memoria senza "Ricordami")
  const mem = new Map();
  let dbp = null;
  const keep = () => BK.keepsData();
  function db() {
    if (!dbp) {
      dbp = new Promise((resolve, reject) => {
        const r = indexedDB.open('bk-foto', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('foto', { keyPath: 'id' });
        r.onsuccess = () => {
          r.result.onversionchange = () => { r.result.close(); dbp = null; };
          resolve(r.result);
        };
        r.onerror = () => reject(r.error);
      });
    }
    return dbp;
  }
  async function op(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction('foto', mode);
      const q = fn(t.objectStore('foto'));
      t.oncomplete = () => resolve(q && q.result);
      t.onerror = t.onabort = () => reject(t.error);
    });
  }
  async function all() {
    let rows = [];
    if (keep()) {
      try { rows = await op('readonly', (s) => s.getAll()); } catch (e) { rows = []; }
    }
    for (const m of mem.values()) if (!rows.some((r) => r.id === m.id)) rows.push(m);
    return rows.sort((a, b) => b.at - a.at);
  }
  async function put(row) {
    mem.set(row.id, row);
    if (keep()) {
      try {
        await op('readwrite', (s) => s.put(row));
        mem.delete(row.id);
      } catch (e) { /* memoria piena: resta in questa pagina */ }
    }
    for (const old of (await all()).slice(MAX)) await del(old.id);
  }
  async function del(id) {
    mem.delete(id);
    try { await op('readwrite', (s) => s.delete(id)); } catch (e) { /* niente memoria */ }
  }

  // ---------------------------------------------------------------- foto
  // Rimpicciolisce le foto grandi e toglie i dati nascosti del telefono (posizione GPS compresa).
  async function prepare(file) {
    if (file.type === 'image/gif') return file;
    const png = file.type === 'image/png' && file.size < 3e6;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      const g = c.getContext('2d');
      if (!png) {
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
      }
      g.drawImage(bmp, 0, 0, c.width, c.height);
      return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('foto non leggibile'))), png ? 'image/png' : 'image/jpeg', 0.88));
    } catch (e) {
      throw new Error('il browser non riesce a leggere questa foto');
    }
  }
  const dataUrl = (blob) => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });
  async function hash(blob) {
    const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  const hasKey = () => !!((BK.read(SECRET) || {}).imgbbKey || '').trim();

  // Un solo avviso per tutto il client: in basso al centro, sopra il campo di scrittura.
  // stay: resta finche' non lo si tocca fuori; 'carico' in piu' non torna se lo si e' chiuso.
  let toastTimer = null;
  let waved = false; // caricamento in corso, avviso chiuso apposta
  function place(t) {
    t.style.bottom = '';
    const r = t.getBoundingClientRect();
    // se c'e' un riquadro aperto (faccine, foto, tris, Tieni/Scarta) l'avviso gli sta sopra, non davanti
    const tops = Array.from(document.querySelectorAll('.bk-cite-bar, #bk-ask, .bk-want, .bk-pop, #bk-foto, #bk-tris, #bk-find, .bk-save'), (e) => e.getBoundingClientRect())
      .filter((b) => b.height && b.left < r.right && b.right > r.left && b.bottom > r.top).map((b) => b.top);
    const up = Math.min(...tops) - 8;
    if (tops.length && up - r.height > 8) t.style.bottom = window.innerHeight - up + 'px';
  }
  function toast(text, stay, act) {
    let t = document.getElementById('bk-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'bk-toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
      // si chiude toccando in qualunque altro punto; il tocco fa comunque il suo effetto
      const shut = () => { waved = !t.hidden && t.dataset.kind === 'carico'; t.hidden = true; };
      document.addEventListener('pointerdown', (e) => { if (!t.hidden && !t.contains(e.target)) shut(); }, true);
      // il pannello e' una cornice: i tocchi li' dentro qui non arrivano
      window.addEventListener('blur', () => setTimeout(() => { if (!t.hidden && document.activeElement && document.activeElement.tagName === 'IFRAME') shut(); }, 0));
    }
    if (stay !== 'carico') waved = false;
    else if (waved) return;
    t.dataset.kind = stay || '';
    const said = document.createElement('span');
    said.textContent = text;
    t.replaceChildren(said);
    if (act) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = act.label;
      b.onclick = () => { t.hidden = true; act.run(); };
      t.appendChild(b);
    }
    t.hidden = !text;
    if (text) place(t);
    clearTimeout(toastTimer);
    if (!stay) toastTimer = setTimeout(() => { t.hidden = true; }, act ? 3500 : 5000);
  }

  BK.toast = toast;

  function target(what) {
    const b = state.getActiveBuffer();
    if (!b || !(b.isQuery() || b.isChannel())) {
      toast('Apri prima la chat a cui vuoi mandare ' + (what || 'la foto') + '.');
      return null;
    }
    if (b.getNetwork().state !== 'connected') {
      toast('Non sei in linea: riprova appena torna la connessione.');
      return null;
    }
    if (BK.minors.refuse(b)) return null;
    return b;
  }

  BK.target = target;

  // Kiwi mostra subito quello che si manda, anche se poi il server lo respinge. Per foto, audio, file e inviti
  // si aspetta la risposta: al primo rifiuto il link riparte senza https://, al secondo si dice che non e' arrivato.
  const waiting = []; // { b, text, what, at }
  const NO = { 401: 'non è più in linea', 531: '', 477: '', 404: '', 408: '', 716: 'accetta messaggi solo da chi ha autorizzato', 936: '', 937: '' };
  const bare = (t) => t.replace(/https:\/\//, '');
  const sentOf = (w) => w.b.getMessages().slice().reverse().find((m) => m.message === w.text && !BK.msg.idOf(m) && m.time >= w.at - 1000);
  const forget = (w) => { const i = waiting.indexOf(w); if (i >= 0) waiting.splice(i, 1); };
  kiwi.on('bk.msgid', (b, m) => { // il server ha rimandato la copia: consegnato
    const w = waiting.find((x) => x.b === b && x.text === m.message);
    if (w) forget(w);
  });
  for (const code of Object.keys(NO)) {
    kiwi.on('irc.raw.' + code, (cmd, ev, n) => {
      const [, nick, said] = (ev && ev.params) || [];
      const low = (s) => String(s || '').toLowerCase();
      const w = waiting.find((x) => Date.now() - x.at < 15000 && x.b.getNetwork() === n && low(x.b.name) === low(nick));
      if (!w) return;
      ev.handled = true; // niente riga rossa: lo dice il client
      const m = sentOf(w);
      const abuse = /abuse|blackmail|sextortion|blocked website/i.test(said || ''); // sito bloccato per sicurezza: non si ritenta in un altro modo
      if (code !== '401' && code !== '716' && !abuse && BK.brand.plain(bare(w.text)) !== w.text) {
        if (bare(w.text) !== w.text) BK.linksBarred();
        if (BK.brand.plain(w.text) !== w.text) BK.brand.barred();
        w.text = BK.brand.plain(bare(w.text));
        w.at = Date.now();
        if (m) {
          state.$emit('bk.retext', w.b, m, w.text); // client.js lo cambia anche nella chat salvata
          m.message = w.text;
        }
        n.ircClient.say(w.b.name, w.text);
        return;
      }
      forget(w);
      if (m) BK.receipts.failed(w.b, m);
      const links = /\blinks?\b/i.test(said) && !BK.isKnown();
      const why = links ? 'questo server accetta i link solo da chi ha registrato il nick' : NO[code] ? nick + ' ' + NO[code] : 'il server l\'ha respinto: ' + (said || 'non dice perché');
      toast(`${w.what[0].toUpperCase() + w.what.slice(1)} non è arrivat${w.what.startsWith('la ') ? 'a' : 'o'} a ${nick}: ${why}.`, true);
    });
  }

  // 707: SimosNap limita quante chat nuove si aprono in poco tempo e lo stesso testo mandato a piu' persone (m_tgchange, nel loro codice)
  if (BK.home) {
    kiwi.on('irc.raw.707', (cmd, ev, n) => {
      const [, name, said] = (ev && ev.params) || [];
      ev.handled = true;
      const b = state.getBufferByName(n.id, name);
      const same = /^Repeated/i.test(said || '');
      const turn = /Warning (\d+)\/(\d+)/i.exec(said || '');
      const text = 'L\'ultimo messaggio non è arrivato: per SimosNap hai ' + (same ? 'mandato lo stesso testo a troppe persone' : 'scritto in troppe chat nuove') + ' in poco tempo. Aspetta qualche minuto.'
        + (turn ? ` Avviso ${turn[1]} di ${turn[2]}: se continui SimosNap può scollegarti.` : '');
      const w = b && waiting.find((x) => x.b === b);
      if (w) {
        forget(w);
        const m = sentOf(w);
        if (m) BK.receipts.failed(b, m);
      }
      if (b) state.addMessage(b, { time: Date.now(), nick: '', message: text, type: 'error' });
      if (!b || b !== state.getActiveBuffer()) toast(text, true);
    });
  }

  function deliver(b, link, before, what) {
    const url = BKOnce.shorten(link);
    // senza https:// Better Kiwi riconosce i link lo stesso; nei canali chi non e' registrato li manda sempre cosi'
    let text = (before || '') + ((b.isQuery() ? BK.linksNow() : BK.isKnown()) ? url : bare(url));
    if (b.isQuery()) {
      // la connessione puo' essere caduta durante il caricamento: Kiwi lo mostrerebbe come mandato
      if (b.getNetwork().state !== 'connected') throw new Error('non sei in linea, riprova appena torna la connessione');
      const more = BK.brand.line(b.getNetwork(), b.name, BK.brand.kindOf(before), text);
      if (more) text += ' - ' + more;
      waiting.push({ b, text, what: what || 'la foto', at: Date.now() });
      if (waiting.length > 20) waiting.shift();
      b.say(text);
      return true;
    }
    // nei canali i bot possono punire i link: la foto non parte da sola
    const ed = document.querySelector('.kiwi-ircinput-editor');
    if (state.getActiveBuffer() === b && ed) {
      ed.focus();
      document.execCommand('insertText', false, text + ' ');
      toast('Link pronto nel campo di scrittura: premi Invio per mandarlo nel canale.');
    } else toast(what ? 'Hai cambiato chat: ' + what + ' non è partita. Link: ' + text : 'Foto pronta nello storico: torna nel canale e toccala.', !!what);
    return false;
  }
  BK.deliver = deliver;

  let busy = Promise.resolve();
  function queue(fn) {
    const run = busy.then(fn, fn);
    busy = run.catch(() => {});
    return run;
  }

  // chi e' registrato usa SimosNap, quando accetta il nostro sito (vedi simosnap.js)
  async function uploadSimos(b, blob, name, old) {
    const clean = (name || 'foto').replace(/\.[^.]*$/, '').replace(/[^\w.-]+/g, '_').slice(0, 60) + '.' + ((blob.type || 'image/jpeg').split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    const res = await BK.simos.upload(blob, clean);
    BK.simos.say(b, res);
    toast('Foto mandata a ' + b.name + '.');
    const id = (old && old.id) || await hash(blob);
    const was = ((old || (await all()).find((x) => x.id === id) || {}).to || []).filter((x) => x !== b.name);
    await put({ id, blob, name: name || clean, url: res.url, info: res.info, expires: res.info.expires * 1000, at: Date.now(), to: was.concat(b.name).slice(-20) });
    if (box) draw();
  }

  // ImgBB serve solo di riserva, a chi ha gia' salvato la chiave
  async function online(blob, name, life) {
    const onProgress = (n) => toast('Carico la foto\u2026 ' + n + '%', 'carico');
    const { uploadHours } = KBLC.sanitizeSettings(BK.read(KBLC.KEYS.SETTINGS));
    if (life !== 'h') return BK.host.once(blob, { kind: 'image', life, onProgress });
    // link corto e cifrato per tutti: SimosNap respinge quelli diretti di chi non e' registrato
    try { return await BK.host.once(blob, { kind: 'image', life, hours: uploadHours, onProgress }); } catch (e) { /* passo agli altri siti */ }
    try {
      const ext = ((blob.type || 'image/jpeg').split('/')[1] || 'jpg').replace('jpeg', 'jpg');
      return await BK.host.upload(blob, { ext, hours: uploadHours, onProgress });
    } catch (e) {
      if (!hasKey()) throw e;
      const r = await BK.background({ type: 'upload-image', dataUrl: await dataUrl(blob), name: name || 'foto.jpg' });
      if (!r || !r.ok) throw new Error((r && r.error) || 'nessuna risposta');
      return r;
    }
  }

  async function upload(b, blob, name, old) {
    waved = false;
    toast('Carico la foto\u2026', 'carico');
    try {
      const life = BK.life('photo', b);
      if (life === 'h' && BK.simos.on()) return await uploadSimos(b, blob, name, old);
      const r = await online(blob, name, life);
      const id = (old && old.id) || await hash(blob);
      const before = old || (await all()).find((x) => x.id === id);
      const row = { id, blob, name: name || 'foto.jpg', url: r.url, expires: r.expires || 0, at: Date.now(), to: (before && before.to) || [] };
      if (!row.to.includes(b.name)) row.to = row.to.concat(b.name).slice(-20);
      const sent = deliver(b, r.url, life === 'h' ? (BKOnce.parse(r.url) ? 'Foto: ' : '') : `Foto ${BKOnce.LIFE[life].image}: `);
      if (sent) toast('Foto mandata a ' + b.name + (life === 'h' ? '.' : ': si apre una volta sola. Chi la riceve può tenerla o segnalarla.'));
      await put(row);
      if (box) draw();
    } catch (e) {
      toast('Foto non mandata: ' + ((e && e.message) || e));
    }
  }

  function send(files) {
    const list = Array.from(files || []).filter((f) => /^image\//i.test(f.type));
    if (!list.length) {
      if (files && files[0] && BK.askFile) BK.askFile(files[0]);
      if (files && files.length > 1) toast('Video e documenti si mandano uno alla volta: ho preso il primo.');
      return !!(files && files[0]);
    }
    const b = target();
    if (!b) return true;
    closeBox();
    BK.agree().then((yes) => {
      if (!yes) return;
      const left = [list.length > 10 && 'al massimo 10 foto alla volta', list.length < files.length && 'video e documenti si mandano a parte'].filter(Boolean).join('; ');
      if (left) queue(async () => { toast('Alcuni file restano fuori: ' + left + '.', true); await new Promise((r) => { setTimeout(r, 2500); }); });
      for (const f of list.slice(0, 10)) {
        queue(async () => {
          try {
            await upload(b, await prepare(f), f.name);
          } catch (e) {
            toast('Foto non mandata: ' + e.message);
          }
        });
      }
    });
    return true;
  }

  const sendAll = (files) => { const list = Array.from(files || []); return BK.minors.guard(() => send(list)); };
  BK.sendPhotos = sendAll;

  async function resend(row) {
    const b = target();
    if (!b) return;
    closeBox(); // un tocco, un invio
    if (!(await BK.agree())) return;
    if (BK.life('photo', b) === 'h' && (!row.expires || row.expires - Date.now() > 10 * 60000) && (!row.info || BK.isKnown())) {
      let sent = false;
      try { sent = row.info ? (BK.simos.say(b, { url: row.url, info: row.info }), true) : deliver(b, row.url, BKOnce.parse(row.url) ? 'Foto: ' : ''); } catch (e) { toast('Foto non mandata: ' + e.message + '.'); return; }
      if (sent) toast('Foto rimandata a ' + b.name + '.');
      put(Object.assign({}, row, { at: Date.now(), to: row.to.filter((x) => x !== b.name).concat(b.name).slice(-20) })).then(() => box && draw());
    } else queue(() => upload(b, row.blob, row.name, row)); // scaduta online: la ricarico dalla copia
  }

  // ---------------------------------------------------------------- incolla e trascina
  kiwi.on('buffer.paste', (ev) => {
    const files = ev.clipboardData && ev.clipboardData.files;
    if (files && files.length && sendAll(files)) ev.preventDefault();
  });
  const dragsFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  window.addEventListener('dragover', (e) => { if (dragsFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!dragsFiles(e)) return;
    e.preventDefault(); // senza questo il browser aprirebbe la foto al posto della chat
    if (state.networks.length) sendAll(e.dataTransfer.files);
  });

  // ---------------------------------------------------------------- riquadro
  let box = null;
  let urls = [];
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  function closeBox() {
    if (box) box.remove();
    box = null;
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
  }
  BK.closePhotos = closeBox;
  function openBox() {
    if (BK.minors.refuse(state.getActiveBuffer())) return;
    if (BK.closePop) BK.closePop();
    if (!box) {
      box = el('div');
      box.id = 'bk-foto';
      document.body.appendChild(box);
    }
    draw();
  }
  function pick() {
    const i = el('input');
    i.type = 'file';
    i.accept = 'image/*';
    i.multiple = true;
    i.style.display = 'none';
    i.onchange = () => { sendAll(i.files); i.remove(); };
    document.body.appendChild(i);
    i.click();
  }
  async function draw() {
    const mine = box;
    const rows = await all();
    if (!mine || mine !== box) return;
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
    box.textContent = '';
    const head = el('header');
    const x = el('button', 'bk-x', '\u00d7');
    x.type = 'button';
    x.setAttribute('aria-label', 'Chiudi');
    x.onclick = closeBox;
    head.append(el('b', '', 'Foto'), x);
    box.appendChild(head);
    const p = el('button', 'bk-main', 'Scegli una foto');
    p.type = 'button';
    p.onclick = pick;
    box.append(BK.lifePicker('photo', state.getActiveBuffer()), BK.lifeWhere('photo'), BK.lifeWarn(), p);
    box.appendChild(el('p', 'bk-hint', rows.length
      ? 'Tocca una foto per rimandarla alla chat aperta.'
      : 'Puoi anche incollare una foto nel campo di scrittura. Una copia di quelle mandate resta su questo dispositivo, pronta da rimandare.'));
    const grid = el('div', 'bk-grid');
    for (const r of rows) {
      const cell = el('div', 'bk-cell');
      const b = el('button');
      b.type = 'button';
      b.title = r.name + (r.to.length ? '\nmandata a ' + r.to.join(', ') : '');
      b.setAttribute('aria-label', 'Rimanda ' + r.name);
      const img = el('img');
      img.alt = '';
      img.src = URL.createObjectURL(r.blob);
      urls.push(img.src);
      b.appendChild(img);
      b.onclick = () => resend(r);
      const d = el('button', 'bk-x', '\u00d7');
      d.type = 'button';
      d.setAttribute('aria-label', 'Togli ' + r.name + ' dallo storico');
      d.onclick = async () => { await del(r.id); draw(); };
      cell.append(b, d);
      grid.appendChild(cell);
    }
    box.appendChild(grid);
    return undefined;
  }

  const btn = el('a', 'bk-fotobtn');
  btn.title = 'Foto: invio rapido e storico';
  btn.setAttribute('role', 'button');
  btn.appendChild(el('i', 'fa fa-picture-o'));
  btn.onclick = (e) => { e.preventDefault(); if (box) closeBox(); else BK.minors.guard(openBox); };
  kiwi.addUi('input', btn);
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/react.js
try {
// Better Kiwi web - reazioni ai messaggi, menu del messaggio, eliminazione. Valgono su ogni server con message-tags.
// Reazioni: formato del Kiwi di SimosNap e della bozza IRCv3, TAGMSG con "+reply" e "+draft/react" o "+draft/unreact".
// Eliminazione: REDACT se il server offre draft/message-redaction; altrimenti un'etichetta nostra, capita solo da
// Better Kiwi: gli altri programmi continuano a mostrare il messaggio, e chi elimina lo legge prima di confermare.
/* global kiwi, BK, BKOnce */
kiwi.plugin('better-kiwi-reazioni', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const { idOf, find, quiet, choose, gist, strip, tagsOn } = BK.msg;
  const low = (s) => String(s || '').toLowerCase();
  const GONE = '+betterkiwiirc.github.io/elimina';
  const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏', '👎', '🔥'];
  const EMOJI = /^(?=.*[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3])[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f]{1,24}$/u;
  const bus = Vue.observable({ n: 0 });
  BK.redraw = () => { bus.n += 1; };
  const changed = (b, m) => { bus.n += 1; state.$emit('bk.extra', b, m); };
  const mine = (b, m) => low(m.nick) === low(b.getNetwork().nick);
  const redacts = (n) => n.ircClient.network.cap.isEnabled('draft/message-redaction');
  const canAct = (b, m) => m.type === 'privmsg' && !!m.nick && !!idOf(m) && !m.tags['bk/gone'] && (b.isChannel() || b.isQuery());

  // ================================================================ reazioni
  // m.tags['bk/react']: { emoji: [nick, ...] }
  function mark(b, m, nick, emoji, on) {
    const all = Object.assign({}, m.tags['bk/react']);
    const who = (all[emoji] || []).filter((x) => low(x) !== low(nick));
    if (on) {
      if (!all[emoji] && Object.keys(all).length >= 20) return;
      who.push(nick);
    }
    if (who.length) all[emoji] = who; else delete all[emoji];
    m.tags = Object.assign({}, m.tags, { 'bk/react': all });
    changed(b, m);
  }
  function react(b, m, emoji) {
    const n = b.getNetwork();
    if (!tagsOn(n)) { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    const had = Object.entries(m.tags['bk/react'] || {}).filter(([, who]) => who.some((x) => low(x) === low(n.nick))).map(([e]) => e);
    const send = (tag, e) => n.ircClient.tagmsg(b.name, { '+reply': idOf(m), [tag]: e });
    // una reazione a testa: la nuova prende il posto della vecchia
    for (const e of had) { send('+draft/unreact', e); mark(b, m, n.nick, e, false); }
    if (!had.includes(emoji)) { send('+draft/react', emoji); mark(b, m, n.nick, emoji, true); }
  }
  const chatOf = (n, nick, target) => state.getBufferByName(n.id, low(target) === low(n.nick) ? nick : target);
  kiwi.on('irc.tagmsg', (ev, n) => {
    const t = ev.tags || {};
    if (!ev.nick || low(ev.nick) === low(n.nick) || BK.isBlocked(ev.nick)) return;
    const b = chatOf(n, ev.nick, ev.target);
    if (!b) return;
    if (t[GONE]) {
      const m = find(b, t[GONE]);
      if (m && low(m.nick) === low(ev.nick)) erase(b, m); // solo chi l'ha scritto
      return;
    }
    const on = t['+draft/react'];
    const emoji = on || t['+draft/unreact'];
    const m = emoji && EMOJI.test(emoji) && find(b, t['+reply'] || t['+draft/reply']);
    if (!m || m.tags['bk/gone']) return;
    mark(b, m, ev.nick, emoji, !!on);
    if (on && mine(b, m) && b !== state.getActiveBuffer()) BK.toast(`${ev.nick} ha reagito ${emoji} a un tuo messaggio.`);
  });

  // ================================================================ eliminazione
  const Gone = { functional: true, render: (h, ctx) => h('div', { staticClass: 'kiwi-messagelist-body bk-gone' }, 'Messaggio eliminato') };
  // Il testo sparisce dallo schermo ma resta nell'esportazione e nelle segnalazioni: chi molesta non deve poter cancellare le prove.
  function erase(b, m) {
    if (m.tags['bk/gone']) return;
    m.tags = Object.assign({}, m.tags, { 'bk/gone': '1' });
    delete m.tags['bk/react'];
    m.message = '[messaggio eliminato da chi l\'ha scritto] ' + m.message;
    m.bodyTemplate = Gone;
    changed(b, m);
  }
  kiwi.on('message.new', ({ message: m }) => { if (m && m.tags && m.tags['bk/gone']) m.bodyTemplate = Gone; });
  function remove(b, m) {
    const n = b.getNetwork();
    if (!tagsOn(n)) { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    const all = redacts(n);
    if (!window.confirm('Eliminare questo messaggio?\n\n'
      + (all ? 'Sparisce per chi usa un programma aggiornato.' : 'Sparisce per te e per chi usa Better Kiwi. Negli altri programmi resta visibile.')
      + '\n\nChi l\'ha già ricevuto può averlo salvato, e resta nelle segnalazioni.')) return;
    if (all) n.ircClient.raw('REDACT', b.name, idOf(m));
    else n.ircClient.tagmsg(b.name, { [GONE]: idOf(m) });
    // foto e audio a tempo: si toglie anche il file dal sito
    const link = /(?:https:\/\/)?([\w.-]+(?:\/[\w-]+)?\/v\/#\w+)/.exec(m.message); // indirizzo vecchio o nuovo
    const file = link && BKOnce.parse('https://' + link[1]);
    if (file) BKOnce.remove(file).then((r) => { if (r === 'ok') BKOnce.mark(file, 'ritirata'); }, () => BK.toast('Messaggio eliminato, ma il sito non risponde: il file resta lì finché scade.'));
    if (!all) erase(b, m); // con REDACT si aspetta la conferma del server
  }
  kiwi.on('irc.raw.REDACT', (cmd, ev, n) => {
    const [target, id] = ev.params || [];
    const b = target && chatOf(n, ev.nick, target);
    const m = b && find(b, id);
    ev.handled = true;
    if (m) erase(b, m);
  });
  kiwi.on('irc.raw.FAIL', (cmd, ev) => {
    if ((ev.params || [])[0] !== 'REDACT') return;
    ev.handled = true;
    BK.toast('Il server non ha eliminato il messaggio: forse è troppo vecchio.');
  });

  // ================================================================ menu del messaggio
  let menu = null;
  function closeMenu() {
    if (!menu) return;
    const { node, row } = menu;
    menu = null;
    node.remove();
    row.classList.remove('bk-held');
  }
  const line = (icon, text, run) => {
    const x = document.createElement('button');
    x.type = 'button';
    x.innerHTML = `<i class="fa ${icon}" aria-hidden="true"></i> `;
    x.append(text);
    x.onclick = () => { closeMenu(); run(); };
    return x;
  };
  function openMenu(b, m, row) {
    closeMenu();
    if (!canAct(b, m)) return;
    const node = document.createElement('div');
    node.id = 'bk-msgmenu';
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-label', 'Messaggio di ' + m.nick);
    const top = document.createElement('div');
    top.className = 'bk-quick';
    const has = m.tags['bk/react'] || {};
    const me = b.getNetwork().nick;
    for (const e of QUICK) {
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = e;
      x.setAttribute('aria-label', 'Reagisci ' + e);
      x.setAttribute('aria-pressed', String((has[e] || []).some((w) => low(w) === low(me))));
      x.onclick = () => { closeMenu(); react(b, m, e); };
      top.append(x);
    }
    node.append(top);
    const names = Object.entries(has);
    if (names.length) {
      const p = document.createElement('p');
      p.textContent = names.map(([e, who]) => `${e} ${who.join(', ')}`).join('   ');
      node.append(p);
    }
    node.append(line('fa-reply', 'Rispondi', () => choose(b, m)));
    const g = gist(m, null);
    if (!g.icon) node.append(line('fa-files-o', 'Copia il testo', () => navigator.clipboard.writeText(strip(m.message)).then(() => BK.toast('Testo copiato.'), () => BK.toast('Il browser non permette di copiare.'))));
    const file = BK.savable(m);
    if (file) node.append(line('fa-download', file.text, file.run));
    if (mine(b, m)) node.append(line('fa-trash-o', 'Elimina', () => remove(b, m)));
    else if (BK.reportUser) node.append(line('fa-flag-o', 'Segnala ' + m.nick, () => BK.reportUser(b.getNetwork(), m.nick, { buffer: b, message: m })));
    document.body.append(node);
    const r = row.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    const below = r.bottom + 6;
    node.style.top = Math.max(8, below + box.height < innerHeight - 8 ? below : Math.min(r.top, innerHeight) - box.height - 6) + 'px';
    // accanto al messaggio: nelle bolle sotto quella toccata, a sinistra se ricevuta e a destra se propria; senza bolle
    // sotto i pulsanti, che stanno a destra (sul telefono sotto il testo)
    const part = row.querySelector('.kiwi-messagelist-modern-right') || row;
    const p = part.getBoundingClientRect();
    const bubble = row.classList.contains('bk-dm') && /^Bolle/.test(kiwi.themes.currentTheme().name);
    const right = bubble ? row.classList.contains('bk-out') : !BK.touch();
    const x = right ? (bubble ? p.right : r.right - 8) - box.width : p.left;
    node.style.left = Math.max(8, Math.min(x, innerWidth - box.width - 8)) + 'px';
    row.classList.add('bk-held');
    menu = { node, row };
    top.firstChild.focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', (e) => { if (menu && !menu.node.contains(e.target)) closeMenu(); }, true);
  document.addEventListener('keydown', (e) => { if (menu && e.key === 'Escape') { e.stopPropagation(); closeMenu(); } }, true);
  window.addEventListener('resize', closeMenu);
  state.$watch('ui.active_buffer', closeMenu);
  state.$watch(() => state.getActiveBuffer(), closeMenu);

  // chiamate da reply.js
  BK.msg.heart = (b, m) => { // vero se il cuoricino e' stato messo, non tolto
    if (!canAct(b, m)) return false;
    const mineNow = () => ((m.tags['bk/react'] || {})['❤️'] || []).some((x) => low(x) === low(b.getNetwork().nick));
    react(b, m, '❤️');
    return mineNow();
  };
  BK.msg.menu = openMenu; // tocco lungo
  BK.msg.draw = ({ h, root, ml, m, after }) => {
    const b = ml.buffer;
    if (bus.n < 0 || !canAct(b, m)) return;
    const all = Object.entries(m.tags['bk/react'] || {});
    if (all.length) {
      const me = low(b.getNetwork().nick);
      after(root, h('div', { staticClass: 'bk-reacts' }, all.map(([e, who]) => h('button', {
        key: e,
        class: { own: who.some((x) => low(x) === me) },
        attrs: { type: 'button', title: who.join(', '), 'aria-label': `${e} ${who.length}: ${who.join(', ')}` },
        on: { click: quiet(() => react(b, m, e)), dblclick: (ev) => ev.stopPropagation() },
      }, [e + (who.length > 1 ? ' ' + who.length : '')]))));
    }
    root.children.push(h('button', {
      key: 'bk-more',
      staticClass: 'bk-reply bk-smile',
      attrs: { type: 'button', title: 'Reagisci, copia, elimina…', 'aria-label': 'Reazioni e altro sul messaggio di ' + m.nick, 'aria-haspopup': 'dialog' },
      on: { click: quiet((e) => openMenu(b, m, e.target.closest('.bk-can'))), dblclick: (e) => e.stopPropagation() },
    }, [h('i', { staticClass: 'fa fa-smile-o', attrs: { 'aria-hidden': 'true' } }, [])]));
  };
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/find.js
try {
// Better Kiwi web - menu della chat (tre puntini in alto), ricerca nei messaggi, chat silenziate.
// La ricerca guarda solo i messaggi che questo dispositivo ha gia': niente viene chiesto al server.
/* global kiwi, BK, KBLC */
kiwi.plugin('better-kiwi-cerca', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const { idOf, find, gist, flash } = BK.msg;
  const MOST = 200; // risultati mostrati
  const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); // "perche" trova "perché"
  const pad = (x) => String(x).padStart(2, '0');
  const two = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
  function when(t) {
    const d = new Date(t);
    return d.toDateString() === new Date().toDateString() ? two(d) : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + two(d);
  }
  const real = (b) => !!b && (b.isChannel() || (b.isQuery() && !BK.isService(b.name)));

  // ================================================================ ricerca
  const replyOf = (m) => (m.tags && (m.tags['+reply'] || m.tags['+draft/reply'])) || '';
  // testo che si vede davvero: il codice delle foto e dei file non conta
  function textOf(b, m) {
    const g = gist(m, find(b, replyOf(m)));
    return g.icon ? g.text : String(BK.msg.strip(m.message));
  }
  function search(b, words) {
    return b.getMessages().filter((m) => ['privmsg', 'action', 'notice'].includes(m.type) && m.nick && !m.ignore
      && !(m.tags && (m.tags['bk/gone'] || m.tags['bk/off'])) && !(m.nick !== b.getNetwork().nick && BK.isBlocked(m.nick)))
      .map((m) => ({ b, m, text: textOf(b, m) }))
      .filter((x) => { const t = fold(x.m.nick + ' ' + x.text); return words.every((w) => t.includes(w)); });
  }
  // pezzo di testo attorno alla parola trovata, diviso in [prima, trovata, dopo]
  function piece(text, word) {
    const flat = Array.from(text, fold); // un pezzo per lettera: le posizioni restano quelle del testo vero
    const chars = Array.from(text);
    let at = -1;
    for (let i = 0; i < flat.length && at < 0; i++) if (flat.slice(i, i + word.length).join('').startsWith(word)) at = i;
    if (at < 0) return [chars.slice(0, 120).join(''), '', ''];
    const from = Math.max(0, at - 30);
    let len = 0;
    for (let n = 0; n < word.length; len++) n += flat[at + len].length;
    return [(from ? '…' : '') + chars.slice(from, at).join(''), chars.slice(at, at + len).join(''), chars.slice(at + len, at + len + 90).join('')];
  }
  const Find = Vue.extend({
    data: () => ({ on: false, home: null, all: false, text: '', hits: [], total: 0, at: -1, list: true }),
    computed: {
      buffer: () => state.getActiveBuffer(),
      words() { return fold(this.text).split(/\s+/).filter(Boolean); },
      asked() { return this.words.join('').length > 1; },
      say() {
        if (!this.asked) return 'Scrivi almeno due lettere. La ricerca guarda i messaggi presenti su questo dispositivo.';
        if (!this.total) return 'Nessun messaggio trovato' + (this.all ? '.' : ' in questa chat.');
        return (this.total === 1 ? '1 messaggio trovato' : this.total + ' messaggi trovati') + (this.total > this.hits.length ? ', ecco i più recenti.' : '.');
      },
    },
    watch: {
      text() { clearTimeout(this.t); this.t = setTimeout(this.run, 200); },
      all() { this.run(); this.list = true; },
      buffer(b) { if (this.on && !this.jumping && b !== this.home) this.close(); },
    },
    template: `<div v-if="on" id="bk-find" role="search" aria-label="Cerca nei messaggi" @keydown.esc="close">
      <header><input ref="box" v-model="text" type="search" enterkeyhint="search" autocomplete="off" placeholder="Cerca nei messaggi" aria-label="Cerca nei messaggi" @focus="list = true" @keydown.enter="enter">
        <template v-if="at >= 0 && hits.length > 1"><button type="button" aria-label="Messaggio più vecchio" :disabled="at >= hits.length - 1" @click="go(at + 1)"><i class="fa fa-chevron-up" aria-hidden="true"></i></button>
        <button type="button" aria-label="Messaggio più recente" :disabled="at < 1" @click="go(at - 1)"><i class="fa fa-chevron-down" aria-hidden="true"></i></button></template>
        <button type="button" class="bk-find-x" aria-label="Chiudi la ricerca" @click="close">×</button></header>
      <p v-if="!list && at >= 0" class="bk-find-at"><span>{{ at + 1 }} di {{ hits.length }}</span> <button type="button" @click="list = true">Mostra l'elenco</button></p>
      <template v-if="list"><div class="bk-times"><button type="button" :aria-pressed="String(!all)" @click="all = false">Questa chat</button><button type="button" :aria-pressed="String(all)" @click="all = true">Tutte le chat</button></div>
        <p role="status">{{ say }}</p>
        <ul v-if="hits.length"><li v-for="(h, i) in hits" :key="h.b.id + '/' + h.m.id"><button type="button" :class="{ on: i === at }" @click="go(i)"><span class="bk-find-who"><b>{{ h.m.nick }}</b><template v-if="all"> in {{ h.b.name }}</template><time>{{ when(h.m.time) }}</time></span><span class="bk-find-text">{{ h.cut[0] }}<mark v-if="h.cut[1]">{{ h.cut[1] }}</mark>{{ h.cut[2] }}</span></button></li></ul></template></div>`,
    methods: {
      when,
      open(all) {
        BK.closePop();
        Object.assign(this, { on: true, home: state.getActiveBuffer(), all: !!all, text: '', hits: [], total: 0, at: -1, list: true });
        this.$nextTick(() => this.$refs.box.focus());
      },
      close() { this.on = false; this.hits = []; this.text = ''; },
      run() {
        clearTimeout(this.t);
        this.at = -1;
        if (!this.asked || !this.on) { this.hits = []; this.total = 0; return; }
        const where = this.all ? state.networks.flatMap((n) => n.buffers.filter(real)) : [this.home];
        const found = where.flatMap((b) => search(b, this.words)).sort((a, b) => b.m.time - a.m.time);
        this.total = found.length;
        // congelati: Vue non deve seguire ogni messaggio
        this.hits = found.slice(0, MOST).map((h) => Object.freeze(Object.assign(h, { cut: piece(h.text, this.words.find((w) => fold(h.text).includes(w)) || '\n') })));
      },
      enter() { this.run(); if (this.hits.length) this.go(0); },
      go(i) {
        const h = this.hits[i];
        if (!h) return;
        this.at = i;
        this.list = false;
        if (this.$refs.box) this.$refs.box.blur();
        const move = state.getActiveBuffer() !== h.b;
        this.jumping = true;
        if (move) state.setActiveBuffer(h.b.networkid, h.b.name);
        this.home = h.b;
        // una chat appena aperta scende da sola all'ultimo messaggio: aspetto che abbia finito
        setTimeout(() => {
          this.jumping = false;
          if (state.getActiveBuffer() !== h.b) return;
          state.$emit('messagelist.scrollto', { id: h.m.id });
          const box = document.querySelector('.kiwi-messagelist');
          if (box) setTimeout(() => flash(box, h.m), 250);
        }, move ? 400 : 60);
      },
    },
  });
  const view = new Find().$mount(document.body.appendChild(document.createElement('div')));
  BK.find = (all) => view.open(all);
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !e.shiftKey || e.key.toLowerCase() !== 'f' || !real(state.getActiveBuffer())) return;
    e.preventDefault(); // Ctrl+F resta al browser
    view.open(false);
  });

  // ================================================================ menu della chat
  const Menu = Vue.extend({
    data: () => ({ on: false, mode: '', nick: '', block: null, top: 0, right: 0 }),
    computed: {
      b: () => state.getActiveBuffer(),
      query() { return !!this.b && this.b.isQuery(); },
      tunes: () => !!BK.radio,
      quiet() { return BK.muted(this.b); },
      until() { const t = BK.mutedUntil(this.b); return t ? 'fino alle ' + when(t).replace(' ', ', ') : 'finché non riattivi'; },
      passed() { return BK.passedNick(this.nick); },
      // quanto dura il blocco a mano: si sceglie nel pannello, 0 = per sempre
      lasts() {
        const h = this.on ? KBLC.sanitizeSettings(BK.read(KBLC.KEYS.SETTINGS)).hours.manuale : 0;
        return !h ? 'per sempre' : h % 24 ? 'per ' + h + ' ore' : h === 24 ? 'per 1 giorno' : 'per ' + h / 24 + ' giorni';
      },
      // il blocco segue la connessione: chi non e' registrato puo' tornare da un'altra
      guest() { const u = this.b && this.nick && state.getUser(this.b.networkid, this.nick); return !!u && !u.account; },
      reg() {
        if (!this.query) return null;
        const n = this.b.getNetwork();
        return { si: ['fa-check-circle', 'Nick registrato'], altro: ['fa-exclamation-triangle', 'Accesso non fatto: potrebbe non essere la stessa persona'], no: ['fa-user-o', BK.home ? 'Nick non registrato' : 'Nessun accesso'] }[BK.standing(n, state.getUser(n.id, this.b.name))];
      },
    },
    watch: { b() { this.on = false; } },
    template: `<div v-if="on" id="bk-more" role="menu" aria-label="Menu della chat" :style="{ top: top + 'px', right: right + 'px' }" @keydown.esc="shut" @keydown.down.prevent="step(1)" @keydown.up.prevent="step(-1)">
      <template v-if="mode === 'block'">
        <p>{{ nick }}</p>
        <button v-if="passed" type="button" role="menuitem" class="bk-how-pass" @click="resume"><i class="fa fa-check" aria-hidden="true"></i> <span>Riprendi a chattare<small>Non la ignori più</small></span></button>
        <button v-else type="button" role="menuitem" class="bk-how-pass" @click="pass"><i class="fa fa-times" aria-hidden="true"></i> <span>Ignora per 24 ore<small>La chat sparisce in silenzio: l'altra persona non lo sa</small></span></button>
        <button type="button" role="menuitem" class="bk-how-block" @click="ban"><i class="fa fa-ban" aria-hidden="true"></i> <span>Blocca {{ lasts }}<small>Non può più scriverti e riceve l'avviso di blocco</small></span></button>
        <small v-if="guest">Non risulta registrato: potrebbe tornare con un altro nome.</small></template>
      <template v-else-if="mode === 'times'"><p>Silenzia {{ b.name }}</p>
        <button type="button" role="menuitem" @click="mute(1)">Per 1 ora</button><button type="button" role="menuitem" @click="mute(8)">Per 8 ore</button><button type="button" role="menuitem" @click="mute(0)">Finché non riattivo</button>
        <small>Niente suono, vibrazione e notifiche. I messaggi arrivano lo stesso e il numero di quelli da leggere resta.</small></template>
      <template v-else>
        <p v-if="reg" class="bk-more-reg"><i class="fa" :class="reg[0]" aria-hidden="true"></i> {{ reg[1] }}</p>
        <button type="button" role="menuitem" @click="find"><i class="fa fa-search" aria-hidden="true"></i> Cerca nella chat</button>
        <button v-if="quiet" type="button" role="menuitem" @click="mute(null)"><i class="fa fa-bell" aria-hidden="true"></i> <span>Riattiva gli avvisi<small>Silenziata {{ until }}</small></span></button>
        <button v-else type="button" role="menuitem" @click="mode = 'times'; first()"><i class="fa fa-bell-slash" aria-hidden="true"></i> Silenzia gli avvisi</button>
        <template v-if="query">
          <button type="button" role="menuitem" @click="play"><i class="fa fa-gamepad" aria-hidden="true"></i> Gioca: Tris o Forza 4</button>
          <button type="button" role="menuitem" @click="press('exportChat')"><i class="fa fa-download" aria-hidden="true"></i> Esporta la chat</button>
          <button type="button" role="menuitem" @click="press('harass')"><i class="fa fa-exclamation-triangle" aria-hidden="true"></i> <span>Segna come molestia<small>Salva la chat, avvisa e blocca</small></span></button>
        </template>
        <button v-if="tunes" type="button" role="menuitem" @click="radio"><i class="fa fa-headphones" aria-hidden="true"></i> Radio di SimosNap</button>
        <button type="button" role="menuitem" @click="share"><i class="fa fa-share-alt" aria-hidden="true"></i> Condividi con gli amici</button>
      </template></div>`,
    methods: {
      flip(at, block, nick) {
        if (this.on && this.back === at) { this.shut(); return; }
        const r = at.getBoundingClientRect();
        this.back = at;
        Object.assign(this, { on: true, mode: block ? 'block' : '', block, nick: nick || this.b.name, top: Math.max(8, Math.min(window.innerHeight - 250, Math.round(r.bottom + 4))), right: Math.max(8, Math.min(window.innerWidth - Math.min(290, window.innerWidth - 16) - 8, Math.round(window.innerWidth - r.right))) });
        this.first();
      },
      first() { this.$nextTick(() => this.$el.querySelector('button').focus({ preventScroll: true })); },
      step(by) {
        const all = [...this.$el.querySelectorAll('button')];
        all[(all.indexOf(document.activeElement) + by + all.length) % all.length].focus({ preventScroll: true });
      },
      shut() { this.on = false; if (this.back && this.back.isConnected) this.back.focus({ preventScroll: true }); },
      pass() { this.on = false; BK.pass(this.b.getNetwork(), this.nick); },
      resume() { this.on = false; BK.resume(this.nick); },
      ban() { this.on = false; this.block(); },
      find() { this.on = false; BK.find(false); },
      share() { this.on = false; BK.share(); },
      radio() { this.on = false; BK.radio(); },
      play() { this.on = false; BK.tris(this.b.getNetwork(), this.b.name); },
      press(what) { this.on = false; BK.page.hbtn[what].click(); },
      mute(hours) {
        const { b } = this;
        BK.mute(b, hours);
        this.on = false;
        BK.toast(hours === null ? 'Avvisi di ' + b.name + ' riattivati.' : b.name + ' non ti avvisa più' + (hours ? ' per ' + (hours === 1 ? '1 ora' : hours + ' ore') : '') + '.', false, hours === null ? undefined : { label: 'Annulla', run: () => BK.mute(b, null) });
      },
    },
  });
  const menu = new Menu().$mount(document.body.appendChild(document.createElement('div')));
  document.addEventListener('pointerdown', (e) => { if (menu.on && !e.target.closest('#bk-more, .bk-more-go, .kbl-hbtn, .bk-act-block')) menu.on = false; });
  window.addEventListener('resize', () => { menu.on = false; });

  BK.askHow = (at, block, nick) => menu.flip(at, block, nick); // pulsanti Blocca: in alto e nella scheda utente

  const More = {
    template: `<div v-if="on" class="bk-head bk-more-go-box"><a class="bk-more-go" role="button" tabindex="0" title="Altro: cerca, silenzia…" aria-label="Altro: cerca, silenzia" aria-haspopup="menu" @click="go" @keydown.enter.prevent="go" @keydown.space.prevent="go"><i class="fa fa-ellipsis-v" aria-hidden="true"></i><i v-if="quiet" class="fa fa-bell-slash bk-hush" title="Chat silenziata" aria-label="Chat silenziata"></i></a></div>`,
    computed: { on: () => real(state.getActiveBuffer()), quiet: () => BK.muted(state.getActiveBuffer()) },
    methods: { go(e) { menu.flip(e.currentTarget); } },
  };
  kiwi.addUi('header_channel', More);
  kiwi.addUi('header_query', More);
  // nella testata stretta restano nick, Blocca, Amico, scheda e questo menu: gli altri pulsanti sono qui dentro (client.css)

  // campanella barrata nella lista a sinistra
  const style = document.head.appendChild(document.createElement('style'));
  const draw = () => {
    const names = state.networks.flatMap((n) => n.buffers).filter((b) => BK.muted(b)).map((b) => `.kiwi-statebrowser-channel[data-name="${CSS.escape(b.name.toLowerCase())}"] .kiwi-statebrowser-channel-name::after`);
    style.textContent = names.length ? names.join(',\n') + ' { content: "\\f1f6"; margin-left: 6px; font: 12px FontAwesome; opacity: .75; }' : '';
  };
  new Vue({ computed: { which: () => state.networks.flatMap((n) => n.buffers).filter((b) => BK.muted(b)).map((b) => b.name).join() }, watch: { which: { immediate: true, handler: draw } } }); // eslint-disable-line no-new
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/keys.js
try {
// Better Kiwi web - scorciatoie da tastiera, solo al computer: cambio chat, "Vai a…", chat nuove, amico, blocca, chiudi.
// Tasti scelti fuori da quelli dei browser: Alt+Maiusc con T, I, A, N, C, X, W, P e Z li usa gia' Chrome, Ctrl+K e Ctrl+B sono di Kiwi.
/* global kiwi, BK, KBLC */
kiwi.plugin('better-kiwi-tasti', (kiwi) => {
  'use strict';
  if (BK.handheld()) return; // non touch(): i portatili con lo schermo touch hanno la tastiera
  const { state, Vue } = kiwi;
  const MOST = 8; // righe mostrate in "Vai a…"
  const low = (s) => String(s || '').toLowerCase();
  const fold = (s) => low(String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  const mac = /Mac/.test(navigator.platform || '');
  const alt = mac ? 'Opzione' : 'Alt';

  // l'elenco che si legge nel pannello (build.mjs)
  BK.keys = [
    [alt + ' + ↓ o ↑', 'Chat successiva o precedente'],
    [alt + ' + Maiusc + ↓ o ↑', 'Solo le chat con messaggi da leggere'],
    [alt + ' + Maiusc + V', 'Vai a: scrivi due lettere del nick e premi Invio'],
    [alt + ' + Maiusc + R', 'Rispondi alle chat nuove: Invio accetta, Canc ignora'],
    [alt + ' + Maiusc + M', 'Aggiungi agli amici, o togli'],
    [alt + ' + Maiusc + B', 'Blocca: chiede prima come'],
    [alt + ' + Maiusc + Q', 'Chiudi la chat privata'],
    [alt + ' + Maiusc + K', 'Apri o chiudi questo pannello'],
    [(mac ? 'Cmd' : 'Ctrl') + ' + Maiusc + F', 'Cerca nella chat'],
    [(mac ? 'Cmd' : 'Ctrl') + ' + O', 'Apri o chiudi le opzioni'],
    ['Maiusc + Invio', 'Vai a capo senza mandare'],
  ];

  // ================================================================ chat
  const real = (b) => b.isChannel() || (b.isQuery() && !BK.isService(b.name));
  const chats = () => state.networks.flatMap((n) => n.buffers).filter((b) => real(b) && !BK.passed(b) && !(b.isQuery() && BK.isBlocked(b.name)));
  // Nell'ordine in cui si vedono a sinistra. I gruppi (amici, in conversazione, nuovi) sono messi in fila da page.js con
  // lo stile "order": l'ordine degli elementi nella pagina resta quello di Kiwi e qui non va usato da solo.
  // shown: solo quelle visibili, senza i gruppi e le sezioni chiusi. Altrimenti anche loro, al loro posto o in fondo.
  function inOrder(shown) {
    const at = new Map();
    [...document.querySelectorAll('.kiwi-statebrowser-buffers')].forEach((box, s) => {
      [...box.querySelectorAll('.kiwi-statebrowser-channel[data-name]')].forEach((e, i) => {
        const row = e.closest('[style*="order"]');
        at.set(e.dataset.name, { place: s * 1e6 + (row && box.contains(row) ? Number(row.style.order) * 1000 : 0) + i, hidden: !!e.closest('.kbl-hidden') });
      });
    });
    const now = state.getActiveBuffer();
    const place = (b) => (at.has(low(b.name)) ? at.get(low(b.name)).place : 1e9);
    return chats().filter((b) => !shown || !at.size || b === now || (at.has(low(b.name)) && !at.get(low(b.name)).hidden))
      .map((b, i) => ({ b, i })).sort((x, y) => place(x.b) - place(y.b) || x.i - y.i).map((x) => x.b);
  }
  // di nuovo pronti a scrivere, col cursore in fondo a quello che c'era
  function write() {
    setTimeout(() => {
      const e = document.querySelector('.kiwi-ircinput-editor');
      if (!e || view.mode || document.querySelector('.bk-modal')) return;
      e.focus();
      window.getSelection().selectAllChildren(e);
      window.getSelection().collapseToEnd();
    }, 60);
  }
  function go(b) {
    state.$emit('active.component', null); // se sono aperte le opzioni
    state.setActiveBuffer(b.networkid, b.name);
    write();
  }
  function move(by, unread) {
    const all = inOrder(!unread);
    const now = state.getActiveBuffer();
    const at = all.indexOf(now);
    for (let i = 1; i <= all.length; i++) {
      const b = all[(((at < 0 && by < 0 ? 0 : at) + by * i) % all.length + all.length) % all.length];
      if (b !== now && (!unread || b.flag('unread'))) { go(b); return; }
    }
    if (unread) BK.toast('Nessuna chat con messaggi da leggere.');
  }
  const used = []; // ultime chat guardate, la piu' recente per prima
  state.$watch(() => state.getActiveBuffer(), (b) => {
    if (!b) return;
    const i = used.indexOf(b.id);
    if (i >= 0) used.splice(i, 1);
    used.unshift(b.id);
  }, { immediate: true });

  // ================================================================ finestra: "Vai a…" e chat nuove
  const preview = (b) => { const m = b.getMessages().filter((x) => ['privmsg', 'action'].includes(x.type) && low(x.nick) === low(b.name)).pop(); return m ? BK.msg.gist(m).text || BK.msg.strip(m.message) : ''; };
  const View = Vue.extend({
    data: () => ({ mode: '', text: '', at: 0, last: null }),
    computed: {
      rows() {
        if (this.mode === 'nuove') {
          return inOrder().filter((b) => b.isQuery() && BK.fresh(b)).map((b) => ({ key: 'c' + b.id, name: b.name, note: preview(b), b }))
            .concat(BK.gate.asks.map((a) => ({ key: a.id, name: a.nick, note: a.msgs[a.msgs.length - 1].message, a })));
        }
        if (!this.mode) return [];
        const now = state.getActiveBuffer();
        const n = state.getActiveNetwork();
        const word = fold(this.text.trim()).replace(/^#/, '');
        const rank = (b) => (b.flag('unread') ? -1 : 0) || (used.includes(b.id) ? used.indexOf(b.id) : 1e6);
        const open = chats().filter((b) => b !== now).sort((x, y) => rank(x) - rank(y))
          .map((b) => ({ key: 'c' + b.id, name: b.name, note: b.flag('unread') ? b.flag('unread') + ' da leggere' : '', b }));
        if (!word) return open.slice(0, MOST);
        const taken = new Set(open.map((r) => low(r.name)).concat(low(n.nick), now ? low(now.name) : ''));
        const more = (names, note) => names.filter((x) => !taken.has(low(x)) && !BK.isBlocked(x) && taken.add(low(x))).map((x) => ({ key: 'n' + low(x), name: x, note }));
        const friends = more(KBLC.sanitizeState(BK.read(KBLC.KEYS.STATE)).friends.map((f) => f.nick), 'tra gli amici');
        const here = now && now.isChannel() ? more(Object.values(now.users).map((u) => u.nick), 'in ' + now.name) : [];
        // prima chi comincia con quelle lettere, poi chi le ha dentro; a parita', le chat gia' aperte
        const bare = (r) => fold(r.name).replace(/^#/, '');
        return open.concat(friends, here).filter((r) => bare(r).includes(word)).map((r, i) => ({ r, i, s: bare(r).startsWith(word) ? 0 : 1 }))
          .sort((x, y) => x.s - y.s || x.i - y.i).map((x) => x.r).slice(0, MOST);
      },
    },
    watch: {
      text() { this.at = 0; },
      rows(v) {
        if (this.at >= v.length) this.at = Math.max(0, v.length - 1);
        if (this.mode === 'nuove' && !v.length) this.end();
      },
      at() { this.$nextTick(() => { const e = this.mode && this.$el.querySelector('[aria-selected=true]'); if (e) e.scrollIntoView({ block: 'nearest' }); }); },
    },
    template: `<div v-if="mode" class="bk-go-back" @pointerdown.self="close"><div id="bk-goto" role="dialog" :aria-label="mode === 'vai' ? 'Vai a una chat' : 'Chat nuove'" @keydown="key">
      <input v-if="mode === 'vai'" ref="box" v-model="text" type="text" role="combobox" aria-expanded="true" aria-controls="bk-goto-list" :aria-activedescendant="rows.length ? 'bk-goto-' + at : null" autocomplete="off" spellcheck="false" placeholder="Vai a… (nick o canale)" aria-label="Vai a: scrivi un nick o un canale">
      <h2 v-else>Chat nuove: {{ rows.length }}</h2>
      <ul id="bk-goto-list" ref="list" role="listbox" tabindex="-1" :aria-label="mode === 'vai' ? 'Chat' : 'Chat nuove'" :aria-activedescendant="rows.length ? 'bk-goto-' + at : null">
        <li v-for="(r, i) in rows" :id="'bk-goto-' + i" :key="r.key" role="option" :aria-selected="String(i === at)" @click="at = i; pick()"><b>{{ r.name }}</b><small>{{ r.note }}</small></li></ul>
      <p v-if="!rows.length">Nessuna chat e nessuna persona con questo nome.</p>
      <footer v-if="mode === 'vai'"><span><kbd>↑</kbd> <kbd>↓</kbd> scegli</span><span><kbd>Invio</kbd> apri</span><span><kbd>Esc</kbd> chiudi</span></footer>
      <footer v-else><button type="button" class="yes" @click="pick"><kbd>Invio</kbd> Accetta</button><button type="button" @click="refuse"><kbd>Canc</kbd> {{ rows[at] && rows[at].a ? 'Rifiuta' : 'Ignora' }}</button><button type="button" @click="close"><kbd>Esc</kbd> Dopo</button></footer></div></div>`,
    methods: {
      show(mode) {
        BK.closePop();
        Object.assign(this, { mode, text: '', at: 0, last: null });
        if (mode === 'nuove' && !this.rows.length) { this.mode = ''; BK.toast('Nessuna chat nuova.'); write(); return; }
        this.$nextTick(() => (this.$refs.box || this.$refs.list).focus());
      },
      close() { this.mode = ''; write(); },
      // finite le chat nuove si apre l'ultima accettata
      end() {
        const b = this.last && state.getBufferByName(this.last.net, this.last.nick);
        this.mode = '';
        if (b) go(b); else write();
      },
      pick() {
        const r = this.rows[this.at];
        if (!r) return;
        if (this.mode === 'vai') {
          this.mode = '';
          go(r.b || state.addBuffer(state.getActiveNetwork().id, r.name));
          return;
        }
        this.last = r.a ? { net: r.a.net, nick: r.name } : { net: r.b.networkid, nick: r.name };
        if (r.a) BK.answer(r.a, true);
        else BK.resume(r.name);
        this.$refs.list.focus();
      },
      refuse() {
        const r = this.rows[this.at];
        if (!r) return;
        if (r.a) BK.answer(r.a, false);
        else BK.pass(r.b.getNetwork(), r.name);
        this.$refs.list.focus();
      },
      key(e) {
        const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        e.stopPropagation(); // Kiwi porterebbe il cursore nel campo dei messaggi
        if (by && this.rows.length) this.at = (this.at + by + this.rows.length) % this.rows.length;
        else if (e.key === 'Escape') this.close();
        else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && !e.repeat) this.pick();
        else if (this.mode === 'nuove' && (e.key === 'Delete' || e.key === 'Backspace') && !e.repeat) this.refuse();
        else return;
        e.preventDefault();
      },
    },
  });
  const view = new View().$mount(document.body.appendChild(document.createElement('div')));

  // ================================================================ tasti
  // il pulsante in alto fa gia' tutto: conferma, avviso, connessione caduta
  const press = (what) => { BK.page.hbtn[what].click(); };
  const alone = (run) => () => {
    const b = state.getActiveBuffer();
    if (b && b.isQuery() && !BK.isService(b.name)) run(b);
    else BK.toast('Questa scorciatoia vale nelle chat private.');
  };
  const LETTERS = {
    v: () => view.show('vai'),
    r: () => view.show('nuove'),
    m: alone(() => press('friend')),
    b: alone(() => press('block')),
    q: alone((b) => { BK.shutChat(b); write(); }),
  };
  function onKey(e) {
    if (!e.altKey || e.ctrlKey || e.metaKey || (e.getModifierState && e.getModifierState('AltGraph')) || !state.getActiveNetwork() || !document.querySelector('.kiwi-statebrowser')) return;
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    // con Alt il tasto puo' dare un simbolo (Mac): allora conta la posizione
    const letter = /^[a-z]$/i.test(e.key) ? low(e.key) : low((/^Key([A-Z])$/.exec(e.code) || [])[1]);
    const run = by ? () => move(by, e.shiftKey) : e.shiftKey && Object.prototype.hasOwnProperty.call(LETTERS, letter) && LETTERS[letter];
    if (!run || (by && e.target.tagName === 'SELECT')) return; // Alt+freccia apre i menu a tendina
    e.preventDefault();
    e.stopPropagation();
    const photo = document.getElementById('bk-once'); // a tutto schermo; nel suo messaggio non da' fastidio
    if (document.querySelector('.bk-modal, #bk-viewer') || (photo && getComputedStyle(photo).position === 'fixed') || (by && view.mode)) return; // prima si chiude la finestra aperta
    if (e.repeat && !by) return;
    run();
  }
  window.addEventListener('keydown', onKey, true);
  BK.onKey = onKey; // anche dal pannello, che e' una cornice (client.js)
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/vroom.js
try {
// Better Kiwi web - la videochiamata di SimosNap (VRoom, un Jitsi su vroom.simosnap.com), solo in privato e solo su SimosNap.
// Stesso formato del loro Kiwi (plugin-conference.js, letto il 26/12/2026), quindi vale anche con chi usa quello:
// - permesso di entrare: comando EXTJWT al server della chat; - stanza: impronta dei due nick, uguale per tutti e due;
// - invito: "ACTION" con l'etichetta +kiwiirc.com/conference, mandato solo dopo essere entrati.
// Si apre in un riquadro e non in un'altra scheda: sul telefono la chat in secondo piano perderebbe il collegamento.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-vroom', (kiwi) => {
  'use strict';
  const { state } = kiwi;
  const HOST = 'vroom.simosnap.com';
  const APP = 'irc.simosnap.com';
  const TAG = '+kiwiirc.com/conference';
  const INVITE = 'ti invita a una videochiamata. Si apre dal Kiwi di SimosNap o da Better Kiwi.';
  let call = null; // { b, box, api, look: '' | 'small' | 'wide', timer, room }

  // impronta letta dall'ultimo byte, in base 36 dalla cifra piu' piccola, ultime 16: come nel loro Kiwi
  async function roomOf(n, b) {
    const text = APP + '/' + [n.nick, b.name].sort().join('+');
    let v = 0n;
    for (const x of new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).reverse()) v = v * 256n + BigInt(x);
    return 'q-' + Array.from(v.toString(36)).reverse().join('').slice(-16);
  }
  function permit(n) {
    return new Promise((ok, no) => {
      let token = '';
      const end = (f, x) => {
        clearTimeout(timer);
        kiwi.off('irc.raw.EXTJWT', part);
        kiwi.off('irc.raw.421', unknown);
        f(x);
      };
      function part(cmd, ev, from) {
        if (from !== n) return;
        ev.handled = true;
        const p = ev.params || [];
        const more = p[2] === '*';
        token += (more ? p[3] : p[2]) || '';
        if (!more) end(token ? ok : no, token || new Error('SimosNap non ha dato il permesso'));
      }
      function unknown(cmd, ev, from) {
        if (from !== n || (ev.params || [])[1] !== 'EXTJWT') return;
        ev.handled = true;
        end(no, new Error('SimosNap non ha dato il permesso'));
      }
      const timer = setTimeout(() => end(no, new Error('SimosNap non risponde')), 10000);
      kiwi.on('irc.raw.EXTJWT', part);
      kiwi.on('irc.raw.421', unknown);
      n.ircClient.raw('EXTJWT', '*');
    });
  }
  let lib = null;
  function library() {
    if (!lib) {
      lib = new Promise((ok, no) => {
        const s = document.createElement('script');
        s.src = 'bk/lib/jitsi-external.js';
        s.onload = ok;
        s.onerror = () => { lib = null; no(new Error('pezzo della pagina non caricato')); };
        document.head.appendChild(s);
      });
    }
    return lib;
  }

  // ================================================================ il riquadro
  // Di partenza sta in cima alla conversazione e i messaggi si accorciano di altrettanto, come per i giochi (--bk-video, client.css):
  // non copre niente e si continua a scrivere. L'altezza si regola dal bordo sotto. Dal computer si puo' anche staccare: diventa
  // una finestra da spostare e ridimensionare da ogni lato. Non va mai spostato nella pagina: l'iframe ripartirebbe da capo.
  const KEY = 'videochiamata_v1'; // { part: quota dell'altezza dei messaggi, free: staccata, box: [x, y, larghezza, altezza] }
  const BAR = 40;
  const touch = window.matchMedia('(pointer: coarse)');
  const saved = Object.assign({ part: 0.5, free: false, box: null }, BK.read(KEY));
  const keep = () => BK.write(KEY, saved);
  const clamp = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v));
  const narrow = () => window.innerWidth <= 769;
  const space = { top: 0, left: 0 };
  function reserve(top, left) {
    if (space.top === top && space.left === left) return;
    Object.assign(space, { top, left });
    const { style } = document.documentElement;
    style.setProperty('--bk-video', top + 'px');
    style.setProperty('--bk-video-lato', left + 'px');
    BK.keepBottom();
  }
  function put(box, x, y, w, h) {
    Object.assign(box.style, { left: Math.round(x) + 'px', top: Math.round(y) + 'px', width: Math.round(w) + 'px', height: Math.round(h) + 'px' });
  }
  function place() {
    if (!call) { reserve(0, 0); return; }
    const { box, look } = call;
    const list = document.querySelector('.kiwi-messagelist');
    const wrap = document.querySelector('.kiwi-wrap');
    // sul telefono l'elenco delle chat e la scheda utente coprono la conversazione: la chiamata continua, ma non si vede
    const drawer = narrow() && !!wrap && (wrap.classList.contains('kiwi-wrap--statebrowser-drawopen') || !!wrap.querySelector('.kiwi-container--sidebar-open'));
    const free = saved.free && !narrow() && !touch.matches;
    box.className = [look, free ? 'free' : 'dock', list ? '' : 'alone'].filter(Boolean).join(' ');
    box.style.visibility = drawer && look !== 'wide' ? 'hidden' : '';
    if (look === 'wide') { reserve(0, 0); box.removeAttribute('style'); return; }
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (free) {
      if (!saved.box) saved.box = [W - 496, 64, 480, 360];
      const w = clamp(saved.box[2], 280, W - 16);
      const h = look === 'small' ? BAR : clamp(saved.box[3], 200, H - 16);
      put(box, clamp(saved.box[0], 8, W - w - 8), clamp(saved.box[1], 8, H - h - 8), w, h);
      reserve(0, 0);
      return;
    }
    if (!list) { // pagina senza messaggi (server, elenco canali): in un angolo
      const w = Math.min(360, W - 24);
      put(box, W - w - 12, H - (look === 'small' ? BAR : 230) - 64, w, look === 'small' ? BAR : 230);
      reserve(0, 0);
      return;
    }
    const r = list.getBoundingClientRect();
    if (look !== 'small' && r.height < 330 && r.width > 520) { // telefono in orizzontale: a sinistra, i messaggi accanto
      const w = Math.round(r.width / 2);
      box.classList.add('side');
      put(box, r.left, r.top, w, r.height);
      reserve(0, w);
      return;
    }
    // tastiera del telefono aperta: la pagina scorre in su, il riquadro resta dove si vede e si fa piu' piccolo
    const v = window.visualViewport;
    const keys = !!v && touch.matches && v.scale < 1.05 && v.height < H - 120;
    const top = keys ? Math.max(r.top, v.offsetTop) : r.top;
    const room = (keys ? Math.min(r.bottom, v.offsetTop + v.height - 44) : r.bottom) - top;
    const playing = narrow() && BK.trisView && BK.trisView.g && !BK.trisView.g.small;
    const most = keys || playing ? room * 0.45 : room - 110; // almeno due o tre messaggi restano in vista
    call.room = room;
    const h = look === 'small' ? BAR : clamp(room * saved.part, 150, most);
    put(box, r.left, top, r.width, h);
    reserve(Math.round(top - r.top + h), 0);
  }
  // trascinare: il bordo sotto quando e' in alto; barra e bordi quando e' staccata
  function drag(e, side) {
    if (e.button || !call || call.look === 'wide') return;
    const { box } = call;
    const free = box.classList.contains('free');
    if (!free && side !== 's') return;
    e.preventDefault();
    const at = e.currentTarget;
    const from = { x: e.clientX, y: e.clientY, r: box.getBoundingClientRect() };
    at.setPointerCapture(e.pointerId);
    box.classList.add('moving'); // l'iframe non si prende il puntatore (client.css)
    const go = (m) => {
      const dx = m.clientX - from.x;
      const dy = m.clientY - from.y;
      const { r } = from;
      if (!free) saved.part = clamp((r.height + dy) / call.room, 0.15, 0.95);
      else if (!side) saved.box = [r.left + dx, r.top + dy, saved.box[2], saved.box[3]];
      else {
        const w = side.includes('e') ? Math.min(r.width + dx, window.innerWidth - 8 - r.left) : side.includes('w') ? Math.min(r.width - dx, r.right - 8) : r.width;
        const h = side.includes('s') ? Math.min(r.height + dy, window.innerHeight - 8 - r.top) : side.includes('n') ? Math.min(r.height - dy, r.bottom - 8) : r.height;
        const nw = Math.max(280, w);
        const nh = Math.max(200, h);
        saved.box = [side.includes('w') ? r.right - nw : r.left, side.includes('n') ? r.bottom - nh : r.top, nw, nh];
      }
      place();
      box.classList.add('moving');
    };
    const end = () => {
      at.removeEventListener('pointermove', go);
      box.classList.remove('moving');
      if (free) { const r = box.getBoundingClientRect(); saved.box = [r.left, r.top, call && call.look === 'small' ? saved.box[2] : r.width, call && call.look === 'small' ? saved.box[3] : r.height]; }
      keep();
    };
    at.addEventListener('pointermove', go);
    at.addEventListener('lostpointercapture', end, { once: true });
  }

  function close() {
    if (!call) return;
    const { api, box, timer } = call;
    call = null;
    clearInterval(timer);
    if (api) api.dispose();
    box.remove();
    place();
  }
  function frame(b) {
    const box = document.createElement('section');
    box.id = 'bk-vroom';
    box.setAttribute('aria-label', 'Videochiamata');
    const btn = (cls, icon, text) => `<button type="button" class="${cls}" title="${text}" aria-label="${text}"><i class="fa ${icon}" aria-hidden="true"></i></button>`;
    box.innerHTML = '<header><b></b>' + btn('off', 'fa-external-link', 'Stacca') + btn('less', 'fa-minus', 'Riduci') + btn('big', 'fa-expand', 'Allarga')
      + '<button type="button" class="end" title="Esci dalla videochiamata"><i class="fa fa-phone" aria-hidden="true"></i> Esci</button></header><div class="room"><p>Apro la stanza…</p></div>'
      + '<div class="grip" data-e="s" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="Altezza della videochiamata: trascina o usa le frecce su e giù" title="Trascina per regolare l\'altezza"><i></i></div>'
      + ['n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw'].map((s) => `<span class="edge" data-e="${s}"></span>`).join('');
    box.querySelector('b').textContent = 'Videochiamata con ' + b.name;
    box.querySelector('.end').onclick = close;
    const name = (cls, icon, text) => {
      const e = box.querySelector('.' + cls);
      e.title = text;
      e.setAttribute('aria-label', text);
      e.firstChild.className = 'fa ' + icon;
    };
    const show = (look) => {
      call.look = call.look === look ? '' : look;
      name('less', call.look === 'small' ? 'fa-chevron-down' : 'fa-minus', call.look === 'small' ? 'Riapri' : 'Riduci: la chiamata continua');
      name('big', call.look === 'wide' ? 'fa-compress' : 'fa-expand', call.look === 'wide' ? 'Rimpicciolisci' : 'Allarga');
      place();
    };
    const part = () => name('off', saved.free ? 'fa-arrow-up' : 'fa-external-link', saved.free ? 'Riporta in cima alla chat' : 'Stacca: finestra da spostare e ridimensionare');
    part();
    box.querySelector('.less').onclick = () => show('small');
    box.querySelector('.big').onclick = () => show('wide');
    box.querySelector('.off').onclick = () => { saved.free = !saved.free; keep(); part(); if (call.look) show(call.look); else place(); };
    box.querySelector('header').onpointerdown = (e) => { if (!e.target.closest('button')) drag(e, ''); };
    box.querySelectorAll('[data-e]').forEach((g) => { g.onpointerdown = (e) => drag(e, g.dataset.e); });
    const grip = box.querySelector('.grip');
    grip.onkeydown = (e) => {
      const by = { ArrowUp: -0.05, ArrowDown: 0.05 }[e.key];
      if (!by) return;
      e.preventDefault();
      saved.part = clamp(saved.part + by, 0.15, 0.95);
      keep();
      place();
    };
    document.body.appendChild(box);
    return box;
  }
  window.addEventListener('resize', place);
  if (window.visualViewport) ['resize', 'scroll'].forEach((t) => window.visualViewport.addEventListener(t, () => { if (call) place(); }));
  function invite(n, b) {
    const { ircClient } = n;
    state.addMessage(b, { time: Date.now(), nick: n.nick, message: n.nick + ' ' + INVITE, type: 'action', tags: { [TAG]: '1' } });
    const m = new ircClient.Message('PRIVMSG', b.name, '\x01ACTION ' + INVITE + '\x01');
    m.prefix = n.nick;
    m.tags[TAG] = '1';
    ircClient.raw(m);
  }
  // starts: chi chiama manda l'invito; chi risponde entra e basta
  async function open(b, starts) {
    if (call) {
      BK.toast(call.b === b ? 'Sei già in questa videochiamata.' : 'Esci prima dalla videochiamata con ' + call.b.name + '.');
      return;
    }
    const n = b.getNetwork();
    if (n.state !== 'connected') { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    const me = { b, box: frame(b), api: null, look: '', timer: setInterval(place, 300) };
    call = me;
    place();
    try {
      const [token, roomName] = await Promise.all([permit(n), roomOf(n, b), library()]);
      if (call !== me) return;
      const room = me.box.querySelector('.room');
      room.textContent = '';
      me.api = new window.JitsiMeetExternalAPI(HOST, {
        roomName,
        jwt: token,
        parentNode: room,
        userInfo: { displayName: n.nick },
        configOverwrite: {
          defaultLanguage: 'it', disableDeepLinking: true, hideConferenceSubject: true, gravatar: { disabled: true },
          prejoinPageEnabled: false, prejoinConfig: { enabled: false },
          p2p: { enabled: false }, // audio e video passano dal server: l'altra persona non vede l'indirizzo IP
          startWithVideoMuted: true, // la telecamera la accende chi entra
          toolbarButtons: ['microphone', 'camera', 'toggle-camera', 'desktop', 'raisehand', 'tileview', 'fullscreen', 'select-background', 'settings'], // per uscire c'e' il nostro "Esci": il loro menu in un riquadro basso restava tagliato
        },
        interfaceConfigOverwrite: { SHOW_JITSI_WATERMARK: false, SHOW_WATERMARK_FOR_GUESTS: false },
      });
      let inside = false;
      me.api.addListener('videoConferenceJoined', () => {
        if (inside || call !== me) return;
        inside = true;
        if (!starts) return;
        if (n.state !== 'connected' || BK.isBlocked(b.name)) { BK.toast('Invito non mandato: non sei in linea.', true); return; }
        invite(n, b);
      });
      const over = () => { if (call === me) close(); };
      me.api.addListener('readyToClose', over);
      me.api.addListener('videoConferenceLeft', over);
      me.api.addListener('errorOccurred', (e) => {
        if (inside || call !== me || !e || !e.error || e.error.type !== 'CONFERENCE') return;
        close();
        BK.toast('La videochiamata di SimosNap non si apre: il loro sito non ha accettato l\'ingresso.', true);
      });
    } catch (e) {
      if (call !== me) return;
      close();
      BK.toast('La videochiamata non si apre: ' + e.message + '.', true);
    }
  }
  BK.vroom = { space, roomOf, able: BK.home, open, close, is: (b, m) => BK.home && b.isQuery() && !!m.tags && String(m.tags[TAG]) === '1' };
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/rooms.js
try {
// Better Kiwi web - quello che il server risponde sui canali e sui privati, detto in italiano e con il pulsante che serve.
// Stesse funzioni del Kiwi di SimosNap (plugin-nickserv, plugin-callerid, plugin-custom-userbox, plugin-custom-channel-settings,
// letti il 26/12/2026). Inviti, richieste di ingresso ed espulsioni valgono su ogni server; bandi a tempo e protezioni solo su SimosNap.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-canali', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const low = (s) => String(s || '').toLowerCase();
  const p = (ev) => (ev && ev.params) || [];
  const linked = (n) => n.state === 'connected' || (BK.toast('Non sei in linea: riprova appena torna la connessione.'), false);

  // ================================================================ riga con pulsanti
  // acts: [{ label, done, run }]; run restituisce false se non ha potuto fare niente, e il pulsante resta attivo
  const Note = {
    props: ['text', 'acts', 'state'],
    // "used" sta insieme al messaggio: cambiando chat la riga viene ridisegnata, e il pulsante gia' premuto deve restare spento
    computed: { used() { return this.state.used; } },
    template: `<div class="kiwi-messagelist-body bk-note"><span>{{ text }}</span>
      <span v-if="acts.length" class="bk-note-acts"><button v-for="a in acts" :key="a.label" type="button" :disabled="!!used" @click.stop="go(a)">{{ used === a.label ? a.done || a.label : a.label }}</button></span></div>`,
    methods: { go(a) { if (a.run() !== false && a.done) this.state.used = a.label; } },
  };
  function note(b, text, acts = []) {
    if (!b) return;
    state.addMessage(b, { time: Date.now(), nick: '', message: text, type: 'notice', bodyTemplate: Note, bodyTemplateProps: { text, acts, state: Vue.observable({ used: '' }) } });
  }
  BK.note = note;
  const here = (n) => { const b = state.getActiveBuffer(); return b && b.getNetwork() === n ? b : n.serverBuffer(); };

  // ================================================================ canali in cui non si entra
  const account = { label: 'Registra il nick o accedi', run: () => { BK.openAccount(); } };
  const again = (n, name) => ({ label: 'Riprova', run: () => linked(n) && void n.ircClient.join(name, (n.bufferByName(name) || {}).key || '') });
  const shut = (n, name) => { // come fa Kiwi: senza ingresso il canale resta in elenco, spento
    const b = state.getOrAddBufferByName(n.id, name);
    if (b && !b.joined) b.enabled = false;
    return b;
  };
  const isRoom = (n, name) => !!name && n.isChannelName(name);
  const inside = (n, name) => { const b = state.getBufferByName(n.id, name); return !!b && b.joined; };
  const on = (code, f) => kiwi.on('irc.raw.' + code, (cmd, ev, n) => { if (!ev.handled && n && f(ev, n, p(ev)[1], String(p(ev)[p(ev).length - 1] || ''))) ev.handled = true; });
  on(473, (ev, n, name) => {
    if (!isRoom(n, name)) return false;
    note(shut(n, name), 'In questo canale si entra solo su invito.', [
      { label: 'Chiedi di entrare', done: 'Richiesta mandata', run: () => linked(n) && void n.ircClient.raw('KNOCK', name, 'Posso entrare?') }, again(n, name)]);
    return true;
  });
  on(474, (ev, n, name, why) => {
    if (!isRoom(n, name)) return false;
    if (/registration required/i.test(why)) note(shut(n, name), 'Il canale non esiste ancora, e su questo server può crearlo solo chi ha registrato il nick.', [account, again(n, name)]);
    else note(shut(n, name), 'L\'ingresso è bloccato: chi modera il canale ha messo un bando che vale anche per te.', [again(n, name)]);
    return true;
  });
  on(471, (ev, n, name) => {
    if (!isRoom(n, name)) return false;
    note(shut(n, name), 'Il canale è pieno: riprova tra poco.', [again(n, name)]);
    return true;
  });
  on(475, (ev, n, name) => {
    if (!isRoom(n, name)) return false;
    const b = shut(n, name);
    b.flags.channel_badkey = true; // Kiwi mostra il campo per la password
    note(b, 'Per entrare serve la password del canale.');
    return true;
  });

  // ================================================================ messaggi non accettati dal canale
  const span = (s) => (s % 60 ? (s === 1 ? 'secondo' : s + ' secondi') : s === 60 ? 'minuto' : s / 60 + ' minuti');
  function slow(b) {
    const w = /^([cu])(\d+):(\d+)$/.exec((b.modes && b.modes.W) || '');
    if (!w) return ' Riprova tra qualche secondo.';
    const max = Number(w[2]) - 1;
    return ` Qui il limite è ${max} ${max === 1 ? 'messaggio' : 'messaggi'} ogni ${span(Number(w[3]))}${w[1] === 'c' ? ', contando tutto il canale' : ' a persona'}.`;
  }
  // "sta scrivendo" fa arrivare lo stesso errore piu' volte: si dice una volta sola
  let last = { at: 0, text: '' };
  function refused(b, text, acts) {
    if (last.text === b.id + text && Date.now() - last.at < 8000) { last.at = Date.now(); return; }
    last = { at: Date.now(), text: b.id + text };
    note(b, text, acts);
  }
  on(404, (ev, n, name, why) => {
    const b = isRoom(n, name) && state.getBufferByName(n.id, name);
    if (!b) return false;
    if (/throttled due to flood/i.test(why)) refused(b, 'Messaggio non mandato: il canale limita i messaggi ravvicinati.' + slow(b));
    else if (/\+m\b/.test(why)) refused(b, 'Messaggio non mandato: ora il canale è moderato e scrive solo chi ha il permesso di chi lo gestisce.');
    else return false;
    return true;
  });
  on(477, (ev, n, name, why) => {
    if (!isRoom(n, name)) return false;
    if (/join/i.test(why) || !inside(n, name)) note(shut(n, name), 'In questo canale si entra solo con un nick registrato.', [account, again(n, name)]);
    else refused(state.getBufferByName(n.id, name), 'Messaggio non mandato: in questo momento qui scrive solo chi ha un nick registrato.', [account]);
    return true;
  });

  // ================================================================ inviti e richieste di ingresso
  const enter = (n, name) => ({ label: 'Entra', done: 'Ingresso chiesto', run: () => {
    if (!linked(n)) return false;
    const b = state.addBuffer(n.id, name);
    b.enabled = true;
    n.ircClient.join(name);
    state.setActiveBuffer(n.id, b.name);
    return true;
  } });
  kiwi.on('irc.raw.INVITE', (cmd, ev, n) => {
    const [who, name] = p(ev);
    if (!n || low(who) !== low(n.nick) || !isRoom(n, name)) return;
    ev.handled = true;
    if (/^nickserv$/i.test(ev.nick || '') || BK.isBlocked(ev.nick) || inside(n, name)) return;
    note(here(n), `Invito di ${ev.nick || 'chi gestisce il canale'} nel canale ${name}.`, [enter(n, name)]);
  });
  function knock(n, name, who, why) {
    const b = state.getBufferByName(n.id, name);
    if (!b || BK.isBlocked(who)) return;
    note(b, `${who} chiede di entrare in ${name}` + (why ? `: "${why}"` : '.'), [{ label: 'Invita', done: 'Invito mandato', run: () => linked(n) && void n.ircClient.invite(name, who) }]);
  }
  kiwi.on('irc.raw.710', (cmd, ev, n) => { ev.handled = true; knock(n, p(ev)[1], String(p(ev)[2]).split('!')[0], ''); });

  // ================================================================ messaggi per chi modera (@#canale)
  // Kiwi li mostra uguali agli altri: chi risponde scriverebbe a tutto il canale senza saperlo.
  const STAFF = /^[~&@%+]+(?=[#&])/;
  for (const kind of ['PRIVMSG', 'NOTICE']) {
    kiwi.on('irc.raw.' + kind, (cmd, ev, n) => {
      if (!n || ev.handled) return;
      const [to, text] = p(ev);
      if (kind === 'NOTICE' && /^chanserv$/i.test(ev.nick || '') && /^(?:Sei stato invitato in|You have been invited to) #\S+ (?:da|by) \S+\.$/.test(text || '')) { ev.handled = true; return; } // lo dice gia' l'invito
      if (!STAFF.test(to || '')) return;
      const name = to.replace(STAFF, '');
      const k = kind === 'NOTICE' && /^User (\S+) is KNOCKing on ([#&]\S+) \((.*)\)$/.exec(text);
      if (k && low(k[2]) === low(name) && (!ev.nick || ev.nick.includes('.'))) { ev.handled = true; knock(n, name, k[1], k[3]); return; }
      if (text && text[0] !== '\x01') ev.params[1] = '[Solo per chi modera] ' + text;
    });
  }

  // ================================================================ espulsioni
  // Con ingressi e uscite nascosti Kiwi nasconde anche queste; quelle che riguardano se stessi le mostra gia'.
  kiwi.on('irc.kick', (ev, n) => {
    const b = state.getBufferByName(n.id, ev.channel);
    if (!b || [low(ev.kicked), low(ev.nick)].includes(low(n.nick)) || !state.setting('skipHiddenMessages') || b.setting('show_joinparts')) return;
    note(b, `${ev.nick} ha espulso ${ev.kicked} dal canale` + (ev.message && low(ev.message) !== low(ev.nick) ? `: ${ev.message}` : '.'));
  });

  // ================================================================ filtro dei privati del server (Caller ID, +g)
  // Si accende dall'account o con un comando: chi scrive resta in attesa sul server, quindi bisogna poterlo accettare.
  kiwi.on('irc.raw.718', (cmd, ev, n) => {
    ev.handled = true;
    const who = p(ev)[1];
    if (!who || BK.isBlocked(who)) return;
    note(here(n), `${who} vuole scriverti in privato, ma sul server ricevi messaggi solo da chi accetti.`, [
      { label: 'Accetta', done: 'Hai accettato', run: () => {
        if (!linked(n)) return false;
        n.ircClient.raw('ACCEPT', '+' + who);
        BK.approve(who);
        const b = state.addBuffer(n.id, who);
        state.setActiveBuffer(n.id, b.name);
        BK.toast(`Ora ${who} può scriverti. Il messaggio di prima non è arrivato: saluta tu.`);
        return true;
      } },
      { label: 'Ricevi da chiunque', done: 'Filtro spento', run: () => linked(n) && void n.ircClient.raw('MODE', n.nick, '-g') }]);
  });
  kiwi.on('irc.raw.456', (cmd, ev) => { ev.handled = true; BK.toast('L\'elenco delle persone accettate sul server è pieno: toglierne qualcuna con /accept -nick.'); });
  kiwi.on('irc.raw.457', (cmd, ev) => { ev.handled = true; });

  // privati solo da nick registrati (+R): lo fa il server, quindi vale solo dove esiste
  const KEY = 'registrati_v1';
  const only = Vue.observable({ on: !!BK.read(KEY), able: BK.home });
  const apply = (n) => { if (n && n.state === 'connected') n.ircClient.raw('MODE', n.nick, only.on ? '+R' : '-R'); };
  BK.regOnly = { box: only, set(v) { only.on = !!v; BK.write(KEY, only.on); apply(state.networks[0]); } };
  kiwi.on('irc.registered', (ev, n) => { if (only.able && only.on) setTimeout(apply, 0, n); });

  // ================================================================ scheda utente: bandi a tempo
  const TIMES = [['5m', '5 minuti'], ['1h', '1 ora'], ['1d', '1 giorno'], ['7d', '7 giorni'], ['30d', '30 giorni']];
  Vue.component('bk-tban', {
    props: ['user', 'buffer'],
    data: () => ({ TIMES, time: '1h', acc: false, home: BK.home }),
    template: `<div v-if="home" class="bk-tban"><label>Bandisci a tempo <select v-model="time"><option v-for="t in TIMES" :key="t[0]" :value="t[0]">{{ t[1] }}</option></select></label>
      <label v-if="user.account" class="bk-tban-acc"><input v-model="acc" type="checkbox"> <span>Vale per l'account {{ user.account }}, anche se cambia nick</span></label>
      <label><button type="button" class="u-button u-button-secondary kiwi-userbox-opaction" @click="go"><i class="fa fa-clock-o" aria-hidden="true"></i> Bandisci per {{ said }}</button></label></div>`,
    computed: {
      said() { return TIMES.find((t) => t[0] === this.time)[1]; },
    },
    watch: { 'user.nick'() { this.acc = false; } },
    methods: {
      go() {
        const n = this.buffer.getNetwork();
        if (!linked(n)) return;
        // Vue non segue l'indirizzo dell'utente: si legge al momento del clic
        const mask = this.acc && this.user.account ? 'R:' + this.user.account : this.user.host ? '*!*@' + this.user.host : '';
        if (!mask) { BK.toast('Il collegamento di ' + this.user.nick + ' non è ancora noto: riprova tra poco.'); return; }
        n.ircClient.raw('TBAN', this.buffer.name, this.time, mask);
        BK.toast(`Bando di ${this.said} chiesto per ${this.user.nick}. Chi è già nel canale resta finché non esce: per farlo uscire usa Espelli.`);
      },
    },
  });

  // ================================================================ informazioni del canale: protezioni
  const SLOW = [['off', 'Spento'], ['1', 'Molto basso', '5:3', '15:3'], ['2', 'Basso', '4:5', '10:5'], ['3', 'Medio', '3:5', '8:5'], ['4', 'Alto', '2:5', '5:5'], ['5', 'Molto alto', '2:10', '3:10'], ['6', 'Estremo', '2:30', '2:30']];
  const GUARD = [
    ['E', 'Messaggi ripetuti', ['~5:10', '3:10', '*3:10:10:5']],
    ['f', 'Troppi messaggi di fila', ['6:5', '4:5', '*3:5']],
    ['F', 'Troppi cambi di nick', ['5:60', '3:60', '2:60']],
    ['j', 'Ingressi in massa', ['10:10', '6:10', '3:10']],
    ['J', 'Rientro subito dopo un\'espulsione', ['30', '60', '120']],
  ];
  const LEVEL = ['Spento', 'Basso', 'Medio', 'Alto'];
  Vue.component('bk-canale', {
    props: ['buffer', 'op'],
    data: () => ({ SLOW, GUARD, LEVEL, home: BK.home, scope: 'u' }),
    template: `<div v-if="home" class="bk-canale">
      <label class="u-checkbox-wrapper"><span>Entra solo chi ha un nick registrato</span><input type="checkbox" :checked="has('R')" :disabled="!op" @change="flag('R', $event)"></label>
      <label class="u-checkbox-wrapper"><span>Scrive solo chi ha un nick registrato</span><input type="checkbox" :checked="has('M')" :disabled="!op" @change="flag('M', $event)"></label>
      <h4>Protezioni</h4>
      <label class="bk-canale-row"><span>Limite ai messaggi ravvicinati</span><select :value="slow" :disabled="!op" @change="setSlow($event.target.value)"><option v-for="s in SLOW" :key="s[0]" :value="s[0]">{{ s[1] }}</option><option v-if="slow === 'altro'" value="altro">Personalizzato</option></select></label>
      <label v-if="slow !== 'off' && slow !== 'altro'" class="bk-canale-row"><span>Il limite si conta</span><select :value="who" :disabled="!op" @change="scope = $event.target.value; setSlow(slow)"><option value="u">per persona</option><option value="c">su tutto il canale</option></select></label>
      <label v-for="g in GUARD" :key="g[0]" class="bk-canale-row"><span>{{ g[1] }}</span><select :value="level(g)" :disabled="!op" @change="setLevel(g, Number($event.target.value))"><option v-for="(l, i) in LEVEL" :key="l" :value="i">{{ l }}</option><option v-if="level(g) === 4" :value="4">Personalizzato</option></select></label></div>`,
    computed: {
      parts() { return /^([cu])(\d+:\d+)$/.exec(this.value('W') || ''); },
      who() { return this.parts ? this.parts[1] : this.scope; },
      slow() {
        if (!this.has('W')) return 'off';
        const s = this.parts && SLOW.find((x) => x[this.who === 'u' ? 2 : 3] === this.parts[2]);
        return s ? s[0] : 'altro';
      },
    },
    methods: {
      has(m) { return this.buffer.modes[m] !== undefined; },
      value(m) { return this.buffer.modes[m]; },
      mode(...x) { const n = this.buffer.getNetwork(); if (linked(n)) n.ircClient.raw('MODE', this.buffer.name, ...x); },
      flag(m, e) { this.mode((e.target.checked ? '+' : '-') + m); },
      setSlow(v) {
        const s = SLOW.find((x) => x[0] === v);
        if (!s) return;
        const { scope } = this;
        if (v === 'off') this.mode('-W');
        else this.mode('+W', scope + s[scope === 'u' ? 2 : 3]);
      },
      level(g) { return this.has(g[0]) ? (g[2].indexOf(String(this.value(g[0]))) + 1 || 4) : 0; },
      setLevel(g, i) { if (i === 0) this.mode('-' + g[0]); else if (i < 4) this.mode('+' + g[0], g[2][i - 1]); },
    },
    created() { if (this.parts) [, this.scope] = this.parts; },
  });
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/cards.js
try {
// Better Kiwi web - contenuti che SimosNap aggiunge alla chat: ponte con Telegram, MediaBot, radio, biografia, dati dei canali.
// Formati letti il 26/12/2026 nei componenti del loro Kiwi (plugin-fileuploader-viewer, plugin-mediabot, plugin-custom-userbox,
// plugin-channel-extra-info). Le immagini dei loro riquadri non si caricano: restano testo e pulsanti.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-riquadri', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  if (!BK.home) return;
  const low = (s) => String(s || '').toLowerCase();
  const REST = 'https://www.simosnap.org/rest/service.php/';
  const strip = (s) => BK.msg.strip(String(s || '')).replace(/\u00a0/g, ' ').trim();
  const web = (u) => { try { const x = new URL(/^https?:/i.test(u) ? u : 'https://' + u); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : ''; } catch (e) { return ''; } };
  const decode = (v) => {
    const bin = atob(String(v).replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
  };

  // ================================================================ messaggi dal ponte con Telegram: citazione come le altre
  kiwi.on('message.new', ({ message: m }) => {
    const t = m && m.tags && m.tags['+simosnap.org/telegramreply'];
    if (!t || m.type !== 'privmsg') return;
    let r;
    try { r = decode(t); } catch (e) { return; } // illeggibile: resta il testo intero
    if (!r || typeof r.text !== 'string') return;
    m.tags = Object.assign({}, m.tags, { 'bk/quote': { nick: strip(r.nick).slice(0, 40) || 'Telegram', text: strip(r.text).slice(0, 200) } });
    m.message = m.message.replace(/\s*\(re\s+@[^:]+:\s*[\s\S]*?\)\s*$/i, '') || m.message;
  });

  // ================================================================ MediaBot
  const Links = {
    props: ['icon', 'title', 'lines', 'links', 'station'],
    data: () => ({ radio }),
    template: `<div class="kiwi-messagelist-body bk-bot"><b><i class="fa" :class="icon" aria-hidden="true"></i> {{ title }}</b><span v-for="(l, i) in lines" :key="i">{{ l }}</span>
      <span v-if="links.length || station" class="bk-note-acts"><button v-if="station" type="button" @click.stop="play">Ascolta la radio</button><a v-for="l in links" :key="l[1]" :href="l[1]" target="_blank" rel="noopener noreferrer">{{ l[0] }}</a></span></div>`,
    methods: { play() { openRadio(this.station); } },
  };
  const long = (s) => { const h = Math.floor(s / 3600); const two = (x) => String(Math.floor(x)).padStart(2, '0'); return s > 0 ? (h ? h + ':' + two((s % 3600) / 60) : Math.floor(s / 60)) + ':' + two(s % 60) : ''; };
  const iso = (t) => { const x = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(t || ''); return x ? long((x[1] || 0) * 86400 + (x[2] || 0) * 3600 + (x[3] || 0) * 60 + Number(x[4] || 0)) : ''; };
  const after = (m) => strip(m.message).split(' *** ').slice(1).join(' *** ').trim();
  const cut = (v) => String(v).split(';').map(strip);
  const READ = {
    youtube(v, m) {
      const [id, time, , channel, nick] = cut(v);
      return /^[\w-]{6,20}$/.test(id) && { icon: 'fa-youtube-play', title: after(m) || 'Video di YouTube', lines: [[channel, iso(time), nick && 'condiviso da ' + nick].filter(Boolean).join(' · ')], links: [['Guarda su YouTube', 'https://www.youtube.com/watch?v=' + id]] };
    },
    mixcloud(v, m) {
      const [path, time, nick] = cut(v);
      return /^[\w%./-]+$/.test(path) && { icon: 'fa-mixcloud', title: after(m).split('[*]').map((x) => x.trim()).filter(Boolean).join(' - ') || 'Mix di Mixcloud', lines: [[long(Number(time)), nick && 'condiviso da ' + nick].filter(Boolean).join(' · ')], links: [['Ascolta su Mixcloud', 'https://www.mixcloud.com/' + path.replace(/^\//, '')]] };
    },
    news(v) {
      const [name, , title, link] = cut(v);
      return title && { icon: 'fa-newspaper-o', title: name || 'Notizie', lines: [title], links: web(link) ? [['Leggi la notizia', web(link)]] : [] };
    },
    oroscopo(v) {
      const [sign, link, text] = cut(v);
      return text && { icon: 'fa-star-o', title: 'Oroscopo: ' + sign, lines: [text], links: web(link) ? [['Leggi tutto', web(link)]] : [] };
    },
    meteo(v) {
      const [city, desc, temp, feels, from, speed, cloud, wet, page, , press, date, see] = cut(v);
      return city && { icon: 'fa-cloud', title: 'Meteo: ' + city, lines: [`${desc}, ${temp}°, percepiti ${feels}°`, `Vento ${speed} ${from}, nuvole ${cloud}%, umidità ${wet}%, pressione ${press}` + (Number(see) ? `, visibilità ${Number(see) / 1000} km` : ''), date].filter(Boolean), links: /^[\w%.,+-]+$/.test(page || '') ? [['Previsioni', 'https://media.simosnap.com/meteo/' + page]] : [] };
    },
    quote(v, m) {
      const q = JSON.parse(v);
      const said = /"([\s\S]*)"/.exec(strip(m.message));
      return { icon: 'fa-quote-left', title: strip(q.nick), lines: [said ? said[1] : strip(m.message), `Citazione ${Number(q.id)}, aggiunta da ${strip(q.quoter)}`], links: [] };
    },
    radio_station(v) { const [name] = cut(v); return name && { icon: 'fa-headphones', title: name, lines: [], links: [], station: name }; },
    radio_stream(v) { const [song, rate, name] = cut(v); return name && { icon: 'fa-headphones', title: name, lines: [[song && 'In onda: ' + song, Number(rate) && rate + ' kb/s'].filter(Boolean).join(' · ')], links: [], station: name }; },
  };
  kiwi.on('message.new', ({ message: m }) => {
    if (!m || m.type !== 'privmsg' || low(m.nick) !== 'mediabot' || !m.tags) return;
    const kind = Object.keys(READ).find((k) => m.tags['+simosnap.org/' + k]);
    if (!kind) return;
    let card = null;
    try { card = READ[kind](m.tags['+simosnap.org/' + kind], m); } catch (e) { return; } // formato cambiato: resta il messaggio di testo
    if (!card) return;
    m.bodyTemplate = Links;
    m.bodyTemplateProps = Object.assign({ station: '' }, card);
    m.hasRendered = false;
  });

  // ================================================================ radio
  const LIST = 'https://radio.simosnap.com/playlist.json';
  const RADIO = 'radio_v1'; // { name, vol }
  const saved = Object.assign({ name: '', vol: 0.8 }, BK.read(RADIO));
  const radio = Vue.observable({ open: false, small: false, all: [], name: saved.name, vol: saved.vol, on: false, say: '' });
  let sound = null;
  const one = () => radio.all.find((s) => s.name === radio.name);
  const keep = () => BK.write(RADIO, { name: radio.name, vol: radio.vol });
  async function stations() {
    if (radio.all.length) return;
    radio.say = 'Cerco le stazioni…';
    try {
      const got = await (await fetch(LIST, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })).json();
      radio.all = Object.values(got).filter((s) => s && typeof s.name === 'string' && /^https:\/\//.test(s.source || '')).map((s) => ({ name: strip(s.name), source: s.source, text: strip(s.description).slice(0, 160) }));
      radio.say = radio.all.length ? '' : 'In questo momento non ci sono stazioni.';
    } catch (e) { radio.say = 'L\'elenco delle stazioni di SimosNap non risponde: riprova tra poco.'; }
    if (!one() && radio.all.length) radio.name = radio.all[0].name;
  }
  function stop() {
    radio.on = false;
    if (!sound) return;
    sound.pause();
    sound.removeAttribute('src'); // interrompe anche lo scaricamento
    sound.load();
    sound = null;
  }
  function start() {
    const s = one();
    if (!s) return;
    stop();
    const a = new Audio(s.source);
    sound = a;
    a.volume = radio.vol;
    radio.on = true;
    radio.say = 'Mi collego…';
    a.onplaying = () => { if (sound === a) radio.say = ''; };
    const fail = () => { if (sound !== a) return; stop(); radio.say = 'Questa stazione ora non si sente: provane un\'altra.'; if (radio.small) BK.toast('La radio si è fermata: ' + s.name + ' ora non si sente.'); };
    a.onerror = fail;
    a.play().catch(fail);
    keep();
  }
  async function openRadio(name) {
    Object.assign(radio, { open: true, small: false });
    await stations();
    if (name && radio.all.some((s) => s.name === name)) { radio.name = name; start(); }
  }
  BK.radio = openRadio;
  const Radio = Vue.extend({
    data: () => ({ radio }),
    computed: { text() { const s = one(); return this.radio.say || (s && s.text) || ''; } },
    template: `<section v-if="radio.open && !radio.small" id="bk-radio" aria-label="Radio"><header><b><i class="fa fa-headphones" aria-hidden="true"></i> Radio di SimosNap</b><button type="button" class="bk-x bk-radio-less" title="Riduci a icona: la radio continua" aria-label="Riduci a icona" @click="radio.small = true">–</button><button type="button" class="bk-x" title="Spegni e chiudi" aria-label="Spegni e chiudi" @click="close">×</button></header>
      <div class="bk-radio-row"><button type="button" class="bk-radio-go" :disabled="!radio.all.length" :title="radio.on ? 'Ferma' : 'Ascolta'" :aria-label="radio.on ? 'Ferma' : 'Ascolta'" @click="flip"><i class="fa" :class="radio.on ? 'fa-stop' : 'fa-play'" aria-hidden="true"></i></button>
      <select v-model="radio.name" aria-label="Stazione" :disabled="!radio.all.length" @change="pick"><option v-for="s in radio.all" :key="s.name" :value="s.name">{{ s.name }}</option></select></div>
      <label class="bk-radio-row"><i class="fa fa-volume-up" aria-hidden="true"></i><input v-model.number="radio.vol" type="range" min="0" max="1" step="0.05" aria-label="Volume" @input="loud"></label>
      <p v-if="text" role="status">{{ text }}</p></section>`,
    methods: {
      flip() { if (radio.on) { stop(); radio.say = ''; } else start(); },
      pick() { keep(); radio.say = ''; if (radio.on) start(); },
      loud() { if (sound) sound.volume = radio.vol; keep(); },
      close() { stop(); radio.open = radio.small = false; radio.say = ''; },
    },
  });
  new Radio().$mount(document.body.appendChild(document.createElement('div')));
  // ridotta: una cuffia nella barra in alto, accanto al menu, in ogni chat
  const Tiny = {
    data: () => ({ radio }),
    template: `<div v-if="radio.open && radio.small" class="bk-head bk-radio-tiny"><a role="button" tabindex="0" :title="said" :aria-label="said" @click="grow" @keydown.enter.prevent="grow" @keydown.space.prevent="grow"><i class="fa fa-headphones" :class="{ on: radio.on }" aria-hidden="true"></i></a></div>`,
    computed: { said() { return (radio.on ? 'In ascolto: ' + radio.name : 'Radio ferma') + '. Apri la radio'; } },
    methods: { grow() { radio.small = false; } },
  };
  kiwi.addUi('header_channel', Tiny);
  kiwi.addUi('header_query', Tiny);

  // ================================================================ biografia e interessi (li scrive chi ha un nick registrato, sul sito di SimosNap)
  const asked = new Map(); // indirizzo -> Promise, per dieci minuti
  function ask(what, name) {
    const url = REST + what + '/' + encodeURIComponent(name);
    if (!asked.has(url)) {
      asked.set(url, fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
      setTimeout(() => asked.delete(url), 10 * 60000);
    }
    return asked.get(url);
  }
  Vue.component('bk-bio', {
    props: ['account', 'mine'],
    data: () => ({ bio: '', likes: [] }),
    template: `<div v-if="bio || likes.length || mine" class="bk-bio"><template v-if="bio"><b>Biografia</b><p>{{ bio }}</p></template>
      <template v-if="likes.length"><b>Interessi</b><p class="bk-likes"><span v-for="l in likes" :key="l">{{ l }}</span></p></template>
      <a v-if="mine" class="bk-link" href="https://www.simosnap.org/account#chatprofile" target="_blank" rel="noopener noreferrer">{{ bio || likes.length ? 'Cambia' : 'Scrivi' }} biografia e interessi sul sito di SimosNap</a></div>`,
    watch: { account: { immediate: true, handler: 'load' } },
    methods: {
      async load() {
        const who = this.account;
        Object.assign(this, { bio: '', likes: [] });
        if (!who) return;
        const d = await ask('userprofilepublic', who) || {};
        if (this._isDestroyed || who !== this.account) return;
        this.bio = typeof d.bio === 'string' ? d.bio.trim().slice(0, 1000) : '';
        this.likes = [...new Set((Array.isArray(d.interests) ? d.interests : []).map((x) => strip(x && x.name)).filter(Boolean))].slice(0, 40);
      },
    },
  });

  // ================================================================ dati pubblici del canale
  const SITES = [['URL', 'Sito'], ['FACEBOOK', 'Facebook'], ['TWITTER', 'Twitter'], ['YOUTUBE', 'YouTube'], ['TWITCH', 'Twitch'], ['GITHUB', 'GitHub']];
  kiwi.addUi('about_buffer', {
    data: () => ({ more: {}, base: {} }),
    template: `<dl v-if="rows.length" class="bk-facts bk-room"><template v-for="r in rows"><dt :key="r[0]">{{ r[0] }}</dt><dd :key="r[0] + 1"><a v-if="r[2]" class="bk-link" :href="r[2]" target="_blank" rel="noopener noreferrer">{{ r[1] }}</a><template v-else>{{ r[1] }}</template></dd></template></dl>
      <p v-else class="bk-room">Di questo canale non ci sono altre informazioni.</p>`,
    computed: {
      name() { const b = state.getActiveBuffer(); return b && b.isChannel() ? b.name : ''; },
      rows() {
        const { more, base } = this;
        const out = [];
        if (base.chan_founder) out.push(['Fondato da', strip(base.chan_founder)]);
        if (more.CATEGORIA) out.push(['Categoria', strip(more.CATEGORIA)]);
        const day = base.users_max_time && new Date(base.users_max_time.replace(' ', 'T'));
        if (base.users_max) out.push(['Più affollato', base.users_max + ' persone' + (day && !Number.isNaN(day.getTime()) ? ', il ' + day.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) : '')]);
        for (const [k, label] of SITES) { const u = more[k] && web(strip(more[k])); if (u) out.push([label, new URL(u).hostname.replace(/^www\./, '') + new URL(u).pathname.replace(/\/$/, ''), u]); }
        return out;
      },
    },
    watch: {
      name: {
        immediate: true,
        async handler(name) {
          Object.assign(this, { more: {}, base: {} });
          if (!name) return;
          const [more, base] = await Promise.all([ask('cmisc', name), ask('fullchannels', name)]);
          if (!this._isDestroyed && name === this.name) Object.assign(this, { more: more || {}, base: base || {} });
        },
      },
    },
  }, { title: 'Informazioni' });
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/share.js
try {
// Better Kiwi web - "Condividi Better Kiwi con gli amici": riquadro coi social, voce nel menu ⋮ (find.js) e invito dopo l'ingresso.
// Chiesto da Zafirho (26/12/2026). E' per chi sta fuori dalla chat: l'"Invita" della scheda utente (userbox.js) resta a parte.
// Sono semplici link: nessuno script dei social, e nel testo non c'e' mai il nick.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-condividi', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const LINK = 'https://betterkiwi.it/';
  const TITLE = 'Better Kiwi, la chat anonima che ti tutela';
  const TEXT = 'Ti consiglio Better Kiwi: una chat gratuita e anonima per conoscere gente nuova. Scegli un nick ed entri, senza registrarti.';
  const u = encodeURIComponent;
  const WAYS = [
    { name: 'WhatsApp', icon: 'fa-whatsapp', colour: '#1f8a4c', url: 'https://wa.me/?text=' + u(TEXT + ' ' + LINK) },
    { name: 'Telegram', icon: 'fa-telegram', colour: '#1c7fb8', url: 'https://t.me/share/url?url=' + u(LINK) + '&text=' + u(TEXT) },
    { name: 'Facebook', icon: 'fa-facebook', colour: '#1866d6', url: 'https://www.facebook.com/sharer/sharer.php?u=' + u(LINK) },
    { name: 'X', icon: '', colour: '#000', url: 'https://x.com/intent/post?text=' + u(TEXT) + '&url=' + u(LINK) },
    { name: 'E-mail', icon: 'fa-envelope', colour: '#8a5a12', url: 'mailto:?subject=' + u(TITLE) + '&body=' + u(TEXT + '\n\n' + LINK) },
  ];

  // ================================================================ quando proporlo: chi chiude o condivide non lo rivede per un po'
  const KEY = 'condividi_v1'; // non prima di questa data
  const DAY = 864e5;
  const hint = Vue.observable({ on: !(Number(BK.read(KEY)) > Date.now()), inside: false });
  const later = (days) => { hint.on = false; BK.write(KEY, Date.now() + days * DAY); };

  const Box = {
    data: () => ({ WAYS, LINK, done: false, more: !!navigator.share }),
    template: `<div class="bk-share">
      <p>Scegli dove mandarlo: prima di pubblicare puoi cambiare il testo. Il tuo nick non compare.</p>
      <div class="bk-share-ways"><a v-for="w in WAYS" :key="w.name" :href="w.url" target="_blank" rel="noopener noreferrer" @click="used"><i class="fa" :class="w.icon" :style="{ background: w.colour }" aria-hidden="true">{{ w.icon ? '' : 'X' }}</i>{{ w.name }}</a>
        <button v-if="more" type="button" @click="other"><i class="fa fa-share-alt" aria-hidden="true"></i>Altre app</button>
        <a v-else href="https://www.threads.net/intent/post?text=${u(TEXT + ' ' + LINK)}" target="_blank" rel="noopener noreferrer" @click="used"><i class="fa fa-at" aria-hidden="true"></i>Threads</a></div>
      <div class="bk-share-link"><input ref="link" :value="LINK" readonly aria-label="Link di Better Kiwi" @focus="$event.target.select()"><button type="button" class="bk-go" @click="copy">{{ done ? 'Copiato' : 'Copia il link' }}</button></div>
      <div class="bk-share-qr"><img src="bk/icons/qr.svg" width="112" height="112" alt="Codice QR che apre betterkiwi.it"><span><b>Siete vicini?</b>Fai inquadrare il codice con la fotocamera del telefono: si apre la pagina di ingresso.</span></div></div>`,
    methods: {
      used() { later(90); },
      other() { navigator.share({ title: TITLE, text: TEXT, url: LINK }).then(() => later(90), () => { /* chiusa senza scegliere */ }); },
      async copy() {
        try { await navigator.clipboard.writeText(LINK); } catch (e) {
          this.$refs.link.focus();
          this.$refs.link.select();
          if (!document.execCommand('copy')) { BK.toast('Il browser non permette di copiare da qui: tieni premuto sul link e scegli Copia.'); return; }
        }
        this.done = true;
        later(90);
      },
    },
  };
  let open = null;
  BK.share = () => {
    if (open) return;
    const box = new (Vue.extend(Box))().$mount();
    open = BK.dialog('Condividi Better Kiwi con gli amici', () => { open = null; box.$destroy(); });
    open.card.append(box.$el);
  };

  // ================================================================ invito dopo l'ingresso
  // Al computer: riquadro in fondo alla colonna delle chat, dove di solito e' vuoto. Al telefono la colonna e' chiusa:
  // una riga nel canale, che scorre via coi messaggi. Mai sopra la chat.
  kiwi.addUi('browser', {
    data: () => ({ hint }),
    template: `<div v-if="hint.on && hint.inside" class="bk-share-card"><button type="button" class="bk-share-go" @click="go"><i class="fa fa-share-alt" aria-hidden="true"></i><span>Condividi Better Kiwi con gli amici</span></button><button type="button" class="bk-x" title="Chiudi" aria-label="Chiudi l'invito a condividere" @click="shut">×</button></div>`,
    methods: { go() { BK.share(); }, shut() { later(30); } },
  });
  let told = false;
  kiwi.on('irc.join', (ev, n) => {
    if (hint.inside || !n || ev.nick !== n.nick) return;
    hint.inside = true;
    setTimeout(() => {
      const b = state.getActiveBuffer();
      if (told || !hint.on || !state.ui.is_narrow || !b || !b.isChannel() || !b.joined) return;
      told = true;
      BK.note(b, 'Ti trovi bene qui? Fai conoscere Better Kiwi ai tuoi amici.', [{ label: 'Condividi', run: () => BK.share() }]);
      BK.write(KEY, Date.now() + 30 * DAY); // una riga al mese; nel menu a sinistra resta fino alla prossima apertura
    }, 90000);
  });
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/fresh.js
try {
// Better Kiwi web - la chat resta aperta per giorni: se intanto esce una versione nuova lo dice in basso al centro e
// propone di ricaricare. Prima chi non ricaricava restava con i difetti gia' corretti senza saperlo.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-novita', (kiwi) => {
  'use strict';
  const mine = (kiwi.state.settings.betterKiwi || {}).version;
  const EVERY = 10 * 60000;
  const LATER = 3 * 3600000; // dopo "×"
  let last = Date.now();
  let quiet = 0;
  let bar = null;
  function show() {
    if (bar) return;
    bar = document.createElement('div');
    bar.id = 'bk-new';
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>C\'è una versione nuova di Better Kiwi. Il rientro è automatico.</span><button type="button" class="go">Ricarica</button><button type="button" class="no" title="Più tardi" aria-label="Più tardi">×</button>';
    bar.querySelector('.go').onclick = () => location.reload();
    bar.querySelector('.no').onclick = () => { bar.remove(); bar = null; quiet = Date.now() + LATER; };
    document.body.appendChild(bar);
  }
  async function look() {
    if (!mine || bar || Date.now() < quiet) return;
    last = Date.now();
    try {
      const r = await fetch('static/config.json?t=' + Date.now(), { cache: 'no-store', credentials: 'omit' });
      const now = r.ok && ((await r.json()).betterKiwi || {}).version;
      if (now && now !== mine) show();
    } catch (e) { /* senza rete si riprova dopo */ }
  }
  BK.lookVersion = look;
  const due = () => { if (!document.hidden && Date.now() - last > EVERY) look(); };
  setInterval(due, 60000);
  document.addEventListener('visibilitychange', due);
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/extra.js
try {
// Better Kiwi web - funzioni del Kiwi ufficiale rifatte qui: aspetto e carattere, faccine,
// colori, note audio, registrazione del nick, elenco canali.
/* global kiwi, BK, KBLC, BKOnce, MediaRecorder */
kiwi.plugin('better-kiwi-extra', (kiwi) => {
  'use strict';
  const Vue = kiwi.Vue;
  const state = kiwi.state;
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const toast = (...a) => BK.toast(...a);
  const network = () => state.networks[0];
  const editor = () => document.querySelector('.kiwi-ircinput-editor');

  // ================================================================ aspetto
  const FONTS = [
    ['', 'Predefinito', ''],
    ['system', 'Del dispositivo', 'system-ui, sans-serif'],
    ['inter', 'Inter', '"BK Inter", sans-serif'],
    ['atkinson', 'Atkinson (molto leggibile)', '"BK Atkinson", sans-serif'],
    ['comic', 'Comic Relief', '"BK Comic", sans-serif'],
    ['mono', 'IBM Plex Mono', '"BK Mono", monospace'],
  ];
  const MIN = 80;
  const MAX = 160;
  const look = Vue.observable(Object.assign({ size: 100, font: '' }, BK.read('ui_v1')));
  const css = el('style');
  document.head.appendChild(css);
  function applyLook() {
    look.size = Math.min(MAX, Math.max(MIN, Number(look.size) || 100));
    const f = (FONTS.find((x) => x[0] === look.font) || FONTS[0])[2];
    css.textContent = `.kiwi-messagelist-body, .kiwi-ircinput-editor, .kiwi-controlinput-input { ${f ? `font-family: ${f} !important;` : ''} }
      .kiwi-messagelist-body, .kiwi-messagelist-nick, .kiwi-ircinput-editor { font-size: ${look.size}% !important; line-height: 1.5; }`;
  }
  function setLook(o) {
    const list = document.querySelector('.kiwi-messagelist');
    const low = list && list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    Object.assign(look, o);
    applyLook();
    BK.write('ui_v1', { size: look.size, font: look.font });
    if (low) requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
  }
  applyLook();
  const sizeButtons = `
    <span class="bk-size" role="group" aria-label="Dimensione del testo">
      <button type="button" title="Testo più piccolo" aria-label="Testo più piccolo" :disabled="look.size <= ${MIN}" @click="bump(-10)">A<small>−</small></button>
      <button type="button" title="Torna alla dimensione normale" @click="set({ size: 100 })">{{ look.size }}%</button>
      <button type="button" title="Testo più grande" aria-label="Testo più grande" :disabled="look.size >= ${MAX}" @click="bump(10)">A<small>+</small></button>
    </span>`;
  const lookMixin = {
    data: () => ({ look, fonts: FONTS }),
    methods: {
      set: setLook,
      bump(n) { setLook({ size: look.size + n }); },
    },
  };

  // barra in fondo alla lista dei canali, come nel Kiwi ufficiale: ingranaggio (di Kiwi), carattere, dimensione
  kiwi.addUi('browser', {
    mixins: [lookMixin],
    template: `<div class="bk-bar">
      <select aria-label="Carattere dei messaggi" title="Carattere dei messaggi" :value="look.font" @change="set({ font: $event.target.value })">
        <option v-for="f in fonts" :key="f[0]" :value="f[0]">{{ f[0] ? f[1] : 'Carattere' }}</option></select>${sizeButtons}</div>`,
  });

  const bind = (name) => ({ get() { return !!state.setting(name); }, set(v) { state.setting(name, v); } });
  kiwi.addTab('settings', 'Aspetto', {
    mixins: [lookMixin],
    template: `<div class="kiwi-appsettings-block bk-look">
      <h3>Aspetto della chat</h3>
      <div class="kiwi-appsettings-section">
        <label><span>Carattere dei messaggi</span>
          <select :value="look.font" @change="set({ font: $event.target.value })"><option v-for="f in fonts" :key="f[0]" :value="f[0]">{{ f[1] }}</option></select></label>
        <div class="bk-line"><span>Dimensione del testo</span>${sizeButtons}</div>
        <p class="bk-sample"><span class="kiwi-messagelist-body">Così si leggeranno i messaggi della chat 🙂</span></p>
        <label class="u-checkbox-wrapper"><span>Mostra le foto profilo nella lista delle persone</span><input v-model="avatars" type="checkbox"></label>
        <label class="u-checkbox-wrapper"><span>Mostra ingressi e uscite nel canale</span><input v-model="joins" type="checkbox"></label>
        <label class="u-checkbox-wrapper"><span>Mostra messaggi tecnici del server</span><input v-model="raw" type="checkbox"></label>
        ${BK.home ? `<p class="bk-mine"><button type="button" @click="avatar">La tua foto profilo</button></p>
        <p class="bk-note">Per caricarla serve un nick registrato.</p>` : ''}
        <p class="bk-note">Il tema si sceglie nella scheda Generali: Bolle Notte è quello di partenza, Bolle è chiaro. Le versioni "sfumate" non hanno i disegni sullo sfondo.</p>
      </div></div>`,
    methods: { avatar: () => BK.openAvatar() },
    computed: { avatars: bind('buffers.nicklist_avatars'), joins: bind('buffers.show_joinparts'), raw: bind('buffers.show_raw') },
  });

  // ================================================================ riquadri sopra il campo di scrittura
  let pop = null; // { name, node, close }
  function closePop() {
    if (!pop) return;
    const p = pop;
    pop = null;
    p.node.remove();
    if (p.close) p.close();
  }
  function openPop(name, title, wide) {
    closePop();
    BK.closePhotos();
    const node = el('div', 'bk-pop' + (wide ? ' bk-wide' : ''));
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-label', title);
    const head = el('header');
    const x = el('button', 'bk-x', '\u00d7');
    x.type = 'button';
    x.setAttribute('aria-label', 'Chiudi');
    x.onclick = closePop;
    head.append(el('b', '', title), x);
    node.appendChild(head);
    document.body.appendChild(node);
    pop = { name, node, close: null };
    return pop;
  }
  BK.closePop = closePop;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop) closePop(); });
  document.addEventListener('mousedown', (e) => {
    if (pop && !pop.sticky && !pop.node.contains(e.target) && !e.target.closest('.kiwi-controlinput')) closePop();
  });
  let inputVm = null; // il campo di scrittura di Kiwi
  function tool(icon, title, onClick) {
    kiwi.addUi('input', {
      props: ['pluginProps'],
      template: `<div role="button" tabindex="0" title="${title}" aria-label="${title}" @mousedown.prevent @click.stop.prevent="run" @keydown.enter.prevent="run"><i class="fa ${icon}" aria-hidden="true"></i></div>`,
      methods: { run() { inputVm = this.pluginProps.controlinput; BK.minors.guard(() => onClick(inputVm.$refs.input)); } },
    });
  }

  // ================================================================ colori e stile del testo
  const COLOURS = ['Bianco', 'Nero', 'Blu', 'Verde', 'Rosso', 'Marrone', 'Viola', 'Arancione', 'Giallo', 'Verde chiaro', 'Turchese', 'Azzurro', 'Celeste', 'Rosa', 'Grigio', 'Grigio chiaro'];
  const HEX = ['#ffffff', '#000000', '#0000ff', '#009300', '#ff0000', '#7f0000', '#9c009c', '#fc7f00', '#d8d800', '#00d000', '#009393', '#00c8c8', '#3b82f6', '#ff00ff', '#7f7f7f', '#d2d2d2'];
  tool('fa-font', 'Colori e stile del testo', (input) => {
    if (pop && pop.name === 'stile') return closePop();
    const p = openPop('stile', 'Colori e stile');
    const row = el('div', 'bk-styles');
    for (const [label, tag, fn] of [['Grassetto', 'b', 'toggleBold'], ['Corsivo', 'i', 'toggleItalic'], ['Sottolineato', 'u', 'toggleUnderline']]) {
      const b = el('button');
      b.type = 'button';
      b.appendChild(el(tag, '', label));
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => { input.focus(); input[fn](); };
      row.appendChild(b);
    }
    const grid = el('div', 'bk-colours');
    COLOURS.forEach((name, i) => {
      const b = el('button');
      b.type = 'button';
      b.title = name;
      b.setAttribute('aria-label', name);
      b.style.background = HEX[i];
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => { input.focus(); input.setColour(String(i).padStart(2, '0'), HEX[i]); closePop(); };
      grid.appendChild(b);
    });
    const none = el('button', 'bk-plain', 'Togli colori e stile');
    none.type = 'button';
    none.onmousedown = (e) => e.preventDefault();
    none.onclick = () => { input.focus(); input.resetStyles(); closePop(); };
    p.node.append(row, grid, none, el('p', 'bk-hint', 'Vale per quello che scrivi da ora, o per il testo selezionato.'));
    return undefined;
  });

  // ================================================================ faccine (emoji-picker-element, dati in italiano)
  let emojiLib = null;
  const here = new URL('bk/emoji/', document.baseURI).href;
  tool('fa-smile-o', 'Faccine', async (input) => {
    if (pop && pop.name === 'emoji') return closePop();
    const p = openPop('emoji', 'Faccine', true);
    const wait = el('p', 'bk-hint', 'Carico le faccine\u2026');
    p.node.appendChild(wait);
    try {
      if (!emojiLib) emojiLib = Promise.all([import(here + 'picker.js'), import(here + 'i18n-it.js')]);
      const [lib, it] = await emojiLib;
      if (pop !== p) return undefined;
      const Picker = lib.default;
      const picker = new Picker({ locale: 'it', dataSource: here + 'it.json', i18n: it.default });
      picker.className = 'dark';
      picker.addEventListener('emoji-click', (e) => { if (e.detail.unicode) input.insertText(e.detail.unicode); });
      wait.replaceWith(picker);
    } catch (e) {
      emojiLib = null;
      wait.textContent = 'Faccine non disponibili: controlla la connessione e riprova.';
    }
    return undefined;
  });

  // ================================================================ note audio (vedi media.js)
  const LIMIT = 120;
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  tool('fa-microphone', 'Nota audio', async () => {
    if (pop && pop.name === 'audio') return pop.busy ? undefined : closePop();
    const buffer = BK.target('la nota audio');
    if (!buffer) return undefined;
    if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined') return toast('Questo browser non permette di registrare.');
    const p = openPop('audio', 'Nota audio per ' + buffer.name);
    p.sticky = true;
    const info = el('p', 'bk-hint', 'Permetti l\'uso del microfono\u2026');
    info.setAttribute('role', 'status');
    p.node.appendChild(info);
    let stream = null;
    let rec = null;
    let timer = null;
    let url = '';
    const off = () => { clearInterval(timer); if (stream) stream.getTracks().forEach((t) => t.stop()); };
    p.close = () => { off(); if (rec && rec.state !== 'inactive') rec.stop(); if (url) URL.revokeObjectURL(url); };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      info.textContent = e.name === 'NotFoundError' ? 'Non trovo nessun microfono.' : 'Il microfono è bloccato: permettilo dalle impostazioni del sito, accanto all\'indirizzo.';
      return undefined;
    }
    if (pop !== p) return off();
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const parts = [];
    rec = new MediaRecorder(stream, Object.assign({ audioBitsPerSecond: 32000 }, type ? { mimeType: type } : {}));
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    const began = Date.now();
    let secs = 0;
    const stop = el('button', 'bk-main', 'Ferma');
    stop.type = 'button';
    stop.onclick = () => { if (rec.state !== 'inactive') rec.stop(); };
    const show = () => {
      secs = (Date.now() - began) / 1000;
      info.textContent = `\u25cf Registro\u2026 ${mmss(secs)} di ${mmss(LIMIT)}`;
      if (secs >= LIMIT) stop.click();
    };
    rec.onstop = async () => {
      off();
      if (pop !== p) return;
      stop.remove();
      const blob = new Blob(parts, { type: rec.mimeType || type || 'audio/webm' });
      if (!blob.size) { info.textContent = 'Non ho registrato nulla: riprova.'; return; }
      // il file del microfono non dice quanto dura: l'MP3 si', e la barra del tempo funziona
      info.textContent = 'Preparo l\'ascolto\u2026';
      const mp3 = await BK.toMp3(blob).catch(() => blob);
      if (pop !== p) return;
      url = URL.createObjectURL(mp3);
      const a = el('audio');
      a.controls = true;
      a.src = url;
      info.textContent = 'Riascoltala, poi mandala o chiudi per buttarla.';
      const send = el('button', 'bk-main', 'Manda a ' + buffer.name);
      send.type = 'button';
      send.onclick = async () => {
        if (p.busy || !(await BK.agree())) return;
        p.busy = true;
        send.disabled = true;
        const life = BK.life('audio', buffer);
        send.textContent = 'Carico\u2026';
        try {
          let sent = true;
          if (life === 'h' && BK.simos.on()) { // nome che il Kiwi ufficiale riconosce come nota vocale
            BK.simos.say(buffer, await BK.simos.upload(blob, `audio-${Date.now()}.${/mp4/.test(blob.type) ? 'mp4' : 'webm'}`));
          } else {
            const ext = /mpeg/.test(mp3.type) ? 'mp3' : /mp4/.test(mp3.type) ? 'm4a' : /ogg/.test(mp3.type) ? 'ogg' : 'webm';
            const onProgress = (n) => { send.textContent = 'Carico\u2026 ' + n + '%'; };
            let up = null;
            if (life !== 'h') up = await BK.host.once(mp3, { kind: 'audio', life, onProgress });
            else up = await BK.host.once(mp3, { kind: 'audio', life, hours: 2, onProgress }).catch(() => null);
            if (!up) up = await BK.host.upload(mp3, { ext, hours: 2, onProgress });
            sent = BK.deliver(buffer, up.url, `Nota audio${life === 'h' ? '' : ' ' + BKOnce.LIFE[life].audio} (${mmss(secs)}): `, 'la nota audio');
          }
          if (sent) toast('Nota audio mandata a ' + buffer.name + '.');
          p.busy = false;
          if (pop === p) closePop();
        } catch (e) {
          p.busy = false;
          send.disabled = false;
          send.textContent = 'Riprova';
          info.textContent = 'Nota non mandata: ' + e.message + '. La registrazione è ancora qui.';
        }
      };
      p.node.append(a, BK.lifePicker('audio', buffer), BK.lifeWhere('audio'), BK.lifeWarn(), send);
    };
    p.node.appendChild(stop);
    rec.start(1000);
    show();
    timer = setInterval(show, 250);
    return undefined;
  });

  // ================================================================ video brevi, PDF e TXT
  // Niente altri file: chi riceve non deve trovarsi davanti programmi o archivi. Conta il contenuto, non solo il nome.
  const MB = 1e6;
  const VIDEO = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };
  const LONGEST = 60; // secondi
  const lasts = (file) => new Promise((ok) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    const end = (n) => { clearTimeout(t); URL.revokeObjectURL(url); ok(n); };
    const t = setTimeout(() => end(0), 4000); // formato che questo browser non legge: vale il peso
    v.preload = 'metadata';
    v.onloadedmetadata = () => end(Number.isFinite(v.duration) ? v.duration : 0);
    v.onerror = () => end(0);
    v.src = url;
  });
  async function refusal(file, ext) {
    const ONLY = 'Da qui si mandano solo video brevi, PDF e TXT.';
    if (!VIDEO[ext] && ext !== 'pdf' && ext !== 'txt') return ONLY;
    if (!file.size) return 'Il file è vuoto.';
    const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    const text = String.fromCharCode(...head.slice(0, 1024));
    if (VIDEO[ext]) {
      if (ext === 'webm' ? !text.startsWith('\x1aE\xdf\xa3') : text.slice(4, 8) !== 'ftyp') return 'Questo file non è davvero un video. ' + ONLY;
      if (file.size > 20 * MB) return 'Il video è troppo pesante: il massimo è 20 MB. Accorcialo o abbassa la qualità.';
      if (await lasts(file) > LONGEST + 1) return 'Il video è troppo lungo: il massimo è un minuto.';
      return '';
    }
    if (ext === 'pdf' ? !text.includes('%PDF-') : head.includes(0)) return 'Questo file non è davvero un ' + ext.toUpperCase() + '. ' + ONLY;
    return file.size > 5 * MB ? 'Il documento è troppo pesante: il massimo è 5 MB.' : '';
  }
  const askFile = (file) => BK.minors.guard(() => prepareFile(file));
  async function prepareFile(file) {
    const buffer = BK.target('il file');
    if (!buffer) return;
    const ext = ((/\.([a-z0-9]{1,8})$/i.exec(file.name) || [])[1] || '').toLowerCase();
    const no = await refusal(file, ext).catch(() => 'Non riesco a leggere il file.');
    if (no) { toast(no); return; }
    const p = openPop('file', (VIDEO[ext] ? 'Manda il video a ' : 'Manda il documento a ') + buffer.name);
    p.sticky = true;
    const size = file.size > 1e6 ? (file.size / 1e6).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(file.size / 1000)) + ' KB';
    const send = el('button', 'bk-main', 'Manda');
    send.type = 'button';
    const info = el('p', 'bk-hint', 'Documenti e video possono contenere dati nascosti, come nome dell\'autore o luogo.');
    info.setAttribute('role', 'status');
    send.onclick = async () => {
      if (!(await BK.agree())) return;
      send.disabled = true;
      p.busy = true;
      try {
        const hours = Number(BK.life('file'));
        const onProgress = (n) => { send.textContent = 'Carico\u2026 ' + n + '%'; };
        const typed = new Blob([file], { type: VIDEO[ext] || (ext === 'pdf' ? 'application/pdf' : 'text/plain') }); // il browser a volte non sa dirlo
        const up = await BK.host.once(typed, { kind: VIDEO[ext] ? 'video' : 'file', life: 'h', hours, onProgress })
          .catch(() => BK.host.upload(typed, { ext, hours, onProgress })); // sito dei file cifrati fermo
        const name = file.name.replace(/[\x00-\x1f()]/g, ' ').replace(/^(.{50}).*(\.[^.]{1,8})$/, '$1$2').slice(0, 70);
        if (BK.deliver(buffer, up.url, `File ${name} (${size}): `, 'il file')) toast('File mandato a ' + buffer.name + '.');
        if (pop === p) closePop();
      } catch (e) {
        send.disabled = false;
        send.textContent = 'Riprova';
        info.textContent = 'File non mandato: ' + e.message + '.';
      }
      p.busy = false;
    };
    p.node.append(el('p', 'bk-file', file.name + ' · ' + size), BK.lifePicker('file'), BK.lifeWhere('file'), BK.lifeWarn(), send, info);
  }
  BK.askFile = askFile;
  function choose(accept) {
    const i = el('input');
    i.type = 'file';
    i.accept = accept;
    i.style.display = 'none';
    i.onchange = () => {
      const f = i.files[0];
      i.remove();
      if (f) askFile(f);
    };
    document.body.appendChild(i);
    i.click();
  }
  tool('fa-film', 'Manda un video breve', () => {
    if (pop && pop.name === 'filmato') return closePop();
    const buffer = BK.target('il video');
    if (!buffer) return undefined;
    const p = openPop('filmato', 'Manda un video a ' + buffer.name);
    const go = el('button', 'bk-main', 'Scegli un video');
    const doc = el('button', 'bk-link', 'Oppure un documento PDF o TXT');
    go.type = doc.type = 'button';
    go.onclick = () => choose('video/*');
    doc.onclick = () => choose('.pdf,.txt,application/pdf,text/plain');
    p.node.append(go, el('p', 'bk-hint', 'Video brevi: fino a un minuto e 20 MB.'), doc);
    return undefined;
  });

  // ================================================================ videochiamata e altre app
  function linkForm(placeholder, button, parse, before, what) {
    const buffer = state.getActiveBuffer();
    const form = el('form', 'bk-key');
    const input = el('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.autocapitalize = 'off';
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
    form.append(input, el('button', 'bk-main', button));
    form.onsubmit = (e) => {
      e.preventDefault();
      const r = parse(input.value.trim());
      if (r.error) return toast(r.error);
      try { if (!BK.deliver(buffer, r.url, before, what)) return closePop(); } catch (x) { return toast('Invito non mandato: ' + x.message + '.'); }
      toast('Invito mandato a ' + buffer.name + '.');
      return closePop();
    };
    return form;
  }
  const asUrl = (v) => { try { const u = new URL(/^https?:/i.test(v) ? v : 'https://' + v); u.protocol = 'https:'; return u; } catch (e) { return null; } };
  const button = (cls, text, run) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = run; return b; };
  function privateChat(what, why) {
    const buffer = BK.target(what);
    if (buffer && !buffer.isQuery()) { toast(why); return null; }
    return buffer;
  }

  tool('fa-video-camera', 'Videochiamata', () => {
    if (pop && pop.name === 'video') return closePop();
    const buffer = privateChat('l\'invito', 'Per una videochiamata apri prima la chat privata con la persona.');
    if (!buffer) return undefined;
    const p = openPop('video', 'Videochiamata con ' + buffer.name);
    p.sticky = true;
    const start = button('bk-main', 'Crea la stanza e manda l\'invito', () => {
      const room = 'bk-' + Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(36).padStart(2, '0')).join('');
      // p2p spento: audio e video passano dal server e non da una persona all'altra
      const url = `https://meet.ffmuc.net/${room}#config.p2p.enabled=false`;
      if (buffer.getNetwork().state !== 'connected') { toast('Invito non mandato: non sei in linea, riprova appena torna la connessione.'); return; }
      window.open(url + '&userInfo.displayName=' + encodeURIComponent(JSON.stringify(network().nick)), '_blank', 'noopener');
      BK.deliver(buffer, url, 'Ti invito a una videochiamata: ', 'l\'invito');
      closePop();
    });
    const simos = BK.home;
    const site = (label) => button('bk-main', label, () => window.open('https://sylaps.com/', '_blank', 'noopener'));
    // SimosNap ha bloccato Sylaps e puo' bannare chi lo nomina: li' il client apre il sito ma non manda niente (deciso da Zafirho)
    const steps = simos ? [
      button('bk-main', 'Avvia la videochiamata', () => { closePop(); BK.vroom.open(buffer, true); }),
      el('p', 'bk-hint', 'È quella di SimosNap: si apre qui e l\'invito parte quando entri. Vale anche con chi usa il Kiwi di SimosNap. La telecamera parte spenta.'),
    ] : [
      site('1. Apri Sylaps e crea la stanza'),
      linkForm('2. Incolla qui il link della stanza', '3. Manda l\'invito', (v) => {
        const u = asUrl(v);
        return u && /(^|\.)sylaps\.com$/i.test(u.hostname) && u.pathname.length > 1 ? { url: u.href } : { error: 'Incolla il link della stanza, quello che inizia con sylaps.com/.' };
      }, 'Ti invito a una videochiamata: ', 'l\'invito'),
    ];
    const jitsi = el('details', 'bk-more');
    start.className = 'bk-plain';
    jitsi.append(el('summary', '', 'Preferisco Jitsi: un clic solo'), start, el('p', 'bk-hint', 'Si apre in una nuova scheda, senza registrazione, su un server gratuito.'));
    const other = el('details', 'bk-more');
    const visit = site('Apri Sylaps e crea la stanza');
    visit.className = 'bk-plain';
    other.append(el('summary', '', 'Preferisco Sylaps'), visit, el('p', 'bk-hint', 'SimosNap ha bloccato quel sito per ricatti segnalati: il link viene respinto e si rischia un ban. Se vuoi, incolla in chat solo il nome della stanza, a tuo rischio e mai come primo messaggio.'));
    p.node.append(...steps, ...(simos ? [other] : []), jitsi);
    return undefined;
  });

  tool('fa-telegram', 'Continua su Telegram o Teams', () => {
    if (pop && pop.name === 'altrove') return closePop();
    const buffer = privateChat('l\'invito', 'Apri prima la chat privata con la persona.');
    if (!buffer) return undefined;
    const p = openPop('altrove', 'Continua altrove con ' + buffer.name);
    p.sticky = true;
    const teams = el('details', 'bk-more');
    teams.append(el('summary', '', 'Preferisco Teams'), linkForm('Incolla il link di Teams', 'Manda il link', (v) => {
      const u = asUrl(v);
      return u && /^teams\.(live|microsoft)\.com$/i.test(u.hostname) && u.pathname.length > 1 ? { url: u.href } : { error: 'Incolla il link creato da Teams.' };
    }, 'Continuiamo su Teams: ', 'l\'invito'));
    p.node.append(linkForm('Il tuo nome utente Telegram', 'Manda il contatto Telegram', (v) => {
      const name = (/^(?:(?:https?:\/\/)?t\.me\/|@)?(\+[\w-]{10,}|[a-z]\w{3,31})\/?$/i.exec(v) || [])[1];
      return name ? { url: 'https://t.me/' + name } : { error: 'Scrivi il nome utente Telegram, per esempio @nome, o un link t.me.' };
    }, 'Continuiamo su Telegram: ', 'l\'invito'), el('p', 'bk-hint', 'Fuori da qui l\'altra persona vede il profilo che usi su quell\'app.'), teams);
    return undefined;
  });

  // ================================================================ registrazione e accesso con NickServ
  const nick = Vue.observable({ known: BK.isKnown(), since: Date.now(), name: '' });
  BK.onKnown = (v) => { nick.known = v; if (BK.panelKnown) BK.panelKnown(); };
  const strip = (s) => String(s || '').replace(/\x03(\d{1,2}(,\d{1,2})?)?|[\x02\x0f\x11\x16\x1d\x1e\x1f]/g, '').replace(/<[^>]*>/g, '');
  let onServ = null;
  kiwi.on('irc.notice', (ev) => {
    if (onServ && /^nickserv$/i.test(ev.nick || '')) onServ(strip(ev.message));
  });
  kiwi.on('irc.nick', () => { nick.since = Date.now(); });
  kiwi.on('irc.connected', () => { nick.since = Date.now(); });
  function serv(text) {
    const n = network();
    if (!n || n.state !== 'connected') return false;
    n.ircClient.raw('PRIVMSG', 'NickServ', text);
    return true;
  }
  const Account = {
    template: `<div class="bk-modal" @mousedown.self="close"><div class="bk-card" role="dialog" aria-label="Nick registrato">
      <header><h1>{{ step === 'done' ? 'Fatto' : 'Nick ' + name }}</h1><button type="button" class="bk-x" aria-label="Chiudi" @click="close">×</button></header>
      <div v-if="step === 'login' || step === 'new'" class="bk-tabs">
        <button type="button" :class="{ on: step === 'new' }" @click="step = 'new'; reply = ''">Registralo</button>
        <button type="button" :class="{ on: step === 'login' }" @click="step = 'login'; reply = ''">È già mio</button></div>
      <p v-if="reply" class="bk-info" role="status">NickServ: {{ reply }}</p>
      <form v-if="step === 'new'" @submit.prevent="register">
        <p>Registrare <b>{{ name }}</b> è facoltativo. Ti serve per:</p>
        <ul class="bk-list"><li>essere l'unica persona che può usarlo;</li><li>ritrovarlo dopo una disconnessione;</li><li>scrivere a chi accetta messaggi solo da nick registrati.</li></ul>
        <p>Non serve per foto, audio, file e videochiamate, né per amici e bloccati: quelle liste restano in questo browser, e in incognito spariscono quando chiudi la finestra.</p>
        <p>Vuoi un altro nick? Cambialo prima, toccandolo accanto al campo di scrittura.</p>
        <label>Email <span>ci arriva il codice di conferma</span><input v-model.trim="mail" type="email" autocomplete="email" required></label>
        <label>Password<input v-model="pass" type="password" autocomplete="new-password" minlength="5" required></label>
        <label>Ripeti la password<input v-model="again" type="password" autocomplete="new-password" required></label>
        <p v-if="bad" class="bk-bad">{{ bad }}</p>
        <p v-if="left > 0">Prima di registrarlo, il server vuole il nick in uso da un minuto.</p>
        <button class="bk-go" :disabled="!!bad || !mail || !pass || !again || left > 0 || busy">{{ left > 0 ? 'Registra tra ' + left + ' s' : busy ? 'Aspetto NickServ…' : 'Registra' }}</button>
      </form>
      <form v-if="step === 'login'" @submit.prevent="identify">
        <label>Password del nick<input v-model="pass" type="password" autocomplete="current-password" required></label>
        <button class="bk-go" :disabled="!pass || busy">{{ busy ? 'Aspetto NickServ…' : 'Accedi' }}</button>
        <button type="button" class="bk-second" @click="step = 'group'; reply = ''">Ho già un account con un altro nick</button>
      </form>
      <form v-if="step === 'group'" @submit.prevent="join">
        <p>Puoi aggiungere <b>{{ name }}</b> all'account che hai già: varrà la stessa password.</p>
        <label>Nome dell'account<input v-model.trim="owner" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
        <label>Password dell'account<input v-model="pass" type="password" autocomplete="current-password" required></label>
        <button class="bk-go" :disabled="!owner || !pass || (owner + pass).includes(' ') || busy">{{ busy ? 'Aspetto NickServ…' : 'Aggiungi il nick' }}</button>
        <button type="button" class="bk-second" @click="step = 'login'; reply = ''">Torna indietro</button>
      </form>
      <form v-if="step === 'code'" @submit.prevent="confirm">
        <p>Se ti è arrivata un'email dal server, copia qui il codice che contiene. Guarda anche nello spam.</p>
        <label>Codice di conferma<input v-model.trim="code" autocomplete="one-time-code" autocapitalize="off" required></label>
        <button class="bk-go" :disabled="!code || busy">Conferma</button>
      </form>
      <div v-if="step === 'done'"><p>Il nick <b>{{ name }}</b> è riconosciuto.{{ later }}</p>
        <p v-if="home">{{ fresh ? 'Tra 24 ore potrai mettere anche una foto profilo: la trovi' : 'Puoi mettere anche una foto profilo: la trovi' }} nel pannello Better Kiwi, in Impostazioni, sotto nick e password.</p>
        <button type="button" class="bk-go" @click="close">Torna alla chat</button></div>
    </div></div>`,
    data: () => ({ step: 'new', mail: '', pass: '', again: '', code: '', owner: '', reply: '', busy: false, name: network().nick, now: Date.now(), nick, keep: BK.keepsData(), home: BK.home, fresh: false }),
    computed: {
      later() { return this.keep ? '' : ' Dalla prossima volta scrivi la password nella schermata d\'ingresso.'; },
      left() { return Math.max(0, Math.ceil(62 - (this.now - nick.since) / 1000)); },
      bad() {
        if (/\s/.test(this.pass)) return 'La password non può contenere spazi.';
        if (this.pass && this.pass.length < 5) return 'La password deve avere almeno 5 caratteri.';
        if (this.pass && this.pass.toLowerCase() === this.name.toLowerCase()) return 'La password non può essere uguale al nick.';
        if (this.again && this.again !== this.pass) return 'Le due password sono diverse.';
        return '';
      },
    },
    watch: { 'nick.known'(v) { if (v && ['login', 'group'].includes(this.step)) this.finish(); } },
    mounted() {
      this.t = setInterval(() => { this.now = Date.now(); this.name = network() ? network().nick : this.name; }, 500);
      onServ = (m) => this.heard(m);
      this.$nextTick(() => { const i = this.$el.querySelector('input'); if (i) i.focus(); });
    },
    beforeDestroy() { clearInterval(this.t); clearTimeout(this.w); onServ = null; },
    methods: {
      close() { closeAccount(); },
      ask(text) {
        this.reply = '';
        if (!serv(text)) { this.reply = 'non sei in linea, riprova tra poco.'; return; }
        this.busy = true;
        clearTimeout(this.w);
        this.w = setTimeout(() => { if (this.busy) { this.busy = false; this.reply = 'nessuna risposta, riprova tra poco.'; } }, 20000);
      },
      register() { if (!this.bad && this.left <= 0) { this.doing = 'register'; this.ask('REGISTER ' + this.pass + ' ' + this.mail); } },
      identify() { this.doing = 'identify'; this.ask('IDENTIFY ' + this.pass); },
      join() { this.doing = 'identify'; this.ask('GROUP ' + this.owner + ' ' + this.pass); },
      confirm() { this.doing = 'confirm'; this.ask('CONFIRM ' + this.code); },
      finish() { // le conferme possono arrivare due volte (riga del server e NickServ): la seconda non deve salvare una password vuota
        if (this.step === 'done') return;
        this.busy = false;
        this.step = 'done';
        this.fresh = this.doing !== 'identify'; // appena registrato: SimosNap accetta la foto dopo 24 ore
        this.reply = '';
        BK.savePassword(this.name, this.pass);
        if (BK.onAccount) BK.onAccount(this.name, this.pass); // il pannello, se e' aperto
        this.pass = this.again = this.code = '';
      },
      heard(m) {
        if (!this.doing) return;
        this.busy = false;
        this.reply = m;
        if (this.doing === 'identify' && /password accettata|sei già identificato|fai (?:ora |adesso )?parte del gruppo|now in the group of|you are now (identified|recognized)/i.test(m)) this.finish();
        else if (this.doing === 'confirm' && /è stato confermato|has been confirmed/i.test(m)) this.finish();
        else if (this.doing === 'register') {
          if (/password più sicura|non è un indirizzo|limite di|60 secondi|già registrato|already registered|non valid|not a valid|non può essere|cannot be|sintassi|syntax|disabilitat|attendi|wait/i.test(m)) return;
          if (/registrat|registered|confirm|conferma|codice|passcode|email|e-mail/i.test(m)) this.step = 'code';
        }
      },
    },
  };
  // uscire dall'account senza lasciare la chat, come nel Kiwi di SimosNap
  BK.leaveAccount = () => {
    if (!window.confirm('Uscire dall\'account?\n\nResti in chat, ma il nick non risulta più riconosciuto. Se la password è salvata, al prossimo ingresso lo sarà di nuovo.')) return;
    if (serv('LOGOUT')) toast('Uscita dall\'account chiesta a NickServ.'); else toast('Non sei in linea: riprova appena torna la connessione.');
  };
  let account = null;
  function closeAccount() {
    if (!account) return;
    const v = account;
    account = null;
    v.$el.remove();
    v.$destroy();
  }
  function openAccount() {
    const n = network();
    if (account || !n) return;
    if (n.state !== 'connected') { toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    closePop();
    account = new (Vue.extend(Account))();
    account.$mount();
    document.body.appendChild(account.$el);
  }
  BK.openAccount = openAccount;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAccount(); });

  // ================================================================ testata: nick, elenco canali
  const Who = {
    data: () => ({ nick }),
    template: '<div v-if="!nick.known" class="bk-head"><a title="Registra il nick o accedi" @click="go"><i class="fa fa-sign-in" aria-hidden="true"></i> <span>Registra nick</span></a></div>',
    methods: { go: openAccount },
  };
  kiwi.addUi('header_channel', Who);
  // nelle chat private da telefono lo spazio serve al resto: per registrarsi c'e' il menu a sinistra
  kiwi.addUi('header_query', Object.assign({}, Who, { template: Who.template.replace('"bk-head"', '"bk-head query"') }));
  kiwi.addUi('header_channel', {
    template: '<div class="bk-head"><a role="button" tabindex="0" title="Tutti i canali" aria-label="Tutti i canali" @click="go" @keydown.enter.prevent="go" @keydown.space.prevent="go"><i class="fa fa-list" aria-hidden="true"></i></a></div>',
    methods: {
      go() {
        const n = network();
        if (!n || n.state !== 'connected') return;
        if (!n.channel_list.length && n.channel_list_state !== 'updating') {
          n.channel_list_state = 'updating';
          n.ircClient.raw('LIST');
        }
        n.showServerBuffer('channels');
      },
    },
  });

  // la propria scheda: dal proprio avatar o nick in alto a sinistra, da qualunque conversazione
  function openMe() {
    const n = network();
    const me = n && (state.getUser(n.id, n.nick) || state.addUser(n.id, { nick: n.nick }));
    if (!me) return;
    const b = state.getActiveBuffer();
    if (state.ui.is_narrow) state.$emit('statebrowser.hide');
    else if (document.querySelector('.kiwi-userbox .bk-motto-go')) { // gia' aperta: il secondo tocco la chiude
      const other = b && b.isQuery() && state.getUser(n.id, b.name);
      if (other) state.$emit('userbox.show', other, { buffer: b });
      else if (b && b.isChannel()) state.$emit('sidebar.show');
      else state.$emit('userbox.hide');
      return;
    }
    state.$emit('userbox.show', me, { buffer: b });
  }
  BK.openMe = openMe;
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('.kiwi-statebrowser-usermenu')) openMe();
  });
  // riga in alto a sinistra: il proprio nick al posto del nome della rete
  kiwi.addUi('browser', {
    data: () => ({ nick, home: BK.home }),
    computed: {
      me() { const n = network(); return n ? n.nick : ''; },
      on() { const n = network(); return !!n && n.state === 'connected'; },
    },
    template: '<div class="bk-me"><b role="button" tabindex="0" title="Apri il tuo profilo" @click="mine" @keydown.enter="mine"><span>{{ me }}</span> <i class="fa fa-pencil" aria-hidden="true"></i></b><small>{{ on ? "Connesso" : "Non in linea" }}<template v-if="on"> · <a v-if="nick.known && home" @click="photo">foto profilo</a><a v-else-if="!nick.known" @click="go">registra il nick</a></template></small></div>',
    methods: { go: openAccount, photo: () => BK.openAvatar(), mine: openMe },
  });
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/avatar.js
try {
// Better Kiwi web - avatar di chi ha il nick registrato, sul servizio di SimosNap.
// Protocollo del loro plugin-avatar-upload.js: gettone EXTJWT in "authorization", PNG 200x200 nel campo "image".
/* global kiwi, BK */
kiwi.plugin('better-kiwi-avatar', (kiwi) => {
  'use strict';
  const { Vue, state } = kiwi;
  const API = (state.settings.betterKiwi || {}).avatarUpload || 'https://www.simosnap.org/upload.php';
  const SIZE = 200;
  const network = () => state.networks[0];

  const Box = {
    template: `<div class="bk-modal" @mousedown.self="close"><div class="bk-card" role="dialog" aria-label="Foto profilo">
      <header><h1>{{ done ? 'Fatto' : 'Foto profilo' }}</h1><button type="button" class="bk-x" aria-label="Chiudi" @click="close">×</button></header>
      <p v-if="error" class="bk-error" role="alert">{{ error }}</p>
      <template v-if="done"><p>La nuova foto profilo è online. Chi è già in chat potrebbe vederla dopo aver ricaricato la pagina.</p>
        <button type="button" class="bk-go" @click="close">Torna alla chat</button></template>
      <template v-else>
        <canvas v-show="img" ref="view" class="bk-ava" width="${SIZE}" height="${SIZE}" aria-label="Anteprima della foto profilo" @pointerdown="grab" @pointermove="move" @pointerup="hold = null" @pointercancel="hold = null"></canvas>
        <template v-if="img">
          <label>Ingrandisci<input v-model.number="zoom" type="range" min="1" max="4" step="0.05"></label>
          <p><small>Trascina la foto per centrarla.</small></p>
          <ul class="bk-list"><li>La foto profilo è pubblica: la vede chiunque sia in chat, anche con altri client.</li><li>Sono vietate nudità e immagini sessuali o per soli adulti: SimosNap può sospendere l'account.</li></ul>
          <label class="bk-check"><input v-model="agreed" type="checkbox"><span>La foto rispetta queste regole</span></label>
          <button type="button" class="bk-go" :disabled="!agreed || busy" @click="send">{{ busy ? 'Carico…' : 'Usa questa foto' }}</button>
        </template>
        <p v-else>Scegli una foto o un disegno. È legata al tuo nick registrato e resta su SimosNap. Serve un nick registrato da almeno 24 ore.</p>
        <button type="button" :class="img ? 'bk-second' : 'bk-go'" :disabled="busy" @click="$refs.file.click()">{{ img ? 'Cambia foto' : 'Scegli una foto' }}</button>
        <input ref="file" type="file" accept="image/*" hidden @change="load">
      </template></div></div>`,
    data: () => ({ img: null, zoom: 1, x: 0.5, y: 0.5, hold: null, agreed: false, busy: false, done: false, error: '' }),
    watch: { zoom() { this.draw(); } },
    methods: {
      close() { closeBox(); },
      load(ev) {
        const file = ev.target.files[0];
        ev.target.value = '';
        if (!file) return;
        this.error = '';
        const url = URL.createObjectURL(file);
        const i = new Image();
        i.onload = () => {
          URL.revokeObjectURL(url);
          this.img = Object.freeze({ el: i });
          Object.assign(this, { zoom: 1, x: 0.5, y: 0.5, agreed: false });
          this.$nextTick(this.draw);
        };
        i.onerror = () => { URL.revokeObjectURL(url); this.error = 'Non riesco a leggere questa immagine: prova con una foto JPG o PNG.'; };
        i.src = url;
      },
      side() { return Math.min(this.img.el.naturalWidth, this.img.el.naturalHeight) / this.zoom; },
      draw() {
        if (!this.img) return;
        const { el } = this.img;
        const s = this.side();
        const g = this.$refs.view.getContext('2d');
        g.clearRect(0, 0, SIZE, SIZE);
        g.imageSmoothingQuality = 'high';
        g.drawImage(el, (el.naturalWidth - s) * this.x, (el.naturalHeight - s) * this.y, s, s, 0, 0, SIZE, SIZE);
      },
      grab(e) {
        e.target.setPointerCapture(e.pointerId);
        this.hold = { px: e.clientX, py: e.clientY, x: this.x, y: this.y };
      },
      move(e) {
        if (!this.hold) return;
        const { el } = this.img;
        const s = this.side();
        const at = (from, d, room) => (room > 0 ? Math.max(0, Math.min(1, from - (d * s) / SIZE / room)) : 0.5);
        this.x = at(this.hold.x, e.clientX - this.hold.px, el.naturalWidth - s);
        this.y = at(this.hold.y, e.clientY - this.hold.py, el.naturalHeight - s);
        this.draw();
      },
      async send() {
        this.busy = true;
        this.error = '';
        try {
          const png = await new Promise((r) => { this.$refs.view.toBlob(r, 'image/png'); });
          const body = new FormData();
          body.append('image', png, 'avatar.png');
          const authorization = await BK.simosnapToken();
          const r = await fetch(API, { method: 'POST', headers: { authorization }, body, credentials: 'omit' })
            .catch(() => { throw new Error('SimosNap non è raggiungibile: riprova tra poco.'); });
          if (!r.ok) {
            const why = (await r.text().catch(() => '')).trim();
            throw new Error(why === 'ACCOUNT_TOO_NEW' ? 'Il tuo nick deve essere registrato da almeno 24 ore: riprova più tardi.' : 'SimosNap ha rifiutato l\'immagine (codice ' + r.status + '). Riprova o scegline un\'altra.');
          }
          const n = network();
          const me = state.getUser(n.id, n.nick);
          BK.newPhoto(n, (me && me.account) || n.nick);
          this.done = true;
        } catch (e) {
          this.error = e.message;
        }
        this.busy = false;
      },
    },
  };
  let box = null;
  function closeBox() {
    if (!box) return;
    box.$el.remove();
    box.$destroy();
    box = null;
  }
  BK.openAvatar = () => BK.minors.guard(openAvatar);
  const openAvatar = () => {
    const n = network();
    if (box || !n) return;
    if (n.state !== 'connected') { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    if (BK.minors.refuse()) return;
    if (!BK.isKnown()) { BK.openAccount(); return; }
    box = new (Vue.extend(Box))();
    box.$mount();
    document.body.appendChild(box.$el);
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBox(); });
});

} catch (e) { setTimeout(() => { throw e; }); }
// bk/columns.js
try {
// Better Kiwi web - larghezza delle colonne al computer: si trascina il bordo, doppio clic per tornare
// alla misura di partenza. Le misure restano in questo browser.
/* global kiwi, BK */
kiwi.plugin('better-columns', (kiwi) => {
  'use strict';
  const KEY = 'larghezze_v1';
  const root = document.documentElement;
  // lato = bordo su cui sta la maniglia
  const COLS = {
    pannello: { side: 'right', min: 300, max: 640, label: 'Larghezza del pannello' },
    chat: { side: 'right', min: 170, max: 460, label: 'Larghezza della lista delle chat' },
    nomi: { side: 'left', min: 150, max: 460, label: 'Larghezza della lista dei nomi' },
    scheda: { side: 'left', min: 260, max: 720, label: 'Larghezza della scheda' },
  };
  const saved = Object.assign({}, BK.read(KEY));
  // ogni colonna lascia sempre spazio ai messaggi
  const fit = (name, w) => Math.round(Math.max(COLS[name].min, Math.min(COLS[name].max, window.innerWidth * 0.45, w)));
  function apply(name) {
    const w = Number(saved[name]);
    root.classList.toggle('bk-w-' + name, !!w);
    if (w) root.style.setProperty('--bk-' + name, fit(name, w) + 'px');
    else root.style.removeProperty('--bk-' + name);
  }
  // la misura, per chi usa un lettore di schermo
  const tell = (h, box, name) => Object.entries({ min: COLS[name].min, max: COLS[name].max, now: box.offsetWidth }).forEach(([k, v]) => h.setAttribute('aria-value' + k, v));
  const applyAll = () => Object.keys(COLS).forEach(apply);
  // Kiwi misura lo spazio solo quando cambia la finestra
  const done = () => { BK.write(KEY, saved); window.dispatchEvent(new Event('resize')); };

  function handle(box, nameOf, side) {
    if (!box || box.querySelector(':scope > .bk-drag')) return;
    const h = document.createElement('div');
    h.className = 'bk-drag ' + side;
    h.tabIndex = 0;
    h.title = 'Trascina per allargare o stringere. Doppio clic: misura di partenza';
    h.setAttribute('role', 'separator');
    h.setAttribute('aria-orientation', 'vertical');
    h.setAttribute('aria-label', COLS[nameOf()].label);
    const grow = side === 'right' ? 1 : -1;
    let from = null;
    h.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      from = { x: e.clientX, w: box.offsetWidth, name: nameOf(), moved: false };
      h.setPointerCapture(e.pointerId); // cosi' il pannello, che e' una cornice, non si prende il mouse
      h.classList.add('on');
      document.body.classList.add('bk-dragging');
    });
    h.addEventListener('pointermove', (e) => {
      if (!from || (!from.moved && Math.abs(e.clientX - from.x) < 3)) return;
      from.moved = true;
      saved[from.name] = fit(from.name, from.w + (e.clientX - from.x) * grow);
      apply(from.name);
    });
    const end = () => {
      if (!from) return;
      const { moved } = from;
      from = null;
      h.classList.remove('on');
      document.body.classList.remove('bk-dragging');
      if (moved) done();
    };
    h.addEventListener('pointerup', end);
    h.addEventListener('pointercancel', end);
    h.addEventListener('lostpointercapture', end);
    h.addEventListener('click', (e) => e.stopPropagation());
    h.addEventListener('dblclick', () => {
      delete saved[nameOf()];
      apply(nameOf());
      done();
    });
    h.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -20, ArrowRight: 20 }[e.key];
      if (!step) return;
      e.preventDefault();
      e.stopPropagation();
      saved[nameOf()] = fit(nameOf(), box.offsetWidth + step * grow);
      apply(nameOf());
      tell(h, box, nameOf());
      done();
    });
    h.addEventListener('focus', () => tell(h, box, nameOf()));
    tell(h, box, nameOf());
    box.appendChild(h);
  }

  function place() {
    if (window.innerWidth <= 769) return;
    handle(document.getElementById('bk-panel'), () => 'pannello', 'right');
    handle(document.querySelector('.kiwi-statebrowser'), () => 'chat', 'right');
    const side = document.querySelector('.kiwi-sidebar');
    if (side) {
      const name = () => (side.classList.contains('kiwi-sidebar-section-nicklist') ? 'nomi' : 'scheda');
      handle(side, name, 'left');
      const h = side.querySelector(':scope > .bk-drag');
      h.setAttribute('aria-label', COLS[name()].label);
    }
  }
  applyAll();
  window.addEventListener('resize', applyAll);
  setInterval(place, 700);
});

} catch (e) { setTimeout(() => { throw e; }); }
