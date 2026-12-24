// Better Kiwi web - il pallino sull'avatar dice sempre com'e' adesso la persona, anche accanto ai messaggi vecchi.
// Kiwi lega ogni messaggio alla scheda che la persona aveva in quel momento: chi esce e rientra ne riceve una nuova,
// e i messaggi di prima restavano "non in linea". Qui si ricollegano alla scheda di adesso.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-presenza', (kiwi) => {
  'use strict';
  const { state } = kiwi;
  const low = (s) => String(s || '').toLowerCase();
  function relink() {
    const b = state.getActiveBuffer();
    const n = b && b.getNetwork();
    if (!n || document.hidden || !(b.isQuery() || b.isChannel())) return;
    const now = new Map();
    let changed = false;
    for (const m of b.getMessages()) {
      if (!m.nick || m.nick === '*') continue;
      if (!now.has(m.nick)) now.set(m.nick, state.getUser(n.id, m.nick));
      const u = now.get(m.nick);
      if (u && m.user !== u) { m.user = u; changed = true; }
    }
    if (changed) BK.redraw();
  }
  let timer = null;
  const soon = () => { clearTimeout(timer); timer = setTimeout(relink, 300); };
  ['irc.join', 'irc.nick', 'irc.userlist', 'irc.message', 'buffer.new'].forEach((e) => kiwi.on(e, soon));
  state.$watch(() => state.ui && state.getActiveBuffer(), soon);
  document.addEventListener('visibilitychange', soon);
  setInterval(relink, 5000);

  // Risposta di ISON (chats.js) su chi ha una chat privata aperta. Se si e' insieme in un canale lo dicono gia'
  // entrate e uscite; altrimenti Kiwi non saprebbe che la persona e' uscita o tornata.
  BK.present = (n, nick, here) => {
    if (n.buffers.some((b) => b.isChannel() && b.joined && b.hasNick(nick))) return;
    const u = state.getUser(n.id, nick);
    if (here && !u) state.addUser(n.id, { nick });
    else if (here && u.isOffline()) u.away = '';
    else if (!here && u && !u.isOffline()) u.away = 'offline';
    else return;
    BK.redraw();
    relink();
  };
  // con chi si sta parlando in privato: nella chat aperta, o in tutte
  BK.peers = (n, all) => (all ? n.buffers : [state.getActiveBuffer()])
    .filter((b) => b && b.isQuery() && b.getNetwork() === n && !BK.isService(b.name) && low(b.name) !== low(n.nick)).map((b) => b.name);
});
