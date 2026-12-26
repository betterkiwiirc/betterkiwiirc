// Better Kiwi web - che fine fanno le foto, gli audio e i file mandati in privato: arrivati, visti, scartati, scaduti.
// Tra due Better Kiwi lo dice chi riceve, con un TAGMSG invisibile: codice del messaggio e stato.
// Con gli altri programmi si puo' capire solo per i file a tempo breve: chi li apre li cancella dal sito.
// Vale da tutte e due le parti, come "sta scrivendo": chi lo spegne non manda conferme e non le vede.
// Una segnalazione non si dice MAI a chi ha mandato il file: vede quello che vedeva prima.
/* global kiwi, BK, BKOnce, KBLC */
kiwi.plugin('better-kiwi-conferme', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const { idOf, find, tagsOn } = BK.msg;
  const TAG = '+betterkiwiirc.github.io/foto';
  const KEY = 'conferme_v1'; // { on, told }
  const NOTE = 'bk/foto'; // sul messaggio: { a: arrivato, v: visto, d: scartato, g: sparito dal sito, c: ultimo controllo, n: respinto dal server } (orari)
  const HOUR = 3600000;
  const MIN = 60000;
  const low = (s) => String(s || '').toLowerCase();
  const saved = Object.assign({ on: true, told: 0 }, BK.read(KEY));
  const box = Vue.observable({ on: saved.on, n: 0, now: Date.now() });
  setInterval(() => { box.now = Date.now(); }, 30000);
  const keep = () => BK.write(KEY, { on: box.on, told: saved.told });
  const mine = (b, m) => low(m.nick) === low(b.getNetwork().nick);
  const noteOf = (m) => (m.tags && m.tags[NOTE]) || {};
  function note(b, m, change) {
    const next = Object.assign({}, noteOf(m), change);
    Object.keys(next).forEach((k) => { if (!next[k]) delete next[k]; });
    m.tags = Object.assign({}, m.tags, { [NOTE]: next });
    box.n += 1;
    state.$emit('bk.extra', b, m); // client.js lo conserva con la chat
  }

  // ================================================================ chi riceve
  const hush = new Map();
  kiwi.on('irc.raw.401', (cmd, ev) => { // chi ha mandato la foto e' uscito: niente riga rossa in chat
    const nick = low((ev.params || [])[1]);
    if (Date.now() - hush.get(nick) < 3000) ev.handled = true;
    hush.delete(nick);
  });
  const line = []; // un comando ogni tanto: il server espelle chi ne manda troppi insieme
  let timer = null;
  function next() {
    const f = line.shift();
    if (f) f();
    timer = line.length ? setTimeout(next, 700) : null;
  }
  const may = (b, m) => box.on && b.isQuery() && !mine(b, m) && !!idOf(m) && b.getNetwork().state === 'connected' && tagsOn(b.getNetwork())
    && Date.now() - m.time < 24 * HOUR && !BK.isBlocked(m.nick) && !BK.passed(b) && !BK.minors.stopped(b.getNetwork(), m.nick);
  function tell(b, m, word) {
    line.push(() => {
      if (!may(b, m)) return;
      hush.set(low(b.name), Date.now());
      b.getNetwork().ircClient.tagmsg(b.name, { '+reply': idOf(m), [TAG]: word });
    });
    if (!timer) next();
  }
  function arrived(b, m) {
    if (!may(b, m) || line.length > 4) return; // una raffica: bastano le prime
    tell(b, m, 'arrivata');
  }
  function seen(b, m) {
    if (!may(b, m) || noteOf(m).v) return;
    note(b, m, { v: Date.now() });
    tell(b, m, 'vista');
    if (saved.told) return;
    saved.told = 1;
    keep();
    BK.toast('Chi te l\'ha mandata sa che l\'hai aperta. Vale anche per le tue: vedi se le aprono.', false, { label: 'Spegni', run: () => set(false) });
  }
  const dropped = (b, m) => { if (may(b, m)) tell(b, m, 'scartata'); };
  const back = (b, m) => { if (may(b, m)) tell(b, m, 'ripresa'); };

  // ================================================================ chi ha mandato
  kiwi.on('irc.tagmsg', (ev, n) => {
    const word = (ev.tags || {})[TAG];
    if (!word || !box.on || !ev.nick || low(ev.target) !== low(n.nick) || low(ev.nick) === low(n.nick) || BK.isBlocked(ev.nick)) return;
    const b = state.getBufferByName(n.id, ev.nick);
    const m = b && b.isQuery() && find(b, ev.tags['+reply']);
    if (!m || !mine(b, m) || !m.bodyTemplateProps || !m.bodyTemplateProps.item) return;
    const was = noteOf(m);
    const now = Date.now();
    if (word === 'arrivata') note(b, m, { a: was.a || now });
    else if (word === 'vista') note(b, m, { v: was.v || now });
    else if (word === 'scartata') {
      if (!was.d) note(b, m, { d: now });
      // "cancellata dal sito" lo si scrive solo dopo averlo controllato da qui
      const { item } = m.bodyTemplateProps;
      if (brief(item)) check({ b, m, item });
    }
    else if (word === 'ripresa') note(b, m, { d: 0 });
  });

  // Chi usa un altro programma non manda conferme: per i file a tempo breve si guarda sul sito se la pagina v/ ha lasciato
  // il segno di apertura e se il file c'e' ancora (si cancella alla chiusura, anche minuti dopo).
  const brief = (item) => item.kind === 'once' && item.once.life !== 'h';
  const watched = new Set(); // { b, m, item } dei propri messaggi sullo schermo
  const waits = (x) => {
    const s = noteOf(x.m);
    return box.on && !s.g && !s.n && BKOnce.stateOf(x.item.once) !== 'ritirata' && Date.now() - x.m.time < 24 * HOUR;
  };
  async function check(x) {
    if (!waits(x)) return;
    x.at = Date.now();
    try {
      if (!noteOf(x.m).v) {
        const v = await BKOnce.signed(x.item.once).catch(() => 0);
        if (v && waits(x) && !noteOf(x.m).v) note(x.b, x.m, { v: Math.max(v, x.m.time) });
      }
      const there = await BKOnce.there(x.item.once);
      if (waits(x)) note(x.b, x.m, there ? { c: Date.now() } : { g: Date.now() });
    } catch (e) { /* sito fermo: non si sa niente, si riprova */ }
  }
  setInterval(() => { // al massimo una domanda al sito ogni 15 secondi
    if (document.hidden) return;
    const now = Date.now();
    const due = [...watched].filter((x) => {
      const age = now - x.m.time;
      return waits(x) && age > 30000 && now - Math.max(x.at || 0, noteOf(x.m).c || 0) > (noteOf(x.m).a || age > 10 * MIN ? 5 * MIN : MIN);
    }).sort((x, y) => (x.at || 0) - (y.at || 0))[0];
    if (due) check(due);
  }, 15000);
  // l'altra persona scrive: forse sta commentando la foto. Si guarda subito, non al prossimo giro
  kiwi.on('message.new', ({ buffer: b, message: m }) => {
    if (!b || !b.isQuery() || mine(b, m) || !['privmsg', 'action'].includes(m.type)) return;
    const x = [...watched].filter((w) => w.b === b && waits(w) && !noteOf(w.m).v && Date.now() - (w.at || 0) > 20000).pop();
    if (x) { x.at = Date.now(); setTimeout(() => check(x), 1500); }
  });
  function follow(b, m, item) {
    if (!b.isQuery() || !brief(item)) return () => {};
    const x = { b, m, item };
    watched.add(x);
    return () => watched.delete(x);
  }

  const clock = (t) => {
    const d = new Date(t);
    const day = d.toDateString() === new Date().toDateString() ? '' : ' del ' + d.toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' });
    return 'alle ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) + day;
  };
  const WORDS = { // visto, scartato, senza aprirlo, non ancora
    image: ['Visualizzata', 'scartata', 'aprirla', 'aperta', 'Scaduta'],
    audio: ['Ascoltata', 'scartata', 'ascoltarla', 'ascoltata', 'Scaduta'],
    video: ['Visualizzato', 'scartato', 'aprirlo', 'aperto', 'Scaduto'],
    file: ['Scaricato', 'scartato', 'aprirlo', 'scaricato', 'Scaduto'],
  };
  // null se non si sa niente
  function fate(b, m, item) {
    if (!b.isQuery() || box.n < 0) return null;
    const s = noteOf(m);
    if (s.n) return { icon: 'fa-exclamation-circle', done: true, text: 'Non è arrivat' + ((item.kind === 'once' ? item.once.kind : item.kind) in { image: 1, page: 1 } ? 'a' : 'o') };
    if (!box.on) return null;
    const kind = item.kind === 'once' ? item.once.kind : item.kind === 'page' ? 'image' : item.kind;
    const w = WORDS[kind];
    if (!w) return null;
    const off = s.g ? 'cancellata dal sito' : ''; // solo foto e audio a tempo breve
    if (s.d) return { icon: 'fa-trash-o', done: true, text: (s.v ? `${w[0]} ${clock(s.v)}, poi ${w[1]}` : `${w[1][0].toUpperCase() + w[1].slice(1)} senza ${w[2]}`) + (off && ' e ' + off) };
    if (s.v) return { icon: 'fa-eye', done: true, text: `${w[0]} ${clock(s.v)}` + (off && ', poi ' + off) };
    if (s.g) return { icon: 'fa-eye', done: true, text: `Già ${w[3]} e ${off}` };
    if (!s.a && !s.c) return null;
    const hours = brief(item) ? 24 : KBLC.sanitizeSettings(BK.read(KBLC.KEYS.SETTINGS)).uploadHours;
    if (hours && box.now - m.time > hours * HOUR) return { icon: 'fa-clock-o', done: true, text: `${w[4]}: non risulta ${w[3]}` };
    // ha gia' risposto ma dal suo programma non si sa niente: dire "non aperta" sarebbe falso
    if (!s.a && b.getMessages().some((x) => x.time > m.time && x.type === 'privmsg' && !mine(b, x))) return { icon: 'fa-check', done: false, text: 'Apertura non confermata' };
    return { icon: 'fa-check', done: false, text: (s.a ? 'Non ancora ' : 'Non risulta ancora ') + w[3] }; // senza conferme dell'altro programma non e' una certezza
  }
  function set(on) { box.on = !!on; keep(); }
  const failed = (b, m) => note(b, m, { n: Date.now() });
  BK.receipts = { box, failed, set, arrived, seen, dropped, back, follow, check, fate, gone: (b, m) => { if (!noteOf(m).g) note(b, m, { g: Date.now() }); } };
});
