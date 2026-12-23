// Better KiwiIrc web - tutela dei minori: chi indica meno di 18 anni chatta, ma non manda e non apre
// foto, audio, video, file, videochiamate e inviti su altre app. Vale nei due sensi: nemmeno chi e' maggiorenne
// puo' mandargliene, e quelli che arrivano da chi ha indicato meno di 18 anni restano chiusi.
// Limite: conta l'eta' dichiarata, e solo dentro Better KiwiIrc. Gli altri client e i siti esterni non dipendono da noi.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-minori', (kiwi) => {
  'use strict';
  const { state } = kiwi;
  const ADULT = 18;
  const WHAT = 'foto, audio, video, file e videochiamate';
  const under = (age) => Number(age) > 0 && Number(age) < ADULT;
  const mine = () => under(BK.age());
  const theirs = (n, nick) => !!n && !!nick && String(nick).toLowerCase() !== String(n.nick).toLowerCase() && under(BK.ageOf(n, nick));
  // perche' qui non si condivide: 'io', 'altro' oppure ''
  const stopped = (n, nick) => (mine() ? 'io' : theirs(n, nick) ? 'altro' : '');
  const inChat = (b) => (b ? stopped(b.getNetwork(), b.isQuery() ? b.name : '') : mine() ? 'io' : '');
  // true, con un avviso, se in questa chat non si puo' mandare niente
  function refuse(b) {
    const why = inChat(b);
    if (why) BK.toast(why === 'io' ? `Hai indicato meno di 18 anni: puoi chattare, ma ${WHAT} non sono disponibili.` : `${b.name} ha indicato meno di 18 anni: ${WHAT} non si possono mandare.`);
    return !!why;
  }
  BK.minors = { mine, stopped, refuse };

  // link scritti o incollati a mano
  const FILE = /\.(?:jpe?g|png|gifv?|webp|avif|heic|bmp|mp4|m4v|mov|webm|mkv|avi|mp3|m4a|ogg|opus|wav|pdf|txt|docx?|zip|rar|7z)(?:[?#]|$)/i;
  BK.minors.link = (url) => FILE.test(url) || !!BK.linkKind(url);
  const carries = (text) => (String(text).match(/https?:\/\/[^\s<>"']+/gi) || []).some(BK.minors.link) || !!BK.linkIn(text);
  BK.minors.carries = carries;
  for (const cmd of ['msg', 'query', 'action', 'me', 'notice']) {
    kiwi.on('input.command.' + cmd, (ev) => {
      if (ev.handled || !carries(ev.raw || ev.params || '')) return;
      const n = state.getActiveNetwork();
      const to = cmd === 'me' || cmd === 'action' ? null : String(ev.params || '').split(' ')[0];
      const b = (to && n && state.getBufferByName(n.id, to)) || state.getActiveBuffer();
      if (refuse(b)) ev.handled = true;
    });
  }
});
