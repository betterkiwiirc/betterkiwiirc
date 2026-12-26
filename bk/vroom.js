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
  let call = null; // { b, box, api, inviting }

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

  function close() {
    if (!call) return;
    const { api, box } = call;
    call = null;
    if (api) api.dispose();
    box.remove();
  }
  function frame(b) {
    const box = document.createElement('section');
    box.id = 'bk-vroom';
    box.setAttribute('aria-label', 'Videochiamata');
    box.innerHTML = '<header><b></b><button type="button" class="big" title="Allarga" aria-label="Allarga"><i class="fa fa-expand" aria-hidden="true"></i></button><button type="button" class="end" title="Esci dalla videochiamata" aria-label="Esci dalla videochiamata"><i class="fa fa-times" aria-hidden="true"></i></button></header><div class="room"><p>Apro la stanza…</p></div>';
    box.querySelector('b').textContent = 'Videochiamata con ' + b.name;
    box.querySelector('.end').onclick = close;
    const big = box.querySelector('.big');
    big.onclick = () => {
      const on = box.classList.toggle('wide');
      big.title = on ? 'Riduci' : 'Allarga';
      big.setAttribute('aria-label', big.title);
      big.firstChild.className = 'fa ' + (on ? 'fa-compress' : 'fa-expand');
    };
    document.body.appendChild(box);
    return box;
  }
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
    const me = { b, box: frame(b), api: null };
    call = me;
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
          toolbarButtons: ['microphone', 'camera', 'toggle-camera', 'desktop', 'raisehand', 'tileview', 'fullscreen', 'select-background', 'settings', 'hangup'],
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
  BK.vroom = { roomOf, able: BK.home, open, close, is: (b, m) => BK.home && b.isQuery() && !!m.tags && String(m.tags[TAG]) === '1' };
});
