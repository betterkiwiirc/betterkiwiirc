// Better Kiwi web - reazioni ai messaggi, menu del messaggio, eliminazione. Valgono su ogni server con message-tags.
// Reazioni: formato del Kiwi di SimosNap e della bozza IRCv3, TAGMSG con "+reply" e "+draft/react" o "+draft/unreact".
// Eliminazione: REDACT se il server offre draft/message-redaction; altrimenti un'etichetta nostra, capita solo da
// Better Kiwi: gli altri programmi continuano a mostrare il messaggio, e chi elimina lo legge prima di confermare.
/* global kiwi, BK, BKOnce */
kiwi.plugin('better-kiwi-reazioni', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const { idOf, find, quiet, choose, gist, strip, tagsOn } = BK.msg;
  const low = (s) => String(s || '').toLowerCase();
  const GONE = '+betterkiwiirc.github.io/elimina';
  const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏', '👎', '🔥'];
  const EMOJI = /^(?=.*[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3])[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f]{1,24}$/u;
  const bus = Vue.observable({ n: 0 });
  BK.redraw = () => { bus.n += 1; };
  const changed = (b, m) => { bus.n += 1; state.$emit('bk.extra', b, m); };
  const mine = (b, m) => low(m.nick) === low(b.getNetwork().nick);
  const redacts = (n) => n.ircClient.network.cap.isEnabled('draft/message-redaction');
  const canAct = (b, m) => m.type === 'privmsg' && !!m.nick && !!idOf(m) && !m.tags['bk/gone'] && (b.isChannel() || b.isQuery());

  // ================================================================ reazioni
  // m.tags['bk/react']: { emoji: [nick, ...] }
  function mark(b, m, nick, emoji, on) {
    const all = Object.assign({}, m.tags['bk/react']);
    const who = (all[emoji] || []).filter((x) => low(x) !== low(nick));
    if (on) {
      if (!all[emoji] && Object.keys(all).length >= 20) return;
      who.push(nick);
    }
    if (who.length) all[emoji] = who; else delete all[emoji];
    m.tags = Object.assign({}, m.tags, { 'bk/react': all });
    changed(b, m);
  }
  function react(b, m, emoji) {
    const n = b.getNetwork();
    if (!tagsOn(n)) { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    const had = Object.entries(m.tags['bk/react'] || {}).filter(([, who]) => who.some((x) => low(x) === low(n.nick))).map(([e]) => e);
    const send = (tag, e) => n.ircClient.tagmsg(b.name, { '+reply': idOf(m), [tag]: e });
    // una reazione a testa: la nuova prende il posto della vecchia
    for (const e of had) { send('+draft/unreact', e); mark(b, m, n.nick, e, false); }
    if (!had.includes(emoji)) { send('+draft/react', emoji); mark(b, m, n.nick, emoji, true); }
  }
  const chatOf = (n, nick, target) => state.getBufferByName(n.id, low(target) === low(n.nick) ? nick : target);
  kiwi.on('irc.tagmsg', (ev, n) => {
    const t = ev.tags || {};
    if (!ev.nick || low(ev.nick) === low(n.nick) || BK.isBlocked(ev.nick)) return;
    const b = chatOf(n, ev.nick, ev.target);
    if (!b) return;
    if (t[GONE]) {
      const m = find(b, t[GONE]);
      if (m && low(m.nick) === low(ev.nick)) erase(b, m); // solo chi l'ha scritto
      return;
    }
    const on = t['+draft/react'];
    const emoji = on || t['+draft/unreact'];
    const m = emoji && EMOJI.test(emoji) && find(b, t['+reply'] || t['+draft/reply']);
    if (!m || m.tags['bk/gone']) return;
    mark(b, m, ev.nick, emoji, !!on);
    if (on && mine(b, m) && b !== state.getActiveBuffer()) BK.toast(`${ev.nick} ha reagito ${emoji} a un tuo messaggio.`);
  });

  // ================================================================ eliminazione
  const Gone = { functional: true, render: (h, ctx) => h('div', { staticClass: 'kiwi-messagelist-body bk-gone' }, 'Messaggio eliminato') };
  // Il testo sparisce dallo schermo ma resta nell'esportazione e nelle segnalazioni: chi molesta non deve poter cancellare le prove.
  function erase(b, m) {
    if (m.tags['bk/gone']) return;
    m.tags = Object.assign({}, m.tags, { 'bk/gone': '1' });
    delete m.tags['bk/react'];
    m.message = '[messaggio eliminato da chi l\'ha scritto] ' + m.message;
    m.bodyTemplate = Gone;
    changed(b, m);
  }
  kiwi.on('message.new', ({ message: m }) => { if (m && m.tags && m.tags['bk/gone']) m.bodyTemplate = Gone; });
  function remove(b, m) {
    const n = b.getNetwork();
    if (!tagsOn(n)) { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    const all = redacts(n);
    if (!window.confirm('Eliminare questo messaggio?\n\n'
      + (all ? 'Sparisce per chi usa un programma aggiornato.' : 'Sparisce per te e per chi usa Better Kiwi. Negli altri programmi resta visibile.')
      + '\n\nChi l\'ha già ricevuto può averlo salvato, e resta nelle segnalazioni.')) return;
    if (all) n.ircClient.raw('REDACT', b.name, idOf(m));
    else n.ircClient.tagmsg(b.name, { [GONE]: idOf(m) });
    // foto e audio a tempo: si toglie anche il file dal sito
    const link = /(?:https:\/\/)?([\w.-]+(?:\/[\w-]+)?\/v\/#\w+)/.exec(m.message); // indirizzo vecchio o nuovo
    const file = link && BKOnce.parse('https://' + link[1]);
    if (file) BKOnce.remove(file).then((r) => { if (r === 'ok') BKOnce.mark(file, 'ritirata'); }, () => BK.toast('Messaggio eliminato, ma il sito non risponde: il file resta lì finché scade.'));
    if (!all) erase(b, m); // con REDACT si aspetta la conferma del server
  }
  kiwi.on('irc.raw.REDACT', (cmd, ev, n) => {
    const [target, id] = ev.params || [];
    const b = target && chatOf(n, ev.nick, target);
    const m = b && find(b, id);
    ev.handled = true;
    if (m) erase(b, m);
  });
  kiwi.on('irc.raw.FAIL', (cmd, ev) => {
    if ((ev.params || [])[0] !== 'REDACT') return;
    ev.handled = true;
    BK.toast('Il server non ha eliminato il messaggio: forse è troppo vecchio.');
  });

  // ================================================================ menu del messaggio
  let menu = null;
  function closeMenu() {
    if (!menu) return;
    const { node, row } = menu;
    menu = null;
    node.remove();
    row.classList.remove('bk-held');
  }
  const line = (icon, text, run) => {
    const x = document.createElement('button');
    x.type = 'button';
    x.innerHTML = `<i class="fa ${icon}" aria-hidden="true"></i> `;
    x.append(text);
    x.onclick = () => { closeMenu(); run(); };
    return x;
  };
  function openMenu(b, m, row) {
    closeMenu();
    if (!canAct(b, m)) return;
    const node = document.createElement('div');
    node.id = 'bk-msgmenu';
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-label', 'Messaggio di ' + m.nick);
    const top = document.createElement('div');
    top.className = 'bk-quick';
    const has = m.tags['bk/react'] || {};
    const me = b.getNetwork().nick;
    for (const e of QUICK) {
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = e;
      x.setAttribute('aria-label', 'Reagisci ' + e);
      x.setAttribute('aria-pressed', String((has[e] || []).some((w) => low(w) === low(me))));
      x.onclick = () => { closeMenu(); react(b, m, e); };
      top.append(x);
    }
    node.append(top);
    const names = Object.entries(has);
    if (names.length) {
      const p = document.createElement('p');
      p.textContent = names.map(([e, who]) => `${e} ${who.join(', ')}`).join('   ');
      node.append(p);
    }
    node.append(line('fa-reply', 'Rispondi', () => choose(b, m)));
    const g = gist(m, null);
    if (!g.icon) node.append(line('fa-files-o', 'Copia il testo', () => navigator.clipboard.writeText(strip(m.message)).then(() => BK.toast('Testo copiato.'), () => BK.toast('Il browser non permette di copiare.'))));
    const file = BK.savable(m);
    if (file) node.append(line('fa-download', file.text, file.run));
    if (mine(b, m)) node.append(line('fa-trash-o', 'Elimina', () => remove(b, m)));
    else if (BK.reportUser) node.append(line('fa-flag-o', 'Segnala ' + m.nick, () => BK.reportUser(b.getNetwork(), m.nick, { buffer: b, message: m })));
    document.body.append(node);
    const r = row.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    const below = r.bottom + 6;
    node.style.top = Math.max(8, below + box.height < innerHeight - 8 ? below : Math.min(r.top, innerHeight) - box.height - 6) + 'px';
    // accanto al messaggio: nelle bolle sotto quella toccata, a sinistra se ricevuta e a destra se propria; senza bolle
    // sotto i pulsanti, che stanno a destra (sul telefono sotto il testo)
    const part = row.querySelector('.kiwi-messagelist-modern-right') || row;
    const p = part.getBoundingClientRect();
    const bubble = row.classList.contains('bk-dm') && /^Bolle/.test(kiwi.themes.currentTheme().name);
    const right = bubble ? row.classList.contains('bk-out') : !BK.touch();
    const x = right ? (bubble ? p.right : r.right - 8) - box.width : p.left;
    node.style.left = Math.max(8, Math.min(x, innerWidth - box.width - 8)) + 'px';
    row.classList.add('bk-held');
    menu = { node, row };
    top.firstChild.focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', (e) => { if (menu && !menu.node.contains(e.target)) closeMenu(); }, true);
  document.addEventListener('keydown', (e) => { if (menu && e.key === 'Escape') { e.stopPropagation(); closeMenu(); } }, true);
  window.addEventListener('resize', closeMenu);
  state.$watch('ui.active_buffer', closeMenu);
  state.$watch(() => state.getActiveBuffer(), closeMenu);

  // chiamate da reply.js
  BK.msg.heart = (b, m) => { // vero se il cuoricino e' stato messo, non tolto
    if (!canAct(b, m)) return false;
    const mineNow = () => ((m.tags['bk/react'] || {})['❤️'] || []).some((x) => low(x) === low(b.getNetwork().nick));
    react(b, m, '❤️');
    return mineNow();
  };
  BK.msg.menu = openMenu; // tocco lungo
  BK.msg.draw = ({ h, root, ml, m, after }) => {
    const b = ml.buffer;
    if (bus.n < 0 || !canAct(b, m)) return;
    const all = Object.entries(m.tags['bk/react'] || {});
    if (all.length) {
      const me = low(b.getNetwork().nick);
      after(root, h('div', { staticClass: 'bk-reacts' }, all.map(([e, who]) => h('button', {
        key: e,
        class: { own: who.some((x) => low(x) === me) },
        attrs: { type: 'button', title: who.join(', '), 'aria-label': `${e} ${who.length}: ${who.join(', ')}` },
        on: { click: quiet(() => react(b, m, e)), dblclick: (ev) => ev.stopPropagation() },
      }, [e + (who.length > 1 ? ' ' + who.length : '')]))));
    }
    root.children.push(h('button', {
      key: 'bk-more',
      staticClass: 'bk-reply bk-smile',
      attrs: { type: 'button', title: 'Reagisci, copia, elimina…', 'aria-label': 'Reazioni e altro sul messaggio di ' + m.nick, 'aria-haspopup': 'dialog' },
      on: { click: quiet((e) => openMenu(b, m, e.target.closest('.bk-can'))), dblclick: (e) => e.stopPropagation() },
    }, [h('i', { staticClass: 'fa fa-smile-o', attrs: { 'aria-hidden': 'true' } }, [])]));
  };
});
