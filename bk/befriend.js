// Better Kiwi web - avviso di amicizia: chi viene aggiunto agli amici lo sa, e puo' ricambiare con un tocco.
// Chiesto da Zafirho (30/12/2026): a chi non usa Better Kiwi arriva anche l'invito a provarlo; si spegne nelle impostazioni.
// E' un NOTICE con una frase leggibile: passa su ogni server, non apre chat e si capisce anche con altri programmi.
// Una volta sola per persona, con parole diverse e a distanza: tanti messaggi uguali per il server sono spam.
/* global kiwi, BK, KBLC */
kiwi.plugin('better-kiwi-amicizia', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const low = (s) => String(s || '').toLowerCase();
  const DAY = 86400000;
  const KEY = 'amicizia_v1'; // separato per server (shim.js): { on, told: { nick: ora }, heard: { nick: ora }, wait: [{ nick, at }], asks: [{ nick, at }] }
  const RE = /ti ho aggiunto agli amici\b.*\bBetter Kiwi\b/i;
  const recent = (map, days) => Object.fromEntries(Object.entries(map || {}).filter(([, at]) => Date.now() - at < days * DAY).slice(-500));
  const fresh = (list) => (list || []).filter((x) => Date.now() - x.at < 7 * DAY).slice(-30);
  const saved = Object.assign({ on: true }, BK.read(KEY));
  const box = Vue.observable({ on: saved.on, asks: fresh(saved.asks) });
  const told = recent(saved.told, 30);
  const heard = recent(saved.heard, 1);
  let wait = fresh(saved.wait); // non erano in linea: l'avviso parte quando tornano
  const keep = () => BK.write(KEY, { on: box.on, told: recent(told, 30), heard: recent(heard, 1), wait, asks: box.asks });
  const isFriend = (nick) => KBLC.sanitizeState(BK.read(KBLC.KEYS.STATE)).friends.some((f) => low(f.nick) === low(nick));
  const net = () => state.getActiveNetwork() || state.networks[0];
  const linked = (n) => !!n && n.state === 'connected';

  function set(on) {
    box.on = !!on;
    if (!on) { line.length = 0; wait = []; box.asks = []; }
    keep();
  }
  BK.befriend = { box, set };

  // ================================================================ chi aggiunge
  const address = () => (BK.isKnown() ? 'https://betterkiwi.it/' : 'betterkiwi.it/');
  const INVITES = [
    ['Ti ho aggiunto agli amici su Better Kiwi, la versione della chat che uso io. Se la provi puoi ricambiare', ': '],
    ['Ehi, ti ho aggiunto agli amici :) Uso Better Kiwi, una versione migliore di questa chat, prova anche tu', ': '],
    ['Ti ho aggiunto agli amici :D Con Better Kiwi possiamo anche giocare insieme, ti va di provarlo?', ' '],
  ];
  let turn = Math.floor(Math.random() * INVITES.length);
  function words(uses, link) {
    if (uses === 'si') return 'Ti ho aggiunto agli amici su Better Kiwi: se ti va, ricambia dalla mia scheda.';
    if (uses === 'no') { const [text, join] = INVITES[turn++ % INVITES.length]; return text + (link ? join + address() : ''); }
    return 'Ti ho aggiunto agli amici su Better Kiwi: se lo usi puoi ricambiare dalla mia scheda, altrimenti provalo' + (link ? ': ' + address() : '.');
  }
  const hush = new Map(); // risposte di errore del server a questi avvisi: le dice l'avviso in basso, non una riga rossa
  for (const code of ['401', '477', '531', '716', '717', '936', '937']) {
    kiwi.on('irc.raw.' + code, (cmd, ev) => { if (Date.now() - hush.get(low((ev.params || [])[1])) < 6000) ev.handled = true; });
  }
  async function tell({ nick, back, late }) {
    const n = net();
    if (!box.on || !isFriend(nick) || BK.isBlocked(nick) || told[low(nick)]) return;
    const later = () => { if (!wait.some((x) => low(x.nick) === low(nick))) wait.push({ nick, at: Date.now() }); keep(); };
    if (!linked(n)) { later(); return; }
    const who = await BK.askWho(n, nick);
    if (!linked(n) || who.error) {
      later();
      if (!late) BK.toast(nick + ' non è in linea: l\'avviso parte quando torna.');
      return;
    }
    if (!box.on || !isFriend(nick)) return;
    const uses = back ? 'si' : BK.ours(n, nick);
    told[low(nick)] = Date.now();
    wait = wait.filter((x) => low(x.nick) !== low(nick));
    keep();
    const send = (link) => { hush.set(low(nick), Date.now()); n.ircClient.notice(nick, words(uses, link)); return BK.outcome(n, nick); };
    let why = await send(true);
    if (why && uses !== 'si' && /filtro/.test(why)) why = await send(false); // il server non vuole l'indirizzo: si manda senza
    if (why) BK.toast(`L'avviso a ${nick} non è arrivato: ${why}.`);
    else if (back) BK.toast(nick + ' ora è tra i tuoi amici, e lo sa.');
    else if (late) BK.toast(`${nick} è in linea: ora sa che è tra i tuoi amici.`);
    else if (uses === 'no') BK.toast(nick + ' non usa Better Kiwi: con l\'avviso è partito anche l\'invito a provarlo.');
    else BK.toast(uses === 'si' ? `Avviso mandato a ${nick}: può ricambiare con un tocco.` : `Avviso mandato a ${nick}.`);
  }
  const line = [];
  let busy = false;
  async function work() {
    if (busy) return;
    busy = true;
    while (line.length) {
      await tell(line.shift());
      if (line.length) await new Promise((r) => setTimeout(r, 4000));
    }
    busy = false;
  }
  const push = (x) => { if (!line.some((y) => low(y.nick) === low(x.nick))) { line.push(x); work(); } };
  let returned = ''; // si sta ricambiando: niente attesa
  // chiamata quando una persona entra nella lista: dal cuore, da /amico, dalla scheda utente e dal pannello
  BK.befriended = (nick) => {
    const n = net();
    const back = low(returned) === low(nick) || box.asks.some((x) => low(x.nick) === low(nick));
    returned = '';
    box.asks = box.asks.filter((x) => low(x.nick) !== low(nick));
    keep();
    if (!box.on || !nick || told[low(nick)] || BK.isService(nick) || BK.isBlocked(nick) || (n && low(n.nick) === low(nick))) return;
    if (back) { setTimeout(() => push({ nick, back }), 600); return; } // prima la lista va salvata
    let off = false;
    setTimeout(() => BK.toast(nick + ' sta per sapere che è tra i tuoi amici.', false, { label: 'Non avvisare', run: () => { off = true; } }), 50);
    setTimeout(() => { if (!off && isFriend(nick)) push({ nick }); }, 4000);
  };
  setInterval(() => {
    if (!box.on || !wait.length || !linked(net()) || !BK.friends.ready) return;
    const kept = fresh(wait).filter((x) => isFriend(x.nick));
    if (kept.length !== wait.length) { wait = kept; keep(); }
    wait.filter((x) => BK.friends.online.has(low(x.nick))).forEach((x) => push({ nick: x.nick, late: true }));
  }, 10000);

  // ================================================================ chi viene aggiunto
  kiwi.on('irc.raw.NOTICE', (cmd, ev, n) => {
    const [to, text] = ev.params || [];
    if (ev.handled || !n || !ev.nick || low(to) !== low(n.nick) || !RE.test(text) || BK.isService(ev.nick) || low(ev.nick) === low(n.nick)) return;
    ev.handled = true;
    const { nick } = ev;
    if (!box.on || BK.isBlocked(nick) || Date.now() - heard[low(nick)] < DAY || box.asks.length >= 20) return;
    heard[low(nick)] = Date.now();
    if (isFriend(nick)) BK.toast(`${nick} ti ha aggiunto agli amici: ora vi avete in lista a vicenda.`);
    else box.asks.push({ nick, at: Date.now() });
    keep();
  });
  kiwi.on('irc.nick', (ev) => {
    const a = box.asks.find((x) => low(x.nick) === low(ev.nick));
    if (a) { a.nick = ev.new_nick; keep(); }
  });
  const Card = Vue.extend({
    data: () => ({ box, gate: BK.gate, n: 0 }),
    template: `<div v-if="a" id="bk-ask" class="bk-friend-ask" role="dialog" :aria-label="a.nick + ' ti ha aggiunto agli amici'">
      <p><i class="fa fa-heart" aria-hidden="true"></i> <b>{{ a.nick }}</b> ti ha aggiunto agli amici. Vuoi ricambiare?</p>
      <div><button type="button" class="yes" @click="yes">Ricambia</button><button type="button" @click="drop">Non ora</button><button type="button" @click="block">Blocca</button></div></div>`,
    computed: { a() { return this.gate.asks.some((x) => !x.later) ? null : this.box.asks[0]; } }, // prima chi vuole scrivere (privacy.js)
    methods: {
      drop() { box.asks = box.asks.slice(1); keep(); },
      yes() {
        const { nick } = this.a;
        this.drop();
        if (isFriend(nick)) return;
        returned = nick;
        state.$emit('input.raw', '/amico ' + nick);
      },
      block() { const { nick } = this.a; this.drop(); state.$emit('input.raw', '/blocca ' + nick); },
    },
  });
  const spot = document.createElement('div');
  document.body.append(spot);
  new Card().$mount(spot);
});
