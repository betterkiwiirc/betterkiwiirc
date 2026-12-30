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
