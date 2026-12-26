// Better Kiwi web - rispondere a un singolo messaggio, nei canali e in privato: trascinandolo di lato col dito o
// col mouse, o con la freccetta che compare passando col mouse. Doppio tocco o doppio clic: cuoricino (react.js).
// Stesso formato del Kiwi di SimosNap: il messaggio porta l'etichetta "+reply" col codice di quello citato e comincia
// con "Nick: ". Cosi' la citazione si vede da entrambe le parti, chi e' citato in un canale riceve l'avviso, e con un
// programma che non conosce le risposte si legge comunque a chi si parla.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-risposte', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const low = (s) => String(s || '').toLowerCase();
  const idOf = (m) => (m && m.tags && (m.tags.msgid || m.tags['draft/msgid'])) || '';
  const replyOf = (m) => (m && m.tags && (m.tags['+reply'] || m.tags['+draft/reply'])) || '';
  // i codici dei propri messaggi arrivano dopo: Vue non segue le etichette, quindi si conta qui
  const bus = Vue.observable({ ids: 0, chosen: {} }); // chosen: chat -> messaggio a cui si sta rispondendo
  const keyOf = (b) => b.networkid + '/' + low(b.name);
  const tagsOn = (n) => !!n && n.state === 'connected' && n.ircClient.network.cap.isEnabled('message-tags');

  const strip = (s) => String(s || '').replace(/\x03(\d{1,2}(,\d{1,2})?)?|\x04[0-9a-f]{6}|[\x02\x0f\x11\x16\x1d\x1e\x1f]/gi, '');
  // cosa mostrare del messaggio citato: mai il link di una foto o di un audio
  function gist(m, cited) {
    if (m.tags && m.tags['bk/gone']) return { icon: '', text: 'Messaggio eliminato' };
    let t = strip(m.message);
    if (cited && t.startsWith(cited.nick + ': ')) t = t.slice(cited.nick.length + 2);
    if (/^(?:nota )?audio\b.*(?:https?:|\/#)/i.test(t)) return { icon: 'fa-microphone', text: 'Nota audio' };
    if (/^foto\b.*(?:https?:|\/#|ibb)/i.test(t)) return { icon: 'fa-camera', text: 'Foto' };
    const up = /^Uploaded file: \S+\.(\w+)$/i.exec(t);
    if (up) return /^(?:jpe?g|png|gif|webp|avif)$/i.test(up[1]) ? { icon: 'fa-camera', text: 'Foto' } : /^(?:webm|ogg|mp3|m4a|wav|opus)$/i.test(up[1]) ? { icon: 'fa-microphone', text: 'Nota audio' } : { icon: 'fa-file-o', text: 'File' };
    if (/^file .*(?:https?:|\/#|\w\.\w+\/)/i.test(t)) return { icon: 'fa-file-o', text: t.replace(/:?\s*(?:https?:\/\/)?[\w.-]+\/\S*$/, '') };
    if (/\/v\/#[jytlw]\//.test(t)) return { icon: '', text: t.replace(/:?\s*(?:https?:\/\/)?[\w.-]+\/\S*$/, '') };
    return { icon: '', text: t.slice(0, 200) };
  }
  const find = (b, id) => (id ? b.getMessages().find((m) => idOf(m) === id) || null : null);

  // ================================================================ codici dei propri messaggi
  // Il server da' a ogni messaggio un codice, ma chi scrive lo sa solo se si fa rimandare la copia (echo-message).
  // Kiwi 1.7.1 mostra gia' da se' quello che si scrive: la copia serve solo per il codice e non va mostrata.
  BK.askEcho = (client) => { client.requestCap('echo-message'); client.requestCap('draft/message-redaction'); };
  const echoOn = (n) => n.ircClient.network.cap.isEnabled('echo-message');
  function echoed(cmd, ev, n) {
    if (!n || !ev || low(ev.nick) !== low(n.nick) || !echoOn(n)) return;
    const [to, body] = ev.params || [];
    const tags = ev.tags || {};
    const text = String(body || '').replace(/^\x01ACTION (.*?)\x01?$/, '$1');
    const b = state.getBufferByName(n.id, to);
    const mine = b && b.getMessages().filter((m) => low(m.nick) === low(n.nick) && !idOf(m) && !(m.tags && m.tags['bk/saved']));
    const m = mine && (mine.find((x) => x.message === text) || mine.find((x) => text && (String(x.message).startsWith(text) || (x.type === 'action' && String(x.message).endsWith(' ' + text)))));
    if (low(to) === low(n.nick) && !m) return; // messaggio a se stessi: la prima copia e' l'eco, la seconda e' quella vera
    ev.handled = true;
    const id = tags.msgid || tags['draft/msgid'];
    if (!m || !id) return;
    m.tags = Object.assign({}, m.tags, { msgid: id });
    bus.ids += 1;
    state.$emit('bk.msgid', b, m);
  }
  // TAGMSG: anche le mosse del tris tornano indietro, e non vanno prese per mosse dell'altra persona
  ['PRIVMSG', 'NOTICE', 'TAGMSG'].forEach((c) => kiwi.on('irc.raw.' + c, echoed));

  // ================================================================ freccetta e citazione su ogni messaggio
  function choose(b, m) {
    if (!tagsOn(b.getNetwork())) { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    Vue.set(bus.chosen, keyOf(b), Object.assign({ id: idOf(m), nick: m.nick }, gist(m, find(b, replyOf(m)))));
    state.$emit('bk.reply', b);
  }
  const drop = (b) => Vue.delete(bus.chosen, keyOf(b));
  kiwi.on('irc.nick', (ev, n) => { // la risposta in preparazione segue la chat
    const old = n.id + '/' + low(ev.nick);
    if (!bus.chosen[old] || low(ev.nick) === low(ev.new_nick)) return;
    Vue.set(bus.chosen, n.id + '/' + low(ev.new_nick), Object.assign({}, bus.chosen[old]));
    Vue.delete(bus.chosen, old);
  });
  function jump(ml, m) {
    ml.maybeScrollToId(m.id);
    flash(ml.$el, m);
  }
  function flash(box, m) {
    const row = box.querySelector('[data-message-id="' + CSS.escape(m.id) + '"]');
    if (!row) return;
    row.classList.remove('bk-found');
    void row.offsetWidth; // fa ripartire l'animazione
    row.classList.add('bk-found');
    setTimeout(() => row.classList.remove('bk-found'), 1800);
  }
  // nick, link, foto e pulsanti col doppio clic fanno quello che facevano gia'
  const plain = (el) => !el.closest('a, button, input, img, video, audio, [data-nick]:not(.kiwi-messagelist-message)');
  let finger = false; // l'ultimo tocco era col dito
  // doppio tocco o doppio clic: cuoricino, come su WhatsApp. Il secondo doppio tocco lo toglie.
  function love(b, m, at) {
    if (!BK.msg.heart || !BK.msg.heart(b, m)) return;
    const x = document.createElement('div');
    x.className = 'bk-heart';
    x.textContent = '\u2764\ufe0f';
    x.style.left = at.clientX + 'px';
    x.style.top = at.clientY + 'px';
    document.body.append(x);
    setTimeout(() => x.remove(), 700);
  }
  const hasClass = (v, c) => !!v.data && String(v.data.staticClass || '').split(' ').includes(c);
  const quiet = (f) => (e) => { e.stopPropagation(); e.preventDefault(); f(e); };
  // quello che serve a react.js e find.js; menu e draw li mette react.js
  BK.msg = { flash, idOf, find, quiet, choose, gist, strip, tagsOn, menu: null, draw: null };
  function quote(h, ml, m, id) {
    const c = find(ml.buffer, id);
    if (!c) {
      const me = strip(m.message).startsWith(ml.buffer.getNetwork().nick + ': ');
      return h('div', { staticClass: 'bk-quote' }, [h('span', {}, [me ? 'In risposta a un tuo messaggio che qui non c\'è più' : 'In risposta a un messaggio che qui non c\'è'])]);
    }
    const g = gist(c, find(ml.buffer, replyOf(c)));
    return h('div', {
      staticClass: 'bk-quote go',
      attrs: { role: 'button', tabindex: 0, title: 'Vai al messaggio' },
      on: { click: quiet(() => jump(ml, c)), keydown: (e) => { if (e.key === 'Enter') quiet(() => jump(ml, c))(e); } },
    }, [h('b', {}, [c.nick]), h('span', {}, [g.icon && h('i', { staticClass: 'fa ' + g.icon, attrs: { 'aria-hidden': 'true' } }, []), g.icon && ' ', g.text])]);
  }
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "Nick: " davanti al testo e' gia' detto dalla citazione
  const shorten = (html, nick) => html.replace(new RegExp('^((?:<[^>]+>)*)' + esc(nick) + '((?:</[^>]+>)*): '), '$1$2');
  function place(node, cite, nick) {
    const kids = node.children || [];
    const at = kids.findIndex((v) => hasClass(v, 'kiwi-messagelist-body'));
    if (at < 0) return kids.some((v) => place(v, cite, nick));
    const dom = kids[at].data.domProps;
    if (nick && dom && dom.innerHTML) dom.innerHTML = shorten(dom.innerHTML, nick);
    kids.splice(at, 0, cite);
    return true;
  }
  function after(node, extra) {
    const kids = node.children || [];
    const at = kids.findIndex((v) => hasClass(v, 'kiwi-messagelist-body'));
    if (at < 0) return kids.some((v) => after(v, extra));
    kids.splice(at + 1, 0, extra);
    return true;
  }
  // nelle bolle bastano ore e minuti; l'ora completa compare passandoci sopra e resta nell'esportazione
  function noSeconds(node) {
    if (hasClass(node, 'kiwi-messagelist-time')) (node.children || []).forEach((t) => { if (t.text) t.text = t.text.replace(/(\d\d:\d\d):\d\d/, '$1'); });
    else (node.children || []).forEach(noSeconds);
  }
  for (const name of ['Modern', 'Compact']) {
    const part = kiwi.require('components/MessageListMessage' + name);
    const draw = part.render;
    part.render = function (create, ctx) {
      // i messaggi ripresi dopo un rientro non sanno piu' di chi sono: serve per l'avatar
      const msg = ctx.props.message;
      if (!msg.user && msg.nick && ctx.props.ml.buffer.isQuery()) msg.user = state.getUser(ctx.props.ml.buffer.networkid, msg.nick) || msg.user;
      const root = draw.call(this, create, ctx);
      // nei componenti gia' compilati Vue non sistema i figli: testi e vuoti si preparano qui
      const h = (tag, data, kids) => create(tag, data, kids.filter(Boolean).map((k) => (typeof k === 'string' ? ctx._v(k) : k)));
      const { ml, message: m } = ctx.props;
      const b = ml.buffer;
      if (bus.ids < 0 || !root || !root.children || !(b.isChannel() || b.isQuery())) return root;
      // chat private: i temi a bolle (src/themes) si agganciano qui
      if (b.isQuery() && m.nick && m.nick !== '*' && ['privmsg', 'action', 'notice'].includes(m.type)) {
        root.data.staticClass += ' bk-dm' + (low(m.nick) === low(b.getNetwork().nick) ? ' bk-out' : '');
        if (/^Bolle/.test(kiwi.themes.currentTheme().name)) noSeconds(root);
        const left = root.children[0];
        if (hasClass(left, 'kiwi-messagelist-modern-left') && !(left.children || []).some((v) => v.tag)) left.children = [h('div', { staticClass: 'kiwi-avatar bk-initial', attrs: { 'aria-hidden': 'true' } }, [m.nick[0].toUpperCase()])];
      }
      const gone = !!(m.tags && m.tags['bk/gone']);
      const cited = !gone && ['privmsg', 'action'].includes(m.type) && replyOf(m);
      if (cited) {
        const c = find(b, cited);
        place(root, quote(h, ml, m, cited), c ? c.nick : '');
      }
      const far = !cited && !gone && m.tags && m.tags['bk/quote']; // risposta arrivata da Telegram: c'e' solo il testo (cards.js)
      if (far) place(root, h('div', { staticClass: 'bk-quote' }, [h('b', {}, [far.nick]), h('span', {}, [far.text])]), '');
      if (m.type === 'privmsg' && m.nick && idOf(m) && !gone) {
        root.data.staticClass += ' bk-can';
        const twice = root.data.on.dblclick;
        root.data.on.dblclick = (e) => {
          twice(e);
          if (finger || !plain(e.target)) return; // col dito ci pensa il doppio tocco, qui sotto
          getSelection().removeAllRanges(); // il doppio clic seleziona la parola
          love(b, m, e);
        };
        root.children.push(h('button', {
          staticClass: 'bk-reply',
          attrs: { type: 'button', title: 'Rispondi', 'aria-label': 'Rispondi a ' + m.nick },
          on: { click: quiet(() => choose(b, m)), dblclick: (e) => e.stopPropagation() },
        }, [h('i', { staticClass: 'fa fa-reply', attrs: { 'aria-hidden': 'true' } }, [])]));
      }
      if (BK.msg.draw) BK.msg.draw({ h, root, ml, m, after });
      return root;
    };
  }

  // ================================================================ messaggio trascinato di lato, col dito o col mouse
  // Col mouse, se si parte da una parola il testo si seleziona come in ogni pagina; si risponde partendo dallo spazio libero
  // del messaggio (o con la freccetta). Seleziona anche un trascinamento in verticale, o con Alt premuto.
  // In su e in giu' scorre la lista (touch-action in client.css); vicino ai bordi c'e' il gesto "indietro" del telefono.
  const EDGE = 24;
  const ENOUGH = 56;
  let drag = null;
  let held = 0; // tocco lungo: apre il menu del messaggio (react.js)
  const byRow = (row) => { const b = state.getActiveBuffer(); return [b, b && b.getMessages().find((x) => String(x.id) === row.dataset.messageId)]; };
  let swallow = false;
  document.addEventListener('click', (e) => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('contextmenu', (e) => { if (BK.touch() && e.target.closest('.bk-can') && !e.target.closest('a, img')) e.preventDefault(); });
  const mark = document.createElement('div');
  mark.id = 'bk-swipe';
  mark.hidden = true;
  mark.innerHTML = '<i class="fa fa-reply" aria-hidden="true"></i>';
  document.body.appendChild(mark);
  // il puntatore e' proprio sopra una lettera?
  function onWord(x, y) {
    let node;
    let at;
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      if (p) { node = p.offsetNode; at = p.offset; }
    } else if (document.caretRangeFromPoint) {
      const p = document.caretRangeFromPoint(x, y);
      if (p) { node = p.startContainer; at = p.startOffset; }
    }
    if (!node || node.nodeType !== 3) return false;
    const r = document.createRange(); // il segno piu' vicino puo' essere prima o dopo la lettera, e il punto anche lontano dal testo
    r.setStart(node, Math.max(0, at - 1));
    r.setEnd(node, Math.min(node.length, at + 1));
    return [...r.getClientRects()].some((b) => x >= b.left - 3 && x <= b.right + 3 && y >= b.top - 2 && y <= b.bottom + 2);
  }
  function release() {
    const { row } = drag;
    drag = null;
    mark.hidden = true;
    row.classList.remove('bk-pulled');
    row.style.transform = '';
    document.documentElement.classList.remove('bk-dragging');
  }
  document.addEventListener('pointerdown', (e) => {
    clearTimeout(held);
    swallow = false;
    finger = e.pointerType !== 'mouse';
    if (drag) release(); // secondo dito: niente risposta
    else if (!finger) {
      const row = e.button === 0 && !e.altKey && e.target.closest('.bk-can');
      if (row && !e.target.closest('a, button, input, img, audio, video, #bk-once') && !onWord(e.clientX, e.clientY)) drag = { row, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, on: false, mouse: true };
    } else if (e.isPrimary && e.clientX > EDGE && e.clientX < innerWidth - EDGE) {
      const row = e.target.closest('.bk-can');
      if (row && !e.target.closest('input, audio, video')) drag = { row, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, on: false };
      if (drag && BK.msg.menu && !e.target.closest('a, button, img')) {
        held = setTimeout(() => {
          if (!drag || drag.on) return;
          release();
          swallow = true; // il dito che si alza non deve premere niente
          const [b, m] = byRow(row);
          if (m) BK.msg.menu(b, m, row);
        }, 450);
      }
    }
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (Math.hypot(dx, e.clientY - drag.y) > 8) clearTimeout(held);
    if (!drag.on) {
      const dy = Math.abs(e.clientY - drag.y);
      if (drag.mouse && dy >= 10 && dy > Math.abs(dx)) { drag = null; return; }
      if (Math.abs(dx) < 10) return;
      if (dy > Math.abs(dx)) { drag = null; return; }
      drag.on = true;
      if (drag.mouse) { getSelection().removeAllRanges(); document.documentElement.classList.add('bk-dragging'); }
      drag.row.classList.add('bk-pulled');
      mark.hidden = false;
    }
    drag.dx = dx;
    const go = Math.sign(dx) * Math.min(Math.abs(dx), ENOUGH + 16);
    drag.row.style.transform = `translateX(${go}px)`;
    const box = drag.row.parentElement.getBoundingClientRect();
    const r = drag.row.getBoundingClientRect();
    mark.style.top = r.top + Math.min(r.height, 80) / 2 - 18 + 'px';
    mark.style.left = (dx > 0 ? box.left + 10 : box.right - 46) + 'px';
    mark.style.opacity = Math.min(1, Math.abs(dx) / ENOUGH);
    mark.classList.toggle('ok', Math.abs(dx) >= ENOUGH);
  });
  // Kiwi lascia evidenziati i messaggi anche quando la selezione non c'e' piu'
  document.addEventListener('selectionchange', () => {
    if (!getSelection().isCollapsed) return;
    const box = document.querySelector('.kiwi-messagelist-item--selected');
    const ml = box && box.closest('.kiwi-messagelist').__vue__;
    if (ml && ml.removeSelections) ml.removeSelections();
  });
  let last = null;
  function tap(e, row) {
    const near = last && last.id === row.dataset.messageId && Date.now() - last.t < 320 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30;
    last = near || swallow || !plain(e.target) ? null : { id: row.dataset.messageId, t: Date.now(), x: e.clientX, y: e.clientY };
    if (!near || swallow || !plain(e.target)) return;
    const [b, m] = byRow(row);
    if (m) love(b, m, e);
  }
  document.addEventListener('pointerup', (e) => {
    clearTimeout(held);
    if (!drag || e.pointerId !== drag.id) return;
    const { row, dx, on, mouse } = drag;
    release();
    if (!on && !mouse) tap(e, row);
    if (on && mouse) swallow = true;
    if (!on || Math.abs(dx) < ENOUGH) return;
    const [b, m] = byRow(row);
    if (m) choose(b, m);
  });
  document.addEventListener('pointercancel', () => { clearTimeout(held); if (drag) release(); });

  // il gesto non si vede: si dice una volta sola, al primo messaggio di un'altra persona
  const HINT = 'kbl_hint_gesti';
  kiwi.on('message.new', ({ buffer: b, message: m }) => {
    if (!m || m.type !== 'privmsg' || !idOf(m) || (m.tags && m.tags['bk/saved']) || b !== state.getActiveBuffer() || low(m.nick) === low(b.getNetwork().nick) || localStorage.getItem(HINT)) return;
    setTimeout(() => {
      const t = document.getElementById('bk-toast');
      if ((t && !t.hidden) || document.hidden || localStorage.getItem(HINT)) return;
      localStorage.setItem(HINT, '1');
      BK.toast(BK.touch() ? 'Trascina un messaggio di lato per rispondere. Doppio tocco: ❤️' : 'Per rispondere trascina un messaggio di lato, partendo dallo spazio vuoto. Doppio clic: ❤️');
    }, 1500);
  });

  // ================================================================ campo di scrittura
  const Bar = {
    props: { buffer: Object, cite: Object },
    template: `<div class="bk-cite-bar"><i class="fa fa-reply" aria-hidden="true"></i>
      <div><b>Rispondi a {{ cite.nick }}</b><span><i v-if="cite.icon" class="fa" :class="cite.icon" aria-hidden="true"></i> {{ cite.text }}</span></div>
      <button type="button" aria-label="Annulla la risposta" @click.stop="drop(buffer)">×</button></div>`,
    methods: { drop },
  };
  const input = kiwi.require('components/ControlInput');
  const submit = input.methods.submitForm;
  // Kiwi manda il testo con due chiamate, una per mostrarlo e una per il server: per il primo messaggio scritto
  // si aggiungono li' la citazione e il nome. I comandi come /me o /join restano come sono.
  input.methods.submitForm = function (...args) {
    const b = this.buffer;
    const cite = b && bus.chosen[keyOf(b)];
    const n = b && b.getNetwork();
    if (!cite || !tagsOn(n)) return submit.apply(this, args);
    const client = n.ircClient;
    const { say } = client;
    const { addMessage } = state;
    const start = cite.nick + ': ';
    const full = (t) => (t.startsWith(start) ? t : start + t);
    let shown = false;
    let sent = false;
    state.addMessage = function (to, msg, ...rest) {
      if (!shown && to === b && (msg.type || 'privmsg') === 'privmsg' && msg.nick === n.nick) {
        shown = true;
        return addMessage.call(this, to, Object.assign({}, msg, { message: full(msg.message), tags: Object.assign({}, msg.tags, { '+reply': cite.id }) }), ...rest);
      }
      return addMessage.call(this, to, msg, ...rest);
    };
    client.say = function (to, text, tags, ...rest) {
      if (!sent && to === b.name) {
        sent = true;
        return say.call(this, to, full(text), Object.assign({}, tags, { '+reply': cite.id }), ...rest);
      }
      return say.call(this, to, text, tags, ...rest);
    };
    try {
      return submit.apply(this, args);
    } finally {
      state.addMessage = addMessage;
      client.say = say;
      if (sent) drop(b);
    }
  };
  input.created = [].concat(input.created || [], function () {
    this.listen(state, 'bk.reply', (b) => { if (b === this.buffer && this.$refs.input) this.$refs.input.focus(); });
    this.listen(document, 'keydown', (e) => { if (e.key === 'Escape' && this.buffer && bus.chosen[keyOf(this.buffer)]) drop(this.buffer); });
  });
  const drawInput = input.render;
  input.render = function (h) {
    const root = drawInput.call(this, h);
    const cite = this.buffer && bus.chosen[keyOf(this.buffer)];
    if (cite && root && root.children) root.children.unshift(h(Bar, { key: 'bk-cite', props: { buffer: this.buffer, cite } }));
    return root;
  };
});
