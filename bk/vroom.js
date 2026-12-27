// Better Kiwi web - la videochiamata di SimosNap (VRoom, un Jitsi su vroom.simosnap.com), solo in privato e solo su SimosNap.
// Stesso formato del loro Kiwi (plugin-conference.js, letto il 26/12/2026), quindi vale anche con chi usa quello:
// - permesso di entrare: comando EXTJWT al server della chat; - stanza: impronta dei due nick, uguale per tutti e due;
// - invito: "ACTION" con l'etichetta +kiwiirc.com/conference, mandato solo dopo essere entrati.
// Si apre in un riquadro e non in un'altra scheda: sul telefono la chat in secondo piano perderebbe il collegamento.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-vroom', (kiwi) => {
  'use strict';
  const { state } = kiwi;
  const HOST = 'vroom.simosnap.com';
  const APP = 'irc.simosnap.com';
  const TAG = '+kiwiirc.com/conference';
  const INVITE = 'ti invita a una videochiamata. Si apre dal Kiwi di SimosNap o da Better Kiwi.';
  let call = null; // { b, box, api, look: '' | 'small' | 'wide', timer, room }

  // impronta letta dall'ultimo byte, in base 36 dalla cifra piu' piccola, ultime 16: come nel loro Kiwi
  async function roomOf(n, b) {
    const text = APP + '/' + [n.nick, b.name].sort().join('+');
    let v = 0n;
    for (const x of new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).reverse()) v = v * 256n + BigInt(x);
    return 'q-' + Array.from(v.toString(36)).reverse().join('').slice(-16);
  }
  function permit(n) {
    return new Promise((ok, no) => {
      let token = '';
      const end = (f, x) => {
        clearTimeout(timer);
        kiwi.off('irc.raw.EXTJWT', part);
        kiwi.off('irc.raw.421', unknown);
        f(x);
      };
      function part(cmd, ev, from) {
        if (from !== n) return;
        ev.handled = true;
        const p = ev.params || [];
        const more = p[2] === '*';
        token += (more ? p[3] : p[2]) || '';
        if (!more) end(token ? ok : no, token || new Error('SimosNap non ha dato il permesso'));
      }
      function unknown(cmd, ev, from) {
        if (from !== n || (ev.params || [])[1] !== 'EXTJWT') return;
        ev.handled = true;
        end(no, new Error('SimosNap non ha dato il permesso'));
      }
      const timer = setTimeout(() => end(no, new Error('SimosNap non risponde')), 10000);
      kiwi.on('irc.raw.EXTJWT', part);
      kiwi.on('irc.raw.421', unknown);
      n.ircClient.raw('EXTJWT', '*');
    });
  }
  let lib = null;
  function library() {
    if (!lib) {
      lib = new Promise((ok, no) => {
        const s = document.createElement('script');
        s.src = 'bk/lib/jitsi-external.js';
        s.onload = ok;
        s.onerror = () => { lib = null; no(new Error('pezzo della pagina non caricato')); };
        document.head.appendChild(s);
      });
    }
    return lib;
  }

  // ================================================================ il riquadro
  // Di partenza sta in cima alla conversazione e i messaggi si accorciano di altrettanto, come per i giochi (--bk-video, client.css):
  // non copre niente e si continua a scrivere. L'altezza si regola dal bordo sotto. Dal computer si puo' anche staccare: diventa
  // una finestra da spostare e ridimensionare da ogni lato. Non va mai spostato nella pagina: l'iframe ripartirebbe da capo.
  const KEY = 'videochiamata_v1'; // { part: quota dell'altezza dei messaggi, free: staccata, box: [x, y, larghezza, altezza] }
  const BAR = 40;
  const touch = window.matchMedia('(pointer: coarse)');
  const saved = Object.assign({ part: 0.5, free: false, box: null }, BK.read(KEY));
  const keep = () => BK.write(KEY, saved);
  const clamp = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v));
  const narrow = () => window.innerWidth <= 769;
  const space = { top: 0, left: 0 };
  function reserve(top, left) {
    if (space.top === top && space.left === left) return;
    Object.assign(space, { top, left });
    const { style } = document.documentElement;
    style.setProperty('--bk-video', top + 'px');
    style.setProperty('--bk-video-lato', left + 'px');
    BK.keepBottom();
  }
  function put(box, x, y, w, h) {
    Object.assign(box.style, { left: Math.round(x) + 'px', top: Math.round(y) + 'px', width: Math.round(w) + 'px', height: Math.round(h) + 'px' });
  }
  function place() {
    if (!call) { reserve(0, 0); return; }
    const { box, look } = call;
    const list = document.querySelector('.kiwi-messagelist');
    const wrap = document.querySelector('.kiwi-wrap');
    // sul telefono l'elenco delle chat e la scheda utente coprono la conversazione: la chiamata continua, ma non si vede
    const drawer = narrow() && !!wrap && (wrap.classList.contains('kiwi-wrap--statebrowser-drawopen') || !!wrap.querySelector('.kiwi-container--sidebar-open'));
    const free = saved.free && !narrow() && !touch.matches;
    box.className = [look, free ? 'free' : 'dock', list ? '' : 'alone'].filter(Boolean).join(' ');
    box.style.visibility = drawer && look !== 'wide' ? 'hidden' : '';
    if (look === 'wide') { reserve(0, 0); box.removeAttribute('style'); return; }
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (free) {
      if (!saved.box) saved.box = [W - 496, 64, 480, 360];
      const w = clamp(saved.box[2], 280, W - 16);
      const h = look === 'small' ? BAR : clamp(saved.box[3], 200, H - 16);
      put(box, clamp(saved.box[0], 8, W - w - 8), clamp(saved.box[1], 8, H - h - 8), w, h);
      reserve(0, 0);
      return;
    }
    if (!list) { // pagina senza messaggi (server, elenco canali): in un angolo
      const w = Math.min(360, W - 24);
      put(box, W - w - 12, H - (look === 'small' ? BAR : 230) - 64, w, look === 'small' ? BAR : 230);
      reserve(0, 0);
      return;
    }
    const r = list.getBoundingClientRect();
    if (look !== 'small' && r.height < 330 && r.width > 520) { // telefono in orizzontale: a sinistra, i messaggi accanto
      const w = Math.round(r.width / 2);
      box.classList.add('side');
      put(box, r.left, r.top, w, r.height);
      reserve(0, w);
      return;
    }
    // tastiera del telefono aperta: la pagina scorre in su, il riquadro resta dove si vede e si fa piu' piccolo
    const v = window.visualViewport;
    const keys = !!v && touch.matches && v.scale < 1.05 && v.height < H - 120;
    const top = keys ? Math.max(r.top, v.offsetTop) : r.top;
    const room = (keys ? Math.min(r.bottom, v.offsetTop + v.height - 44) : r.bottom) - top;
    const playing = narrow() && BK.trisView && BK.trisView.g && !BK.trisView.g.small;
    const most = keys || playing ? room * 0.45 : room - 110; // almeno due o tre messaggi restano in vista
    call.room = room;
    const h = look === 'small' ? BAR : clamp(room * saved.part, 150, most);
    put(box, r.left, top, r.width, h);
    reserve(Math.round(top - r.top + h), 0);
  }
  // trascinare: il bordo sotto quando e' in alto; barra e bordi quando e' staccata
  function drag(e, side) {
    if (e.button || !call || call.look === 'wide') return;
    const { box } = call;
    const free = box.classList.contains('free');
    if (!free && side !== 's') return;
    e.preventDefault();
    const at = e.currentTarget;
    const from = { x: e.clientX, y: e.clientY, r: box.getBoundingClientRect() };
    at.setPointerCapture(e.pointerId);
    box.classList.add('moving'); // l'iframe non si prende il puntatore (client.css)
    const go = (m) => {
      const dx = m.clientX - from.x;
      const dy = m.clientY - from.y;
      const { r } = from;
      if (!free) saved.part = clamp((r.height + dy) / call.room, 0.15, 0.95);
      else if (!side) saved.box = [r.left + dx, r.top + dy, saved.box[2], saved.box[3]];
      else {
        const w = side.includes('e') ? Math.min(r.width + dx, window.innerWidth - 8 - r.left) : side.includes('w') ? Math.min(r.width - dx, r.right - 8) : r.width;
        const h = side.includes('s') ? Math.min(r.height + dy, window.innerHeight - 8 - r.top) : side.includes('n') ? Math.min(r.height - dy, r.bottom - 8) : r.height;
        const nw = Math.max(280, w);
        const nh = Math.max(200, h);
        saved.box = [side.includes('w') ? r.right - nw : r.left, side.includes('n') ? r.bottom - nh : r.top, nw, nh];
      }
      place();
      box.classList.add('moving');
    };
    const end = () => {
      at.removeEventListener('pointermove', go);
      box.classList.remove('moving');
      if (free) { const r = box.getBoundingClientRect(); saved.box = [r.left, r.top, call && call.look === 'small' ? saved.box[2] : r.width, call && call.look === 'small' ? saved.box[3] : r.height]; }
      keep();
    };
    at.addEventListener('pointermove', go);
    at.addEventListener('lostpointercapture', end, { once: true });
  }

  function close() {
    if (!call) return;
    const { api, box, timer } = call;
    call = null;
    clearInterval(timer);
    if (api) api.dispose();
    box.remove();
    place();
  }
  function frame(b) {
    const box = document.createElement('section');
    box.id = 'bk-vroom';
    box.setAttribute('aria-label', 'Videochiamata');
    const btn = (cls, icon, text) => `<button type="button" class="${cls}" title="${text}" aria-label="${text}"><i class="fa ${icon}" aria-hidden="true"></i></button>`;
    box.innerHTML = '<header><b></b>' + btn('off', 'fa-external-link', 'Stacca') + btn('less', 'fa-minus', 'Riduci') + btn('big', 'fa-expand', 'Allarga')
      + '<button type="button" class="end" title="Esci dalla videochiamata"><i class="fa fa-phone" aria-hidden="true"></i> Esci</button></header><div class="room"><p>Apro la stanza…</p></div>'
      + '<div class="grip" data-e="s" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="Altezza della videochiamata: trascina o usa le frecce su e giù" title="Trascina per regolare l\'altezza"><i></i></div>'
      + ['n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw'].map((s) => `<span class="edge" data-e="${s}"></span>`).join('');
    box.querySelector('b').textContent = 'Videochiamata con ' + b.name;
    box.querySelector('.end').onclick = close;
    const name = (cls, icon, text) => {
      const e = box.querySelector('.' + cls);
      e.title = text;
      e.setAttribute('aria-label', text);
      e.firstChild.className = 'fa ' + icon;
    };
    const show = (look) => {
      call.look = call.look === look ? '' : look;
      name('less', call.look === 'small' ? 'fa-chevron-down' : 'fa-minus', call.look === 'small' ? 'Riapri' : 'Riduci: la chiamata continua');
      name('big', call.look === 'wide' ? 'fa-compress' : 'fa-expand', call.look === 'wide' ? 'Rimpicciolisci' : 'Allarga');
      place();
    };
    const part = () => name('off', saved.free ? 'fa-arrow-up' : 'fa-external-link', saved.free ? 'Riporta in cima alla chat' : 'Stacca: finestra da spostare e ridimensionare');
    part();
    box.querySelector('.less').onclick = () => show('small');
    box.querySelector('.big').onclick = () => show('wide');
    box.querySelector('.off').onclick = () => { saved.free = !saved.free; keep(); part(); if (call.look) show(call.look); else place(); };
    box.querySelector('header').onpointerdown = (e) => { if (!e.target.closest('button')) drag(e, ''); };
    box.querySelectorAll('[data-e]').forEach((g) => { g.onpointerdown = (e) => drag(e, g.dataset.e); });
    const grip = box.querySelector('.grip');
    grip.onkeydown = (e) => {
      const by = { ArrowUp: -0.05, ArrowDown: 0.05 }[e.key];
      if (!by) return;
      e.preventDefault();
      saved.part = clamp(saved.part + by, 0.15, 0.95);
      keep();
      place();
    };
    document.body.appendChild(box);
    return box;
  }
  window.addEventListener('resize', place);
  if (window.visualViewport) ['resize', 'scroll'].forEach((t) => window.visualViewport.addEventListener(t, () => { if (call) place(); }));
  function invite(n, b) {
    const { ircClient } = n;
    state.addMessage(b, { time: Date.now(), nick: n.nick, message: n.nick + ' ' + INVITE, type: 'action', tags: { [TAG]: '1' } });
    const m = new ircClient.Message('PRIVMSG', b.name, '\x01ACTION ' + INVITE + '\x01');
    m.prefix = n.nick;
    m.tags[TAG] = '1';
    ircClient.raw(m);
  }
  // starts: chi chiama manda l'invito; chi risponde entra e basta
  async function open(b, starts) {
    if (call) {
      BK.toast(call.b === b ? 'Sei già in questa videochiamata.' : 'Esci prima dalla videochiamata con ' + call.b.name + '.');
      return;
    }
    const n = b.getNetwork();
    if (n.state !== 'connected') { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    const me = { b, box: frame(b), api: null, look: '', timer: setInterval(place, 300) };
    call = me;
    place();
    try {
      const [token, roomName] = await Promise.all([permit(n), roomOf(n, b), library()]);
      if (call !== me) return;
      const room = me.box.querySelector('.room');
      room.textContent = '';
      me.api = new window.JitsiMeetExternalAPI(HOST, {
        roomName,
        jwt: token,
        parentNode: room,
        userInfo: { displayName: n.nick },
        configOverwrite: {
          defaultLanguage: 'it', disableDeepLinking: true, hideConferenceSubject: true, gravatar: { disabled: true },
          prejoinPageEnabled: false, prejoinConfig: { enabled: false },
          p2p: { enabled: false }, // audio e video passano dal server: l'altra persona non vede l'indirizzo IP
          startWithVideoMuted: true, // la telecamera la accende chi entra
          toolbarButtons: ['microphone', 'camera', 'toggle-camera', 'desktop', 'raisehand', 'tileview', 'fullscreen', 'select-background', 'settings'], // per uscire c'e' il nostro "Esci": il loro menu in un riquadro basso restava tagliato
        },
        interfaceConfigOverwrite: { SHOW_JITSI_WATERMARK: false, SHOW_WATERMARK_FOR_GUESTS: false },
      });
      let inside = false;
      me.api.addListener('videoConferenceJoined', () => {
        if (inside || call !== me) return;
        inside = true;
        if (!starts) return;
        if (n.state !== 'connected' || BK.isBlocked(b.name)) { BK.toast('Invito non mandato: non sei in linea.', true); return; }
        invite(n, b);
      });
      const over = () => { if (call === me) close(); };
      me.api.addListener('readyToClose', over);
      me.api.addListener('videoConferenceLeft', over);
      me.api.addListener('errorOccurred', (e) => {
        if (inside || call !== me || !e || !e.error || e.error.type !== 'CONFERENCE') return;
        close();
        BK.toast('La videochiamata di SimosNap non si apre: il loro sito non ha accettato l\'ingresso.', true);
      });
    } catch (e) {
      if (call !== me) return;
      close();
      BK.toast('La videochiamata non si apre: ' + e.message + '.', true);
    }
  }
  BK.vroom = { space, roomOf, able: BK.home, open, close, is: (b, m) => BK.home && b.isQuery() && !!m.tags && String(m.tags[TAG]) === '1' };
});
