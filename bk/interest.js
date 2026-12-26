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
