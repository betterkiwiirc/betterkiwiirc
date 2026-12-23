// Better KiwiIrc web - parti che l'addon non ha perche' le faceva il sito di SimosNap:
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
  const HIST_DAYS = 14;
  const HIST_CHATS = 40;
  const HIST_MSGS = 200;
  const HIST_CHARS = 1500000;

  // ---------------------------------------------------------------- memoria
  const ss = {
    get(k) { try { return JSON.parse(sessionStorage.getItem('bk:' + k)); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem('bk:' + k, JSON.stringify(v)); } catch (e) { /* niente memoria */ } },
    del(k) { try { sessionStorage.removeItem('bk:' + k); } catch (e) { /* niente memoria */ } },
  };
  let login = BK.read(LOGIN) || {};
  let session = ss.get('session'); // presente se la pagina e' stata ricaricata o chiusa dal telefono
  let remember = !!login.remember;
  let net = null;
  let leaving = false;
  let inChat = false;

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
  function touchHistory() {
    if (!histTimer) histTimer = setTimeout(saveHistory, 1500);
  }
  kiwi.on('message.new', (ev) => {
    const m = ev && ev.message;
    const b = ev && ev.buffer;
    if (restoring || !m || !b || m.ignore || !b.isQuery() || isService(b.name)) return;
    if (!['privmsg', 'action', 'notice'].includes(m.type) || !m.nick || m.nick === '*') return;
    const key = low(b.name);
    const chat = hist[key] || (hist[key] = { name: b.name, msgs: [] });
    if (chat.msgs.some((x) => x.t === m.time && x.n === m.nick && x.m === m.message)) return;
    chat.msgs.push({ t: m.time, n: m.nick, m: m.message, y: m.type });
    touchHistory();
  });
  kiwi.on('buffer.close', (ev) => {
    if (leaving || !ev || !ev.buffer || !ev.buffer.isQuery()) return;
    delete hist[low(ev.buffer.name)]; // chat chiusa a mano: non torna
    touchHistory();
  });
  // chiude una chat privata e restituisce la funzione per riaprirla com'era
  BK.closeChat = (b) => {
    const key = low(b.name);
    const copy = hist[key] && JSON.parse(JSON.stringify(hist[key]));
    const name = b.name;
    state.removeBuffer(b);
    return () => {
      if (copy) {
        const now = hist[key];
        hist[key] = { name, msgs: copy.msgs.concat(now ? now.msgs : []) };
      }
      const old = state.getBufferByName(net.id, name);
      if (old) return state.setActiveBuffer(net.id, name);
      if (copy) restoreChats();
      else state.addBuffer(net.id, name);
      touchHistory();
      return state.setActiveBuffer(net.id, name);
    };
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
          state.addMessage(b, { time: m.t, nick: m.n, message: m.m, type: m.y, tags: { 'bk/saved': '1' } });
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
  // Kiwi rende cliccabile solo un indirizzo completo di https://, ma a chi non e' registrato il server
  // potrebbe non lasciar passare i link, anche senza dirlo. Per saperlo ne mando uno a me: se torna, passano.
  // Una prova per collegamento, prima del primo invio; in chat non si vede.
  let links = null; // promessa della prova
  let linksNow = false;
  BK.linksNow = () => known || linksNow;
  BK.linksOk = () => {
    if (known) return Promise.resolve(true);
    if (!net || net.state !== 'connected') return Promise.resolve(false);
    if (!links) {
      const mine = net.nick;
      const text = 'https://betterkiwiirc.github.io/betterkiwiirc/ prova ' + Math.random().toString(36).slice(2);
      const test = new Promise((resolve) => {
        const no = ['404', '408', '477', '531', '936', '937'];
        const done = (v) => {
          clearTimeout(timer);
          kiwi.off('irc.raw.PRIVMSG', back);
          for (const c of no) kiwi.off('irc.raw.' + c, refused);
          resolve(v);
        };
        const back = (cmd, ev, n) => {
          if (n !== net || !ev.params || ev.params[1] !== text) return;
          ev.handled = true;
          done(true);
        };
        const refused = (cmd, ev, n) => {
          if (n !== net || low((ev.params || [])[1]) !== low(mine)) return;
          ev.handled = true;
          done(false);
        };
        const timer = setTimeout(() => done(false), 3000);
        kiwi.on('irc.raw.PRIVMSG', back);
        for (const c of no) kiwi.on('irc.raw.' + c, refused);
        net.ircClient.raw('PRIVMSG', mine, text);
      });
      links = test;
      test.then((v) => { if (links === test) linksNow = v; });
    }
    return links;
  };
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
  let identTimer = null;
  function secret() {
    const s = BK.read(K.SECRET);
    return (s && s.password) || '';
  }
  kiwi.on('irc.raw.900', () => setKnown(true));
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
  const routes = (conf.routes && conf.routes.length) ? conf.routes : [Object.assign({ name: 'diretta' }, state.settings.startupOptions)];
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
    } else if (Date.now() - hiddenAt > 15000 || (net && net.state !== 'connected')) checkAlive();
  });
  window.addEventListener('pagehide', () => { if (histTimer) saveHistory(); });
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
  }
  setInterval(rememberChannels, 3000);

  // Il server non offre SASL: ci si identifica con NickServ subito dopo. Senza questo Kiwi scrive
  // "Accesso fallito" in rosso anche quando l'accesso riesce.
  kiwi.on('irc.sasl failed', (ev, n, info) => { if (ev && ev.reason === 'capability_missing' && info) info.handled = true; });

  // ---------------------------------------------------------------- uscita
  function leave(wipe, message) {
    leaving = true;
    saveHistory();
    ss.del('session');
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
  const Start = {
    template: `
      <div class="bk-start">
        <main v-if="!auto" class="bk-home">
        <section class="bk-hero">
          <p class="bk-brand"><img src="bk/icons/icon-192.png" alt="" width="44" height="44"> Better KiwiIrc</p>
          <h1>Conosci gente nuova, senza registrarti</h1>
          <p class="bk-lead">Una chat anonima e gratuita: scegli un nome, entra e saluta. C'è chi ha voglia di parlare, in compagnia o a tu per tu.</p>
          <ul class="bk-perks">
            <li><i class="fa fa-comments" aria-hidden="true"></i><span><b>Incontra persone</b> nei canali, poi continua in privato con chi ti va.</span></li>
            <li><i class="fa fa-camera" aria-hidden="true"></i><span><b>Foto e audio a tempo</b>, anche per una sola visualizzazione.</span></li>
            <li><i class="fa fa-shield" aria-hidden="true"></i><span><b>Decidi tu con chi parlare</b>: i blocchi restano anche dopo una disconnessione.</span></li>
          </ul>
        </section>
        <form class="bk-card" @submit.prevent="go(false)">
          <p v-if="message" class="bk-info">{{ message }}</p>
          <div v-if="error" class="bk-error" role="alert">{{ error }}
            <details v-if="trace"><summary>Dettagli tecnici</summary><pre>{{ trace }}</pre></details></div>
          <div v-if="busyNick" class="bk-info">La chat è già aperta in un'altra scheda{{ busyNick === '?' ? '' : ' come ' + busyNick }}.
            <button type="button" class="bk-second" @click="takeOver">Spostala qui</button></div>
          <label class="bk-name">Come vuoi farti chiamare?<input v-model.trim="nick" name="username" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="31" placeholder="il tuo nick" required></label>
          <p v-if="nick && !nickOk" class="bk-bad">Il nick non può iniziare con un numero né contenere spazi, accenti o punti.</p>
          <button class="bk-go" :disabled="working || !ready">{{ working ? 'Mi collego…' : 'Entra in chat' }}</button>
          <p class="bk-pact">Entrando accetti di trattare gli altri con rispetto, secondo la <a href="https://www.simosnap.org/index.php/info/netiquette" target="_blank" rel="noopener noreferrer">netiquette</a>.</p>
          <details class="bk-fold bk-about-me" :open="!!(age || sex || city) || !ageOk"><summary>Raccontati un po' <span>facoltativo</span></summary>
            <p>Età, genere e città non sono obbligatori. Se li scrivi, li vede chiunque sia in chat.</p>
            <div class="bk-row">
              <label>Età<input v-model.number="age" type="number" inputmode="numeric" :min="minAge" max="99"></label>
              <label>Genere<select v-model="sex"><option value="">Non indicato</option><option value="F">Donna</option><option value="M">Uomo</option><option value="O">Altro</option></select></label>
            </div>
            <p v-if="!ageOk" class="bk-bad">L'età deve essere tra {{ minAge }} e 99 anni, oppure vuota.</p>
            <label>Città<input v-model.trim="city" maxlength="40" autocomplete="off"></label>
            <p>Scegli il genere in cui ti riconosci: fingersi qualcun altro non è permesso. Alcuni canali sono riservati a chi ha almeno 18 anni.</p></details>
          <details class="bk-fold bk-mine-nick" :open="!!password"><summary>Ho già un nick registrato</summary>
            <label>Password del nick<input v-model="password" type="password" name="password" autocomplete="current-password"></label></details>
          <details class="bk-fold"><summary>Scegli i canali</summary>
            <label>Canali <span>separati da virgola</span><input v-model.trim="channels" name="channels" autocapitalize="off" spellcheck="false"></label>
            <p>Un canale è una stanza dove si parla in gruppo. Dopo l'ingresso puoi sfogliare l'elenco completo.</p></details>
          <label class="bk-check"><input v-model="keep" type="checkbox"><span>Ricordami su questo dispositivo
            <small>Conserva questi dati, la password e le chat private degli ultimi 14 giorni. Lascialo spento sui dispositivi condivisi.</small></span></label>
        </form>
        <section class="bk-more-info">
          <details class="bk-fold"><summary>Per stare bene insieme</summary>
            <ul>
              <li>Saluta, usa parole gentili, non scrivere tutto in maiuscolo.</li>
              <li>In privato accetta un "no": chi insiste si blocca con un tocco.</li>
              <li>Niente insulti, spam o pubblicità. I moderatori possono allontanare chi disturba.</li>
              <li>Non fingerti un'altra persona e non mandare foto di altri senza permesso.</li>
              <li>Per entrare servono almeno {{ minAge }} anni. Non dare telefono, indirizzo o dati bancari a chi conosci appena.</li>
            </ul></details>
          <details class="bk-fold"><summary>Quanto è anonima?</summary>
            <p>Non chiediamo nome vero, email o telefono. Ma anonimato non vuol dire invisibilità: il server della chat vede il tuo indirizzo IP, e ognuno risponde di quello che scrive e manda.</p>
            <p>Chi riceve una foto o un audio può sempre conservarli per tutelarsi.</p>
            <p>Il server predefinito non ammette VPN, proxy o Tor non autorizzati.</p></details>
          <details class="bk-fold"><summary>Serve registrare il nick?</summary>
            <p>No: chat, amici, bloccati, foto, audio, file e videochiamate funzionano anche senza.</p>
            <p>Registrarlo serve a tenerlo tuo: nessun altro può usarlo, lo ritrovi dopo una disconnessione e puoi avere un avatar. Si fa dalla chat.</p></details>
          <details class="bk-fold"><summary>Cosa resta su questo dispositivo?</summary>
            <p>Amici, bloccati e impostazioni restano in questo browser anche senza "Ricordami" e senza nick registrato.</p>
            <p>In una finestra in incognito spariscono quando la chiudi. Per conservarli usa Backup, nel pannello Better KiwiIrc.</p>
            <p>Su un dispositivo non tuo scegli "Esci e cancella tutto da qui".</p></details>
          <details class="bk-fold"><summary>Come funziona e chi gestisce la chat</summary>
            <p>Better KiwiIrc è un client IRC per il browser, basato su KiwiIRC. IRC è un sistema di chat aperto: noi facciamo la finestra, i canali e i moderatori sono del server a cui ti colleghi.</p>
            <p>Il server predefinito è <a href="https://www.simosnap.org/" target="_blank" rel="noopener noreferrer">SimosNap</a>, rete IRC italiana. È un progetto indipendente: non siamo affiliati né approvati da SimosNap o dagli autori di KiwiIRC.</p>
            <p><a href="CREDITI.txt" target="_blank">Crediti e licenze</a> · <a href="https://github.com/betterkiwiirc/betterkiwiirc" target="_blank" rel="noopener noreferrer">Pagina del progetto</a></p></details>
        </section>
        </main>
        <div v-else class="bk-card bk-auto" role="status">
          <img src="bk/icons/icon-192.png" alt="" width="72" height="72">
          <p>Rientro in chat come <b>{{ nick }}</b>…</p>
          <button type="button" class="bk-second" @click="stopAuto">Annulla</button>
        </div>
      </div>`,
    data() {
      const s = session || login;
      return {
        nick: s.nick || '', password: secret(), age: s.age || '', sex: s.sex || '', city: s.city || '',
        channels: decodeURIComponent(location.hash || '') || s.channels || state.settings.startupOptions.channel || '',
        keep: remember, working: false, auto: !!session, error: '', trace: '', busyNick: '',
        message: ss.get('message') || '',
        minAge: state.getSetting('settings.plugin-asl.allowedAge').min,
      };
    },
    computed: {
      nickOk() { return /^[a-z_\\[\]{}^`|][a-z0-9_\-\\[\]{}^`|]*$/i.test(this.nick); },
      ageOk() { return this.age === '' || (Number.isInteger(this.age) && this.age >= this.minAge && this.age <= 99); },
      ready() { return this.nickOk && this.ageOk; },
    },
    created() {
      ss.del('message');
      if (session) {
        if (session.password && !this.password) this.password = session.password;
        this.go(false);
      }
    },
    methods: {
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
      async go(force) {
        if (this.working || !this.ready) return;
        this.working = true;
        this.error = '';
        this.message = '';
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
            : 'Non riesco a raggiungere SimosNap. Controlla la connessione e riprova tra poco.';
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
        const data = { nick: this.nick, age: this.age, sex: this.sex, city: this.city, channels: this.channels };
        login = remember ? Object.assign({ remember: true, route: login.route }, data) : { route: login.route };
        BK.write(LOGIN, login);
        // la sessione della scheda basta a rientrare dopo un ricaricamento
        session = Object.assign(remember ? {} : { password: this.password }, data);
      },
      prepare() {
        const r = routes[0];
        const asl = this.age || this.sex || this.city
          ? '[' + [this.age || '*', this.sex || 'U'].concat(this.city ? this.city.replace(/[[\]/]/g, ' ') : []).join('/') + ']' : 'SimosNap Webchat User';
        if (!net) {
          net = state.addNetwork('SimosNap', this.nick, { server: r.server, port: r.port, tls: r.tls, direct: r.direct, path: r.path || '' });
          net.ircClient.on('raw', (ev) => { if (ev && ev.from_server) lastLine = Date.now(); });
          net.ircClient.on('registered', () => { connectedAt = Date.now(); joining = 0; identifySoon(); });
          net.ircClient.on('close', onGivenUp);
          net.ircClient.on('connecting', () => { links = null; linksNow = false; setKnown(false); joining = Date.now(); });
        }
        net.connection.nick = this.nick;
        net.password = this.password; // usata solo se il server offre SASL
        net.gecos = asl;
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
        state.setActiveBuffer(net.id, (first || net.serverBuffer()).name);
      },
      finish() {
        inChat = true;
        if (remember) BK.write(LOGIN, login);
        ss.set('session', session);
        state.persistence.watchStateForChanges();
        this.$emit('start');
      },
    },
  };
  kiwi.addStartup('better-kiwi', Start);

  // ---------------------------------------------------------------- pannello
  let panel = null;
  const phone = () => window.innerWidth <= 769;
  function togglePanel(show) {
    if (!panel) {
      panel = document.createElement('aside');
      panel.id = 'bk-panel';
      panel.setAttribute('aria-label', 'Pannello Better KiwiIrc');
      const bar = document.createElement('header');
      const icon = document.createElement('img');
      icon.src = 'bk/icons/icon-32.png';
      icon.alt = '';
      const title = document.createElement('b');
      title.textContent = 'Better KiwiIrc';
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = '\u00d7';
      x.setAttribute('aria-label', 'Chiudi il pannello');
      x.onclick = () => togglePanel(false);
      bar.append(icon, title, x);
      const frame = document.createElement('iframe');
      frame.title = 'Pannello Better KiwiIrc';
      frame.src = 'bk/panel/index.html';
      panel.append(bar, frame);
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
  document.addEventListener('keydown', (e) => {
    if (e.altKey && e.shiftKey && e.code === 'KeyK' && inChat) {
      e.preventDefault();
      togglePanel();
    }
  });

  kiwi.addUi('browser', {
    template: `
      <div class="bk-tools">
        <button type="button" class="bk-open" @click="open"><img src="bk/icons/icon-32.png" alt=""> Better KiwiIrc</button>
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
