// Better Kiwi web - segnalare un utente a chi puo' intervenire, su qualsiasi server:
// lo staff di SimosNap (servizio "Reports", come il suo Kiwi), chi modera un canale in comune, i contatti del server (ADMIN).
/* global kiwi, BK */
kiwi.plugin('better-kiwi-segnala', (kiwi) => {
  'use strict';
  const { state } = kiwi;
  const LOG = 'https://hastebin.simosnap.org/'; // dove il Kiwi di SimosNap mette le conversazioni allegate
  const low = (s) => String(s || '').toLowerCase();
  // [valore atteso da SimosNap, testo]
  const WHY = [
    ['Spam Bot', 'Spam o truffa'], ['Stalking', 'Molestie o stalking'], ['Diffusione dati personali', 'Diffusione di dati personali'],
    ['Furto di Identità', 'Si spaccia per un\'altra persona'], ['Invio Virus e/o Malware', 'Virus o file pericolosi'],
    ['Pedofilia e/o Adescamento Minori', 'Adescamento di minori'],
  ];
  const clean = (s) => String(s || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();

  // canali dove ci siamo entrambi e c'e' chi modera
  function moderated(n, nick) {
    return n.buffers.filter((b) => b.isChannel() && b.joined).map((b) => {
      const users = Object.values(b.users || {});
      const ops = users.filter((u) => low(u.nick) !== low(nick) && low(u.nick) !== low(n.nick) && /[qaoh]/.test((b.userMode && b.userMode(u)) || ''));
      return { b, here: users.some((u) => low(u.nick) === low(nick)), ops };
    }).filter((x) => x.here && x.ops.length);
  }
  // risposta al comando ADMIN: esiste su ogni server IRC
  function admin(n) {
    return new Promise((resolve) => {
      const got = [];
      const codes = ['256', '257', '258', '259'];
      const hear = (cmd, ev, net) => {
        if (net !== n) return;
        ev.handled = true;
        got.push(ev.params[ev.params.length - 1]);
        if (cmd === '259' || String(ev.command) === '259') end();
      };
      const end = () => { clearTimeout(timer); codes.forEach((c) => kiwi.off('irc.raw.' + c, hear)); resolve(got.slice(1).filter(Boolean)); };
      const timer = setTimeout(end, 4000);
      codes.forEach((c) => kiwi.on('irc.raw.' + c, hear));
      n.ircClient.raw('ADMIN');
    });
  }
  // il servizio risponde "REPORT_STATUS;<codice>;ok" oppure un motivo
  function toStaff(n, nick, who, why, text, log) {
    return new Promise((resolve, reject) => {
      const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
      const hear = (ev, net, over) => {
        if (net !== n || low(ev.nick) !== 'reports') return;
        const t = String(ev.message || '').split(';');
        if (t[0] !== 'REPORT_STATUS' || t[1] !== id) return;
        if (over) over.handled = true;
        end();
        if (t[2] === 'ok') resolve(); else reject(new Error(t.slice(3).join(';') || 'lo staff non ha accettato la segnalazione'));
      };
      const end = () => { clearTimeout(timer); kiwi.off('irc.message', hear); };
      const timer = setTimeout(() => { end(); reject(new Error('nessuna conferma da SimosNap')); }, 20000);
      kiwi.on('irc.message', hear);
      const msg = new n.ircClient.Message('PRIVMSG', 'Reports', 'User Report');
      const u = state.getUser(n.id, nick);
      msg.tags['+simosnap.org/report'] = ['User', nick, who.host || '', (u && u.account) || '', text, why, log, id].map((x) => String(x).replace(/;/g, ',')).join(';');
      n.ircClient.raw(msg);
    });
  }

  BK.reportUser = async (n, nick, from) => {
    const d = BK.dialog('Segnala ' + nick);
    const form = document.createElement('form');
    form.className = 'bk-report';
    const mods = moderated(n, nick);
    const homeStaff = BK.home ? '<option value="staff">Staff di SimosNap</option>' : '';
    form.innerHTML = `<label>Che cosa ha fatto?<select name="why" required><option value="">Scegli…</option>${WHY.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
      <label>Racconta in breve<textarea name="text" rows="3" maxlength="256" minlength="20" required placeholder="Almeno 20 caratteri"></textarea></label>
      <label>A chi la mandi<select name="to">${homeStaff}</select></label>
      <p class="bk-hint"></p>
      <label class="bk-check"><input type="checkbox" name="block"><span>Blocca anche questa persona</span></label>
      <p class="bk-bad" role="alert" hidden></p>
      <button class="bk-go">Continua</button>`;
    const { why, text, to, block } = form.elements;
    for (const x of mods) to.add(new Option('Chi modera ' + x.b.name, x.b.name));
    to.add(new Option('Contatti del server ' + BK.serverName, 'server'));
    const hint = form.querySelector('.bk-hint');
    const bad = form.querySelector('.bk-bad');
    const go = form.querySelector('.bk-go');
    const tell = () => {
      hint.textContent = to.value === 'staff' ? 'Lo staff riceve il tuo nick, il suo, il racconto e il testo della vostra chat. Il testo va su un sito di SimosNap.'
        : to.value === 'server' ? 'Ti mostro i contatti pubblicati dal server e un testo pronto da salvare e mandare.'
          : 'Chi modera riceve il tuo nick, il suo e il racconto. Può espellere dal canale, non dal server.';
      go.textContent = to.value === 'server' ? 'Vedi i contatti' : 'Manda la segnalazione';
    };
    to.onchange = tell;
    tell();
    const done = (...nodes) => { form.replaceWith(...nodes); };
    const para = (t, cls) => { const p = document.createElement('p'); p.textContent = t; if (cls) p.className = cls; return p; };
    form.onsubmit = async (e) => {
      e.preventDefault();
      bad.hidden = true;
      go.disabled = true;
      go.textContent = 'Un attimo…';
      const story = clean(text.value);
      try {
        if (n.state !== 'connected') throw new Error('non sei in linea');
        const who = await BK.page.findHost(n, nick) || { ident: '', host: '' };
        const chat = () => {
          const b = state.getBufferByName(n.id, nick) || (from && from.buffer);
          return b ? BK.page.transcriptOf(n, nick, who, 'export') : '';
        };
        if (to.value === 'staff') {
          let log = '';
          try {
            const r = await fetch(LOG + 'documents', { method: 'POST', body: talk(n, nick, from), headers: { 'Content-Type': 'application/json; charset=UTF-8' } });
            log = (await r.json()).key || '';
          } catch (x) { /* il sito non accetta la nostra pagina: si dice sotto */ }
          if (!log) throw new Error('SimosNap non accetta il testo della chat dal nostro sito. Scegli un altro destinatario');
          await toStaff(n, nick, who, why.value, (why.value === 'Spam Bot' ? 'Altro \u2014 ' : '') + story, log);
          done(para('Segnalazione ricevuta dallo staff di SimosNap.'));
        } else if (to.value === 'server') {
          const lines = await admin(n);
          const file = [`SEGNALAZIONE DI ${nick} - server ${BK.serverName}`, `Motivo: ${WHY.find((w) => w[0] === why.value)[1]}`, `Racconto: ${story}`, `Ident e host: ${who.ident || '?'}@${who.host || '?'}`, `Segnalato da: ${n.nick}`, `Data: ${new Date().toLocaleString('it-IT')}`, '', from && from.message ? `Messaggio segnalato: <${nick}> ${from.message.message}` : '', '', chat()].join('\n');
          const save = document.createElement('button');
          save.type = 'button';
          save.className = 'bk-go';
          save.textContent = 'Salva il testo della segnalazione';
          save.onclick = () => BK.saveBlob(new Blob(['\ufeff' + file], { type: 'text/plain' }), `segnalazione_${nick.replace(/[^\w-]/g, '_')}.txt`);
          const box = document.createElement('div');
          box.className = 'bk-info';
          if (lines.length) lines.forEach((l) => box.append(para(l)));
          else box.append(para('Questo server non pubblica contatti. Prova sul suo sito o nel suo canale di assistenza.'));
          done(para('Contatti pubblicati dal server ' + BK.serverName + ':'), box, save);
        } else {
          const x = mods.find((y) => y.b.name === to.value);
          const quote = from && from.message ? ` Ha scritto: "${clean(from.message.message).slice(0, 120)}"` : '';
          const line = `Segnalazione su ${nick}: ${WHY.find((w) => w[0] === why.value)[1]}. ${story}${quote}`.slice(0, 400);
          const many = String(n.ircClient.network.supports('STATUSMSG') || '').includes('@');
          // @#canale arriva solo a chi modera; dove non c'e' si scrive a una persona
          const dest = many ? '@' + x.b.name : x.ops[0].nick;
          let whom = many ? `chi modera ${x.b.name}` : `${dest}, che modera ${x.b.name}`;
          let no = 'il server non lo permette';
          let sent = line;
          if (many) {
            n.ircClient.notice(dest, line);
            no = await BK.outcome(n, dest);
          }
          if (no && n.state === 'connected') { // rifiutata (o canale che non la prevede): in privato a chi modera, uno alla volta
            for (const op of x.ops.slice(0, 3)) {
              sent = await BK.brand.sign(n, op.nick, line, 'Segnalazione inviata con');
              n.ircClient.say(op.nick, sent);
              no = await BK.outcome(n, op.nick);
              if (!no) { whom = `${op.nick}, che modera ${x.b.name}`; break; }
            }
          }
          if (no) throw new Error(`${whom}: ${no}`);
          done(para(`Mandata a ${whom}. Il server l'ha accettata.`), para('Hai mandato: ' + sent, 'bk-info'), para('Se nessuno risponde, scrivi in privato a chi ha la @ davanti al nick nella lista del canale.', 'bk-hint'));
        }
        if (block.checked && !BK.isBlocked(nick)) state.$emit('input.raw', '/blocca ' + nick);
      } catch (x) {
        bad.textContent = 'Non mandata: ' + x.message + '.';
        bad.hidden = false;
        go.disabled = false;
        tell();
      }
    };
    d.card.append(form, para('Per contenuti illegali fai la segnalazione anche alla Polizia Postale. Se c\'è un pericolo immediato chiama il 112.', 'bk-hint'));
    why.focus();
  };
  // stesse righe che allega il Kiwi di SimosNap
  function talk(n, nick, from) {
    const list = [state.getBufferByName(n.id, nick), from && from.buffer].filter((b, i, a) => b && a.indexOf(b) === i);
    return list.map((b) => `*** Chat: ${b.name} *** \n` + b.getMessages().filter((m) => m.message && m.nick !== '*').map((m) => `[${new Date(m.time).toLocaleTimeString('it-IT')}] <${m.nick}> ${m.message}`).join('\r\n')).join('\r\n\r\n') || '(nessun messaggio)';
  }
});
