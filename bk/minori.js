// Better KiwiIrc web - tutela dei minori: chi indica meno di 18 anni chatta, ma non manda e non apre
// foto, audio, video, file, videochiamate e inviti su altre app. Vale nei due sensi: nemmeno chi e' maggiorenne
// puo' mandargliene, e quelli che arrivano da chi ha indicato meno di 18 anni restano chiusi.
// Chi non ha indicato l'eta' deve dichiarare di avere almeno 18 anni prima del primo file da mandare o da aprire.
// Limite: conta l'eta' dichiarata, e solo dentro Better KiwiIrc. Gli altri client e i siti esterni non dipendono da noi.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-minori', (kiwi) => {
  'use strict';
  const { state } = kiwi;
  const ADULT = 18;
  const WHAT = 'foto, audio, video, file e videochiamate';
  const under = (age) => Number(age) > 0 && Number(age) < ADULT;
  const Vue = kiwi.Vue;
  const said = Vue.observable({ n: 0 }); // cambia a ogni risposta: le schede gia' in chat si aggiornano
  // 'io' ha meno di 18 anni, 'chiedi' non l'ha ancora detto, '' puo' condividere
  const self = () => {
    if (said.n < 0) return '';
    if (BK.age()) return under(BK.age()) ? 'io' : '';
    return BK.adult() === 'si' ? '' : BK.adult() === 'no' ? 'io' : 'chiedi';
  };
  const theirs = (n, nick) => !!n && !!nick && String(nick).toLowerCase() !== String(n.nick).toLowerCase() && under(BK.ageOf(n, nick));
  // perche' qui non si condivide: 'io', 'altro', 'chiedi' oppure ''
  const stopped = (n, nick) => (self() === 'io' ? 'io' : theirs(n, nick) ? 'altro' : self());
  const inChat = (b) => (b ? stopped(b.getNetwork(), b.isQuery() ? b.name : '') : self());

  let asking = null;
  function ask() {
    if (self() !== 'chiedi') return Promise.resolve(!self());
    if (asking) return asking;
    asking = new Promise((resolve) => {
      const d = BK.dialog('Hai almeno 18 anni?', () => done(false));
      const done = (v) => { asking = null; resolve(v); };
      const answer = (v) => {
        BK.setAdult(v);
        said.n += 1;
        d.close(true);
        if (v === 'no') BK.toast(`Va bene: puoi chattare, ma ${WHAT} non sono disponibili.`);
        done(v === 'si');
      };
      const el = (tag, cls, text, run) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; if (run) { e.type = 'button'; e.onclick = run; } return e; };
      const no = el('button', 'bk-second bk-under', 'No, ho meno di 18 anni', () => answer('no'));
      d.card.append(
        el('p', '', 'All\'ingresso non hai indicato l\'età. Foto, audio, video, file e videochiamate sono riservati a chi ha almeno 18 anni.'),
        el('p', '', 'Rispondendo sì lo dichiari sotto la tua responsabilità.'),
        el('button', 'bk-go', 'Sì, dichiaro di avere almeno 18 anni', () => answer('si')), no,
        el('p', 'bk-hint', 'Serve a tutelare chi è minorenne. La risposta resta in questo browser.'),
      );
      no.focus();
    });
    return asking;
  }
  // true, con un avviso, se in questa chat non si puo' mandare niente
  let next = null; // cosa rifare dopo un si'
  function refuse(b) {
    const why = inChat(b);
    const again = next;
    if (why === 'chiedi') {
      ask().then((yes) => { if (yes && again) again(); });
      return true;
    }
    if (why) BK.toast(why === 'io' ? `Hai indicato meno di 18 anni: puoi chattare, ma ${WHAT} non sono disponibili.` : `${b.name} ha indicato meno di 18 anni: ${WHAT} non si possono mandare.`);
    return !!why;
  }
  // run() puo' fermarsi per chiedere l'eta': dopo un si' riparte da solo
  function guard(run) {
    next = run;
    try { return run(); } finally { next = null; }
  }
  BK.minors = { stopped, refuse, ask, guard };

  // link scritti o incollati a mano
  const FILE = /\.(?:jpe?g|png|gifv?|webp|avif|heic|bmp|mp4|m4v|mov|webm|mkv|avi|mp3|m4a|ogg|opus|wav|pdf|txt|docx?|zip|rar|7z)(?:[?#]|$)/i;
  BK.minors.link = (url) => FILE.test(url) || !!BK.linkKind(url);
  const carries = (text) => (String(text).match(/https?:\/\/[^\s<>"']+/gi) || []).some(BK.minors.link) || !!BK.linkIn(text);
  BK.minors.carries = carries;
  function stopLink(cmd, ev, b) {
    next = () => state.$emit('input.raw', `/${cmd} ${ev.params}`);
    try { return refuse(b); } finally { next = null; }
  }
  for (const cmd of ['msg', 'query', 'action', 'me', 'notice']) {
    kiwi.on('input.command.' + cmd, (ev) => {
      if (ev.handled || !carries(ev.raw || ev.params || '')) return;
      const n = state.getActiveNetwork();
      const to = cmd === 'me' || cmd === 'action' ? null : String(ev.params || '').split(' ')[0];
      const b = (to && n && state.getBufferByName(n.id, to)) || state.getActiveBuffer();
      if (stopLink(cmd, ev, b)) ev.handled = true;
    });
  }
});
