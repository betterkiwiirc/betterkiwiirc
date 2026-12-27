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
