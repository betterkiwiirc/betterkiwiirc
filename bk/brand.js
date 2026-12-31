// Better Kiwi web - "cercala su Google": dentro i messaggi che il client prepara per chi non usa Better Kiwi c'e' una frase che lo fa conoscere.
// Chiesto da Zafirho (31/12/2026). Regole decise insieme: solo in privato, mai nei canali; mai a chi lo usa gia' (o se non si sa);
// una volta ogni 4 giorni per persona, contando anche l'avviso di amicizia; frasi diverse, cosi' il server non le prende per spam;
// nelle segnalazioni solo il nome, senza invito. Acceso di partenza, si spegne nelle impostazioni.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-passaparola', (kiwi) => {
  'use strict';
  const { Vue } = kiwi;
  const low = (s) => String(s || '').toLowerCase();
  const KEY = 'passaparola_v1'; // separato per server (shim.js): { on, told: { nick: ora }, said, barred }
  const EVERY = 4 * 86400000;
  const MAX = 400; // byte: oltre, il server taglia la riga
  const saved = Object.assign({ on: true, told: {}, said: 0 }, BK.read(KEY));
  const box = Vue.observable({ on: saved.on });
  const live = () => Object.fromEntries(Object.entries(saved.told).filter(([, at]) => Date.now() - at < EVERY).slice(-1000));
  const keep = () => { saved.told = live(); BK.write(KEY, { on: box.on, told: saved.told, said: saved.said, barred: saved.barred }); };
  const set = (on) => { box.on = !!on; keep(); };

  // @ = come trovarla, a turno "su Google" o l'indirizzo (chi usa una VPN dall'estero su Google non la trova)
  const LINES = {
    once: ['Foto istantanea, possibile con Better Kiwi Chat: @', 'Vuoi mandare anche tu foto che si aprono una volta sola? Prova Better Kiwi Chat, @', 'Questa foto si apre una volta sola grazie a Better Kiwi Chat, @'],
    photo: ['Foto inviata con Better Kiwi Chat: @', 'Vuoi mandare foto in chat anche tu? Prova Better Kiwi Chat, @', 'Questa foto si cancella da sola grazie a Better Kiwi Chat, @'],
    audio: ['Nota audio registrata con Better Kiwi Chat: @', 'Vuoi rispondermi a voce? Prova Better Kiwi Chat, @', 'Gli audio in chat ci sono grazie a Better Kiwi Chat, @'],
    video: ['Video inviato con Better Kiwi Chat: @', 'Vuoi mandare video in chat anche tu? Prova Better Kiwi Chat, @', 'I video in chat ci sono grazie a Better Kiwi Chat, @'],
    file: ['File inviato con Better Kiwi Chat: @', 'Vuoi mandare file in chat anche tu? Prova Better Kiwi Chat, @', 'I file in chat ci sono grazie a Better Kiwi Chat, @'],
    call: ['Videochiamata avviata da Better Kiwi Chat: @', 'Vuoi videochiamare dalla chat anche tu? Prova Better Kiwi Chat, @', 'Le videochiamate in chat ci sono grazie a Better Kiwi Chat, @'],
    block: ['Funzione di blocco efficace disponibile grazie a Better Kiwi Chat: @', 'Vuoi scegliere anche tu chi può scriverti? Prova Better Kiwi Chat, @', 'Questo blocco funziona grazie a Better Kiwi Chat, @'],
    gate: ['Il filtro sui privati c\'è grazie a Better Kiwi Chat: @', 'Vuoi scegliere anche tu chi può scriverti? Prova Better Kiwi Chat, @', 'Questo filtro è di Better Kiwi Chat, @'],
    friend: ['Se la provi puoi ricambiare! Better Kiwi Chat: @', 'È una versione migliore di questa chat. Prova Better Kiwi Chat, @', 'Possiamo anche giocare insieme :D Prova Better Kiwi Chat, @'],
    maybe: ['Altrimenti prova Better Kiwi Chat, @'], // amicizia, quando non si sa che programma usa
  };
  const WHERE = [['cercala su Google!', 'la trovi su Google!'], ['provala su betterkiwi.it', 'la trovi su betterkiwi.it']];
  let site = Math.random() < 0.5 ? 1 : 0;
  // il server respinge l'indirizzo: stessa frase, con Google
  const plain = (t) => t.replace(/provala su betterkiwi\.it$/, WHERE[0][0]).replace(/la trovi su betterkiwi\.it$/, WHERE[0][1]);
  const barred = () => { if (!saved.barred) { saved.barred = 1; keep(); } }; // da qui in poi solo Google, su questo server
  const turn = {};
  const size = (s) => new TextEncoder().encode(s).length;
  const due = (nick) => box.on && !(Date.now() - saved.told[low(nick)] < EVERY);
  // la frase da mettere in coda a "text", oppure ''. Da chiamare quando il messaggio parte davvero: conta come mandata
  function line(n, nick, kind, text = '', unsure) {
    const list = LINES[kind];
    if (!list || !n || n.isChannelName(nick) || BK.isService(nick) || !due(nick) || !(BK.ours(n, nick) === 'no' || unsure)) return '';
    if (turn[kind] === undefined) turn[kind] = Math.floor(Math.random() * list.length);
    const words = list[turn[kind]++ % list.length];
    site = saved.barred ? 0 : 1 - site;
    const say = words.replace('@', WHERE[site][words.includes(': @') ? 0 : 1]);
    if (size(text + say) + 3 > MAX) return '';
    saved.told[low(nick)] = Date.now();
    if (!saved.said) { // la prima volta lo si dice a chi manda
      saved.said = 1;
      setTimeout(() => BK.toast('Chi non usa Better Kiwi trova nei tuoi messaggi anche un invito a provarlo.', false, { label: 'Spegni', run: () => set(false) }), 5500);
    }
    keep();
    return say;
  }
  const know = async (n, nick) => { if (box.on && n && n.state === 'connected' && !BK.ours(n, nick)) await BK.askWho(n, nick); };
  // avvisi di blocco e del filtro: se non si sa che programma usa, prima lo si chiede al server
  async function add(n, nick, text, kind) {
    if (due(nick)) await know(n, nick);
    const say = line(n, nick, kind, text);
    return say ? text + ' ' + say : text;
  }
  // manda con "send" e, se il server respinge l'indirizzo, rimanda con Google. Risponde { text, why }: il testo partito e l'eventuale rifiuto
  async function post(n, nick, text, send) {
    await send(text);
    const why = await BK.outcome(n, nick);
    const other = plain(text);
    if (!why || other === text || /in linea|autorizzato|caduta/.test(why)) return { text, why };
    barred();
    await send(other);
    return { text: other, why: await BK.outcome(n, nick) };
  }
  async function sign(n, nick, text, words) { // segnalazioni: solo il nome
    if (!box.on) return text;
    await know(n, nick);
    const all = `${text} ${words} Better Kiwi Chat.`;
    return BK.ours(n, nick) === 'no' && size(all) <= MAX ? all : text;
  }
  // di che cosa si tratta, dalle parole che precedono il link (photos.js, extra.js)
  function kindOf(before) {
    const t = String(before || '');
    if (/^(?:Foto: ?)?$/.test(t)) return 'photo';
    if (/^Foto /.test(t)) return 'once';
    if (/^Nota audio/.test(t)) return 'audio';
    if (/^File /.test(t)) return /\.(?:mp4|webm|mov|m4v)\b/i.test(t) ? 'video' : 'file';
    return /videochiamata/.test(t) ? 'call' : '';
  }
  const TAIL = / - [^-]*\bBetter Kiwi Chat\b[^-]*$/;
  kiwi.on('irc.nick', (ev) => {
    const at = saved.told[low(ev.nick)];
    if (at) { saved.told[low(ev.new_nick)] = at; keep(); }
  });
  BK.brand = { box, set, line, add, post, plain, barred, sign, kindOf, strip: (t) => String(t || '').replace(TAIL, '') };
});
