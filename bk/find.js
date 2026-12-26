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
