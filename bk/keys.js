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
