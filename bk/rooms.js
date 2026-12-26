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
