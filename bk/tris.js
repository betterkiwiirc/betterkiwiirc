// Better KiwiIrc web - tris nelle chat private, con tempo per ogni mossa e punteggio.
// Tra due Better KiwiIrc le mosse viaggiano in messaggi invisibili (TAGMSG). Con gli altri programmi si gioca
// a parole: l'altra persona risponde SI e poi scrive il numero della casella.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-tris', (kiwi) => {
  'use strict';
  const state = kiwi.state;
  const Vue = kiwi.Vue;
  const TAG = '+betterkiwiirc.github.io/tris';
  const SECS = 30; // per mossa
  const SLOW = 90; // per mossa, se l'altra persona gioca scrivendo
  const GRACE = 6; // ritardo della rete tollerato prima di dire che il tempo e' finito
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const INVITE = /^Ti sfido a tris! .*\(partita ([a-z0-9]{4})\)$/;
  const low = (s) => String(s || '').toLowerCase();
  // una partita per chat: phase = invito (ricevuto) | attesa (mandato) | gioco | fine | chiusa
  const games = Vue.observable({});
  const clock = Vue.observable({ now: Date.now() });

  const buffer = (g) => state.getBufferByName(g.net, g.nick);
  const online = (g) => { const n = state.getNetwork(g.net); return n && n.state === 'connected' ? n : null; };
  const tags = (g) => { const n = online(g); return !!n && n.ircClient.network.cap.isEnabled('message-tags'); };
  function send(g, ...parts) {
    const n = online(g);
    if (n && tags(g)) n.ircClient.tagmsg(g.nick, { [TAG]: [g.id, ...parts].join('.') });
  }
  function write(g, text) {
    const b = buffer(g);
    if (!b || !online(g)) return;
    g.writing = true;
    try { b.say(text); } finally { g.writing = false; }
  }
  const board = (g) => [0, 3, 6].map((i) => g.cells.slice(i, i + 3).map((c, j) => c || i + j + 1).join(' ')).join(' / ');
  const winner = (cells) => LINES.find(([a, b, c]) => cells[a] && cells[a] === cells[b] && cells[a] === cells[c]) || null;

  function make(net, nick, id, phase) {
    const old = games[low(nick)];
    const g = {
      net, nick, id, phase, host: phase === 'attesa', words: false, writing: false, small: false, round: 0,
      me: 'X', turn: false, cells: Array(9).fill(''), line: null, until: Date.now() + 120000, secs: 120,
      won: '', why: '', again: false, asked: false, score: old && old.net === net ? old.score : { me: 0, other: 0, even: 0 },
    };
    Vue.set(games, low(nick), g);
    return games[low(nick)];
  }
  const limit = (g) => { g.secs = g.words ? SLOW : SECS; g.until = Date.now() + g.secs * 1000; };
  // chi inizia ha la X; la prima volta tocca a chi e' stato sfidato, poi a turno
  function begin(g, round) {
    const mine = (round % 2 === 1) !== g.host;
    Object.assign(g, { phase: 'gioco', round, me: mine ? 'X' : 'O', turn: mine, cells: Array(9).fill(''), line: null, won: '', why: '', again: false, asked: false });
    limit(g);
    if (g.words) write(g, `Tris! Tu sei ${mine ? 'O' : 'X'}. ${mine ? 'Inizio io' : 'Inizi tu: scrivi il numero della casella'}. ${board(g)}`);
  }
  function end(g, won, why) {
    if (g.phase !== 'gioco') return;
    Object.assign(g, { phase: 'fine', won, why, turn: false });
    g.score[won] += 1;
    if (g.words) {
      const how = { me: 'Ho vinto io', other: 'Hai vinto tu', even: 'Pareggio' }[won];
      write(g, `${how}${why ? ' (' + why + ')' : ''}. ${board(g)} Punteggio: tu ${g.score.other}, io ${g.score.me}.`);
    }
  }
  function put(g, i, mark) {
    Vue.set(g.cells, i, mark);
    g.turn = mark !== g.me;
    limit(g);
    g.line = winner(g.cells);
    if (g.line) end(g, mark === g.me ? 'me' : 'other', '');
    else if (g.cells.every(Boolean)) end(g, 'even', '');
  }
  function move(g, i) {
    if (g.phase !== 'gioco' || !g.turn || g.cells[i]) return;
    if (!online(g)) { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    send(g, 'm', g.round, i);
    put(g, i, g.me);
    if (g.words && g.phase === 'gioco') write(g, `Ho scelto ${i + 1}. ${board(g)} Tocca a te.`);
  }
  function accept(g) {
    if (g.phase !== 'invito') return;
    if (!tags(g)) { BK.toast('Ora non si può giocare: riprova tra poco.'); return; }
    send(g, 'a');
    begin(g, 1);
  }
  function rematch(g) {
    if (g.phase !== 'fine') return;
    g.again = true;
    if (g.words) write(g, 'Rivincita? Rispondi SI.');
    else {
      send(g, 'r', g.round + 1);
      if (g.asked) begin(g, g.round + 1);
    }
  }
  function close(g) {
    if (g.phase !== 'chiusa') {
      if (g.words) { if (g.phase === 'gioco') write(g, 'Lascio la partita di tris.'); } else send(g, g.phase === 'invito' ? 'n' : 'q');
    }
    Vue.delete(games, low(g.nick));
  }
  function stop(g, why) { Object.assign(g, { phase: 'chiusa', why, turn: false }); }

  BK.tris = (n, nick) => {
    const g = games[low(nick)];
    if (g && g.net === n.id && g.phase !== 'chiusa') { g.small = false; return; }
    if (n.state !== 'connected') { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    if (BK.isBlocked(nick)) { BK.toast('Hai bloccato ' + nick + ': sblocca per giocare.'); return; }
    const id = Array.from(crypto.getRandomValues(new Uint8Array(4)), (x) => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
    write(make(n.id, nick, id, 'attesa'), `Ti sfido a tris! Rispondi SI per giocare. (partita ${id})`);
  };

  // ================================================================ messaggi in arrivo
  const YES = /^\s*(?:s[iìí]|ok|okay|va bene|certo|volentieri|yes)(?![\p{L}\d])/iu;
  kiwi.on('message.new', (ev) => {
    const m = ev && ev.message;
    const b = ev && ev.buffer;
    if (!m || !b || m.ignore || m.type !== 'privmsg' || !b.isQuery() || (m.tags && m.tags['bk/saved'])) return;
    const n = b.getNetwork();
    const own = low(m.nick) === low(n.nick);
    const text = String(m.message || '').trim();
    let g = games[low(b.name)];
    if (g && g.net !== n.id) g = null;
    if (own) {
      if (g && g.phase === 'invito' && !g.writing && YES.test(text) && text.length < 20) accept(g); // risponde scrivendo invece di toccare
      return;
    }
    if (low(m.nick) !== low(b.name) || BK.isBlocked(m.nick)) return;
    const inv = INVITE.exec(text);
    if (inv) {
      if (Date.now() - Number(m.time || Date.now()) > 120000) return; // sfida vecchia
      if (g && g.phase === 'gioco') { n.ircClient.network.cap.isEnabled('message-tags') && n.ircClient.tagmsg(b.name, { [TAG]: inv[1] + '.n' }); return; }
      const both = g && g.phase === 'attesa'; // sfide incrociate: vale quella col codice minore
      if (both && g.id < inv[1]) return;
      const x = make(n.id, b.name, inv[1], 'invito');
      if (both) accept(x);
      return;
    }
    if (!g) return;
    if (g.phase === 'attesa' && YES.test(text) && text.length < 20) {
      // se ha Better KiwiIrc arriva anche la risposta invisibile: aspetto un momento
      const id = g.id;
      setTimeout(() => {
        const now = games[low(b.name)];
        if (!now || now.id !== id || now.phase !== 'attesa') return;
        now.words = true;
        begin(now, 1);
      }, 1500);
    } else if (g.words && g.phase === 'gioco' && !g.turn && /^[1-9]$/.test(text)) {
      const i = Number(text) - 1;
      setTimeout(() => {
        if (g.phase !== 'gioco' || g.turn) return;
        if (g.cells[i]) write(g, `La casella ${text} è occupata. ${board(g)}`);
        else put(g, i, g.me === 'X' ? 'O' : 'X');
      }, 0);
    } else if (g.words && g.phase === 'fine' && g.again && YES.test(text) && text.length < 20) setTimeout(() => { if (g.phase === 'fine') begin(g, g.round + 1); }, 0);
  });

  kiwi.on('irc.tagmsg', (ev, n) => {
    const v = ev && ev.tags && ev.tags[TAG];
    if (!v || !ev.nick || low(ev.target) !== low(n.nick) || BK.isBlocked(ev.nick)) return;
    const [id, cmd, a, c] = String(v).split('.');
    const g = games[low(ev.nick)];
    if (!g || g.net !== n.id || g.id !== id || g.words) return;
    const round = Number(a);
    if (cmd === 'a' && g.phase === 'attesa') begin(g, 1);
    else if (cmd === 'n' && g.phase === 'attesa') stop(g, g.nick + ' ora non può giocare.');
    else if (cmd === 'q' && g.phase !== 'chiusa') stop(g, g.nick + ' ha chiuso la partita.');
    else if (cmd === 'r' && g.phase === 'fine' && round === g.round + 1) {
      g.asked = true;
      if (g.again) begin(g, round);
      else tell(g, g.nick + ' vuole la rivincita a tris.');
    } else if (g.phase === 'gioco' && round === g.round) {
      const i = Number(c);
      if (cmd === 'm' && !g.turn && /^[0-8]$/.test(c) && !g.cells[i]) {
        put(g, i, g.me === 'X' ? 'O' : 'X');
        tell(g, g.phase === 'gioco' ? 'Tris con ' + g.nick + ': tocca a te.' : 'Tris con ' + g.nick + ': partita finita.');
      } else if (cmd === 't' && !g.turn) end(g, 'me', 'tempo scaduto');
      else if (cmd === 'w' && g.turn) end(g, 'other', 'tempo scaduto');
    }
  });
  function tell(g, text) { if (state.getActiveBuffer() !== buffer(g)) BK.toast(text); }

  // chi e' di turno e fa scadere il tempo perde la partita
  setInterval(() => {
    const now = Date.now();
    let live = false;
    for (const g of Object.values(games)) {
      if (!['gioco', 'attesa', 'invito'].includes(g.phase)) continue;
      live = true;
      if (g.phase !== 'gioco') {
        if (now > g.until) stop(g, g.phase === 'attesa' ? g.nick + ' non ha risposto alla sfida.' : 'La sfida è scaduta.');
      } else if (g.turn && now > g.until) {
        send(g, 't', g.round);
        end(g, 'other', 'tempo scaduto');
      } else if (!g.turn && now > g.until + (g.words ? 0 : GRACE * 1000)) {
        send(g, 'w', g.round);
        end(g, 'me', 'tempo scaduto');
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
  kiwi.on('buffer.close', (ev) => { const g = ev && ev.buffer && games[low(ev.buffer.name)]; if (g && g.net === ev.buffer.networkid) close(g); });

  // ================================================================ tavola
  const Board = Vue.extend({
    data: () => ({ games, clock, right: 12 }),
    computed: {
      g() { const b = state.getActiveBuffer(); const x = b && b.isQuery() && this.games[low(b.name)]; return x && x.net === b.networkid ? x : null; },
      left() { return this.g ? Math.max(0, Math.min(this.g.secs, Math.ceil((this.g.until - this.clock.now) / 1000))) : 0; },
      wide() { return this.g ? Math.max(0, Math.min(100, (100 * (this.g.until - this.clock.now)) / (this.g.secs * 1000))) : 0; },
      say() {
        const g = this.g;
        if (g.phase === 'invito') return g.nick + ' ti sfida a tris.';
        if (g.phase === 'attesa') return 'Aspetto la risposta di ' + g.nick + '.';
        if (g.phase === 'chiusa') return g.why;
        if (g.phase === 'gioco') return g.turn ? 'Tocca a te: sei ' + g.me : 'Tocca a ' + g.nick;
        return { me: 'Hai vinto!', other: 'Ha vinto ' + g.nick + '.', even: 'Pareggio.' }[g.won] + (g.why ? ' (' + g.why + ')' : '');
      },
    },
    template: `<div v-if="g" id="bk-tris" :style="{ right: right + 'px' }" role="region" aria-label="Partita a tris">
      <header><b>{{ g.small ? say : 'Tris con ' + g.nick }}</b>
        <button type="button" :aria-label="g.small ? 'Apri la partita' : 'Riduci'" @click="g.small = !g.small"><i class="fa" :class="g.small ? 'fa-chevron-up' : 'fa-chevron-down'" aria-hidden="true"></i></button>
        <button type="button" aria-label="Chiudi la partita" @click="close(g)">×</button></header>
      <template v-if="!g.small">
        <p role="status"><b>{{ say }}</b><template v-if="g.phase === 'gioco'"> · {{ left }} s</template></p>
        <template v-if="g.phase === 'gioco' || g.phase === 'fine'">
          <div class="bk-clock"><i :style="{ width: (g.phase === 'gioco' ? wide : 0) + '%' }"></i></div>
          <div class="bk-cells"><button v-for="(c, i) in g.cells" :key="i" type="button" :class="{ o: c === 'O', won: g.line && g.line.includes(i) }" :disabled="!g.turn || !!c" :aria-label="'Casella ' + (i + 1) + (c ? ': ' + c : ', libera')" @click="move(g, i)">{{ c }}</button></div>
          <div class="bk-score"><span>Tu <b>{{ g.score.me }}</b></span><span>Pari <b>{{ g.score.even }}</b></span><span>{{ g.nick }} <b>{{ g.score.other }}</b></span></div>
        </template>
        <template v-if="g.phase === 'invito'"><p>{{ secs }} secondi per mossa.</p><button type="button" class="bk-enter" @click="accept(g)">Gioca</button><button type="button" class="bk-plain" @click="close(g)">Non ora</button></template>
        <p v-if="g.phase === 'attesa'">Se usa un altro programma può rispondere SI e giocare scrivendo il numero della casella.</p>
        <template v-if="g.phase === 'fine'"><button type="button" class="bk-enter" :disabled="g.again" @click="rematch(g)">{{ g.again ? 'Aspetto ' + g.nick + '…' : g.asked ? 'Accetta la rivincita' : 'Rivincita' }}</button></template>
      </template></div>`,
    created() { this.secs = SECS; },
    methods: { move, accept, rematch, close },
  });
  const view = new Board().$mount(document.body.appendChild(document.createElement('div')));
  BK.trisView = view;
  // sopra i messaggi, senza coprire la scheda utente
  setInterval(() => {
    const list = view.g && document.querySelector('.kiwi-messagelist');
    if (list) view.right = Math.max(12, Math.round(window.innerWidth - list.getBoundingClientRect().right) + (window.innerWidth > 769 ? 20 : 12));
  }, 300);

  kiwi.addUi('header_query', {
    template: '<div v-if="on" class="bk-head"><a class="bk-tris-go" title="Sfida a tris" aria-label="Sfida a tris" @click="go"><i class="fa fa-gamepad" aria-hidden="true"></i></a></div>',
    computed: { on() { const b = state.getActiveBuffer(); return !!b && b.isQuery() && !BK.isService(b.name); } },
    methods: { go() { const b = state.getActiveBuffer(); BK.tris(b.getNetwork(), b.name); } },
  });
});
