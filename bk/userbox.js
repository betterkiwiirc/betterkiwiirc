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
