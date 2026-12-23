// Better KiwiIrc web - "Sta scrivendo..." reciproco e filtro sui messaggi privati. Tutto nel client: vale su ogni server.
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
    n.ircClient.notice(nick, `${n.nick} riceve messaggi privati solo da chi approva. La tua richiesta è in attesa.`);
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
      no() { denied.add(low(this.a.nick)); drop(this.a); },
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
    data: () => ({ typing, gate }),
    template: `<div class="bk-lists bk-quicks">
      <button type="button" role="switch" class="bk-type" :aria-checked="String(typing.on)" title="Se è spento non lo mandi e non lo vedi" @click="flip"><i class="fa" :class="typing.on ? 'fa-commenting' : 'fa-commenting-o'" aria-hidden="true"></i> Sta scrivendo… <b>{{ typing.on ? 'acceso' : 'spento' }}</b></button>
      <button v-if="gate.asks.length" type="button" class="bk-asks" @click="again"><i class="fa fa-user-plus" aria-hidden="true"></i> Richieste <b>{{ gate.asks.length }}</b></button></div>`,
    methods: {
      flip() {
        BK.setTyping(!typing.on);
        BK.toast(typing.on ? 'Acceso: vedi chi sta scrivendo, e chi lo tiene acceso vede quando scrivi tu.' : 'Spento: nessuno vede quando scrivi, e tu non vedi gli altri.');
      },
      again() { gate.asks.forEach((a) => { a.later = false; }); if (state.ui.is_narrow) state.$emit('statebrowser.hide'); },
    },
  });
});
