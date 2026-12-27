// Better Kiwi web - responsabilita' e tutela: durata scelta da chi invia, avviso chiaro,
// segnalazione di contenuti illegali senza conservare il file.
/* global kiwi, BK, KBLC, BKOnce */
kiwi.plugin('better-kiwi-tutela', (kiwi) => {
  'use strict';
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = (cls, text, run) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = run; return b; };

  function dialog(title, onClose) {
    const back = document.activeElement;
    const modal = el('div', 'bk-modal bk-over');
    const card = el('div', 'bk-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', title);
    const head = el('header');
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const close = (quiet) => {
      modal.remove();
      document.removeEventListener('keydown', esc, true);
      if (back && back.focus) back.focus();
      if (quiet !== true && onClose) onClose();
    };
    const x = button('bk-x', '\u00d7', () => close());
    x.setAttribute('aria-label', 'Chiudi');
    head.append(el('h1', '', title), x);
    card.append(head);
    modal.append(card);
    document.addEventListener('keydown', esc, true);
    document.body.append(modal);
    return { card, close };
  }

  BK.dialog = dialog;

  // ================================================================ durata
  const LIFE = 'life_v1';
  const hours = () => { const h = KBLC.sanitizeSettings(BK.read(KBLC.KEYS.SETTINGS)).uploadHours; return h ? (h === 1 ? '1 ora' : h + ' ore') : 'Sempre'; };
  const OPTIONS = {
    photo: () => [
      ['u', 'Una visualizzazione', 'Si apre una volta sola, poi viene cancellata dal sito.'],
      ['s', '10 secondi', 'Si apre una volta sola e sparisce dopo 10 secondi.'],
      ['m', '1 minuto', 'Si apre una volta sola e sparisce dopo 1 minuto.'],
      ['h', hours(), hours() === 'Sempre' ? 'Resta visibile finché non la cancelli.' : `Si può rivedere per ${hours()}.`],
    ],
    audio: () => [
      ['u', 'Un ascolto', 'Si ascolta una volta sola, poi viene cancellato dal sito.'],
      ['h', '2 ore', 'Si può riascoltare per 2 ore.'],
    ],
    file: () => [
      ['2', '2 ore', 'Si può scaricare per 2 ore.'],
      ['48', '2 giorni', 'Si può scaricare per 2 giorni.'],
    ],
  };
  const FIRST = { photo: 'u', audio: 'u', file: '48' };
  function life(what, buffer) {
    if (what !== 'file' && buffer && !buffer.isQuery()) return 'h'; // in un canale la vedrebbe solo chi arriva per primo
    const v = (BK.read(LIFE) || {})[what];
    return OPTIONS[what]().some((o) => o[0] === v) ? v : FIRST[what];
  }
  function lifePicker(what, buffer) {
    const box = el('fieldset', 'bk-life');
    box.append(el('legend', '', 'Quanto dura'));
    if (what !== 'file' && buffer && !buffer.isQuery()) {
      box.append(el('p', 'bk-hint', `Nei canali vale "${OPTIONS[what]().pop()[1]}". Le altre durate sono per le chat private.`));
      return box;
    }
    const hint = el('p', 'bk-hint');
    const now = life(what);
    const row = el('div');
    for (const [id, name, info] of OPTIONS[what]()) {
      const label = el('label');
      const r = el('input');
      r.type = 'radio';
      r.name = 'bk-life-' + what;
      r.value = id;
      r.checked = id === now;
      if (r.checked) hint.textContent = info;
      r.onchange = () => {
        BK.write(LIFE, Object.assign({}, BK.read(LIFE), { [what]: id }));
        hint.textContent = info;
      };
      label.append(r, el('span', '', name));
      row.append(label);
    }
    box.append(row, hint);
    return box;
  }
  BK.life = life;
  BK.lifePicker = lifePicker;
  // dove finisce il file: detto prima di mandarlo
  BK.lifeWhere = (what) => el('p', 'bk-hint', `Dove va: su ${BKOnce.HOST}, un sito gratuito esterno. È cifrato e si apre da una nostra pagina, che non conserva copie. ${what === 'file' ? '' : 'Per le durate brevi, se il sito è fermo te ne propongo uno di riserva. '}${what === 'file' ? 'Chi ha il link può scaricarlo' : `Con "${OPTIONS[what]().pop()[1]}" può vederlo chiunque abbia il link`}; se il sito è fermo passa da un altro, non cifrato.`);
  BK.lifeWarn = () => el('p', 'bk-warn', BKOnce.WARN);

  // ================================================================ avviso prima del primo invio
  const AGREED = 'avviso_v1';
  let asking = null;
  BK.agree = () => {
    if (BK.read(AGREED)) return Promise.resolve(true);
    if (asking) return asking;
    asking = new Promise((resolve) => {
      const done = (v) => { asking = null; resolve(v); };
      const d = dialog('Prima di mandare', () => done(false));
      const list = el('ul', 'bk-list');
      list.append(
        el('li', '', 'Chi riceve può tenere foto, audio e file, anche quelli a una visualizzazione. Può anche fotografare lo schermo o cercare la foto sul web.'),
        el('li', '', 'Chi riceve può segnalarli alla polizia con nick, data, ora e testo della chat.'),
        el('li', '', 'Rispondi di ciò che invii, anche in anonimato.'),
      );
      const yes = button('bk-go', 'Ho capito, manda', () => { BK.write(AGREED, Date.now()); d.close(true); done(true); });
      d.card.append(el('p', '', 'Una visualizzazione non vuol dire senza traccia.'), list, yes, button('bk-plain', 'Non mandare', () => d.close()));
      yes.focus();
    });
    return asking;
  };

  // Il sito dei file cifrati e' fermo: si puo' usare la riserva, che pero' vede il file. Si chiede una volta per
  // sessione; dopo il primo si' resta solo un avviso breve. Chi aspetta viene richiesto al prossimo invio.
  const PLAIN = 'bk:non-cifrato';
  let offering = null;
  BK.agreePlain = (kind) => {
    const audio = kind === 'audio';
    let said = false;
    try { said = !!sessionStorage.getItem(PLAIN); } catch (e) { /* niente memoria: si chiede ogni volta */ }
    if (said) {
      BK.toast(`${BKOnce.HOST} è ancora fermo: uso ${BKOnce.PLAIN}, non cifrato.`);
      return Promise.resolve(true);
    }
    if (offering) return offering;
    offering = new Promise((resolve) => {
      const done = (v) => { offering = null; resolve(v); };
      const d = dialog('Il sito cifrato non risponde', () => done(false));
      const list = el('ul', 'bk-list');
      list.append(
        el('li', '', `${audio ? 'L\'audio' : 'La foto'} non sarebbe cifrat${audio ? 'o' : 'a'}: chi gestisce ${BKOnce.PLAIN} potrebbe veder${audio ? 'lo' : 'la'}.`),
        el('li', '', 'La durata resta quella scelta: dopo l\'apertura chiediamo al sito di cancellare il file. Non possiamo verificare se ne tiene copie.'),
        el('li', '', 'Se il contenuto è intimo o riconoscibile, meglio aspettare.'),
      );
      const yes = button('bk-go', 'Manda non cifrat' + (audio ? 'o' : 'a'), () => { try { sessionStorage.setItem(PLAIN, '1'); } catch (e) { /* niente memoria */ } d.close(true); done(true); });
      const no = button('bk-second', 'Aspetta, non mandare', () => d.close());
      d.card.append(el('p', '', `${BKOnce.HOST} ora è fermo. Posso usare un sito gratuito di riserva, con questi limiti:`), list, yes, no,
        el('p', 'bk-hint', 'Se scegli di mandare, per questa sessione non te lo chiedo più.'));
      no.style.cssText = 'width:100%;min-height:44px;margin:8px 0 10px';
      no.focus();
    });
    return offering;
  };

  // ================================================================ foto vera o presa dal web?
  // Solo ricerca della stessa immagine. Niente riconoscimento dei volti: darebbe nome e profili di una persona
  // che in questa chat ha scelto l'anonimato. Le foto mandate da Better Kiwi sono cifrate e un motore non puo' leggerle
  // dal loro indirizzo: chi le riceve le ha gia' in chiaro, quindi e' il suo browser a consegnarne una copia, solo al tocco.
  const BYURL = 'https://lens.google.com/uploadbyurl?url=';
  const LENS = 'https://lens.google.com/v3/upload';
  // copia ridotta e senza dati nascosti (luogo, telefono): per il confronto basta e avanza
  async function light(blob, type) {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; // il jpeg non ha trasparenze
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    return new Promise((ok, no) => { c.toBlob((b) => (b ? ok(b) : no(new Error('foto'))), type || 'image/jpeg', 0.88); });
  }
  function hand(blob) { // un modulo in una scheda nuova: una fetch verso Google sarebbe rifiutata dal browser
    const f = el('form');
    f.method = 'post';
    f.enctype = 'multipart/form-data';
    f.action = LENS;
    f.target = '_blank';
    f.rel = 'noopener noreferrer';
    f.hidden = true;
    const i = el('input');
    i.type = 'file';
    i.name = 'encoded_image';
    const t = new DataTransfer();
    t.items.add(new File([blob], 'foto.jpg', { type: 'image/jpeg' }));
    i.files = t.files;
    f.append(i);
    document.body.append(f);
    f.submit();
    setTimeout(() => f.remove(), 1000);
  }
  // Fatta con l'intelligenza artificiale? La chiave di Sightengine in una pagina pubblica la leggerebbe chiunque, e il
  // piano gratuito basterebbe a poche persone: la foto finisce negli appunti e la si incolla sul loro sito.
  const AI = 'https://sightengine.com/riconoscere-immagini-ia';
  function askAi(card, get) {
    if (!(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem)) return;
    const go = button('bk-enter', 'Controlla se è fatta con l\'IA');
    const say = el('p', 'bk-hint');
    say.setAttribute('role', 'status');
    go.onclick = async () => {
      go.disabled = true;
      go.textContent = 'Copio la foto…';
      say.textContent = '';
      let lost = false; // la foto non si legge: diverso da "il browser non lascia copiare"
      // gli appunti dei browser accettano solo png; dando loro la promessa il tocco vale anche se la foto deve ancora arrivare
      const png = Promise.resolve().then(get).then((b) => light(b, 'image/png')).catch((e) => { lost = true; throw e; });
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      } catch (e) {
        go.disabled = false;
        go.textContent = 'Controlla se è fatta con l\'IA';
        say.textContent = lost ? 'La foto non si lascia copiare: riprova tra poco.' : 'Il browser non lascia copiare la foto.';
        return;
      }
      const a = link(AI, 'Apri Sightengine e incolla');
      a.className = 'bk-enter';
      go.replaceWith(a);
      a.focus();
      say.textContent = 'Foto copiata. Sulla pagina che si apre tocca "Incolla dagli appunti". Se il browser chiede il permesso, consenti.';
    };
    card.append(go, say);
  }
  // Le foto di SimosNap si possono mostrare ma non leggere da un altro sito: per copiarle, e solo al tocco, passano da
  // cors.dev come le pagine ImgBB. Il loro indirizzo e' gia' pubblico.
  const VIA = 'https://proxy.cors.dev/?url=';
  // Chi blocca le gif vuole sapere se una foto di SimosNap e' animata: senza quel blocco non la si manda a nessuno.
  BK.readable = (url) => (KBLC.mediaUrl(url) && KBLC.sanitizeSettings(BK.read(KBLC.KEYS.SETTINGS)).blockExts.includes('gif') ? VIA + encodeURIComponent(url) : url);
  // cors.dev risponde con 6 MiB al massimo e accetta le richieste a intervalli (cors.dev/docs, letto il 25/12/2026):
  // i file piu' grandi si leggono a parti, una dopo l'altra.
  const PART = 5e6;
  const TOP = 100e6;
  async function borrow(url, onProgress) {
    const parts = [];
    let have = 0;
    let all = 0;
    let type = '';
    do {
      const r = await fetch(VIA + encodeURIComponent(url), { headers: { Range: `bytes=${have}-${have + PART - 1}` }, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30000) });
      if (r.status === 404 || r.status === 410) throw new Error('non è più disponibile');
      if (!r.ok) throw new Error('il sito non la lascia copiare');
      const part = await r.blob();
      const m = r.status === 206 && /^bytes (\d+)-\d+\/(\d+)$/.exec(r.headers.get('content-range') || '');
      type = type || part.type;
      if (!m) { if (have) throw new Error('il sito non la lascia copiare'); return part; } // tutto in una volta
      all = Number(m[2]);
      if (Number(m[1]) !== have || !part.size || all > TOP) throw new Error('il sito non la lascia copiare');
      parts.push(part);
      have += part.size;
      if (onProgress) onProgress(Math.min(1, have / all));
    } while (have < all);
    return new Blob(parts, { type });
  }
  BK.borrow = borrow;
  // url: indirizzo pubblico della foto (niente per quelle cifrate); blob: il suo contenuto, se il browser puo' leggerlo
  BK.verify = (url, blob) => {
    const d = dialog('Controlla questa foto');
    d.card.append(el('p', '', 'Se la stessa foto è già su altri siti, forse non è di chi te l\'ha mandata.'));
    if (!url) {
      const go = button('bk-enter', 'Preparo la foto…');
      go.disabled = true;
      // pronta prima del tocco: Safari apre la scheda nuova solo se il modulo parte subito
      light(blob).then((b) => { go.disabled = false; go.textContent = 'Cerca con Google Lens'; go.onclick = () => hand(b); }, () => { go.textContent = 'Il browser non riesce a leggere questa foto'; });
      d.card.append(go);
    } else {
      const a = link(BYURL + encodeURIComponent(url), 'Cerca con Google Lens');
      a.className = 'bk-enter';
      d.card.append(a);
    }
    askAi(d.card, () => blob || borrow(url));
    const list = el('ul', 'bk-list');
    list.append(
      el('li', '', 'Quando tocchi Google Lens, una copia della foto va a Google. Non farlo con foto intime.'),
      el('li', '', 'Se non trovi nulla non vuol dire che sia autentica: può essere ritagliata, privata o creata al computer.'),
      el('li', '', 'Il controllo dell\'IA lo fa Sightengine e può sbagliare. Dopo qualche prova chiede un account gratuito, che vale per 50 foto al giorno.'),
      el('li', '', 'La prova migliore è chiedere una foto con un gesto scelto da te, o una breve videochiamata.'),
    );
    d.card.append(list);
  };

  // ================================================================ segnalazione
  const KINDS = [
    ['minori', 'Nudità o sesso con possibili minori'],
    ['animali', 'Sesso con animali o crudeltà'],
    ['intime', 'Foto intime diffuse senza consenso'],
    ['minacce', 'Minacce, ricatti o molestie'],
    ['altro', 'Altro contenuto illegale'],
  ];
  const when = (t) => `${new Date(t).toLocaleString('it-IT')} (UTC ${new Date(t).toISOString().slice(0, 19).replace('T', ' ')})`;
  const link = (href, text) => { const a = el('a', '', text); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };

  async function build(ctx, kind) {
    const hash = ctx.item.once ? await BKOnce.locate(ctx.item.once).catch(() => '') : '';
    const { message, buffer, item, info } = ctx;
    const nick = message.nick;
    const n = buffer.getNetwork();
    const who = await BK.page.findHost(n, nick) || { ident: '', host: '' };
    const whois = await BK.page.whoisReport(nick);
    const out = [
      'SEGNALAZIONE DI CONTENUTO ILLEGALE - chat IRC ' + BK.serverName,
      '======================================================',
      'Il file segnalato NON è allegato e non è stato salvato da Better Kiwi con questa segnalazione.',
      '',
      `Motivo indicato: ${kind}`,
      `Inviato da: ${nick}`,
      `Ident e host (identificativo ${BK.serverName}): ${who.ident || '?'}@${who.host || '?'}`,
      `Dove: ${buffer.isQuery() ? 'chat privata' : 'canale ' + buffer.name}`,
      `Ricevuto: ${when(Number(message.time) || Date.now())}`,
      `Segnalazione preparata: ${when(Date.now())}`,
      `Nick di chi segnala: ${n.nick}`,
      '',
      'FILE',
      '----',
      `Messaggio: ${message.message}`,
      `Link: ${item.url}`,
    ];
    if (item.once) {
      const coded = item.once.plain ? '' : ' cifrato';
      out.push(
        hash ? `Indirizzo del file${coded}: ${BKOnce.fileUrl(hash, item.once)}` : `Il file non risulta più su ${BKOnce.hostOf(item.once)}.`,
        `Impronta SHA-256 del file${coded}: ${hash || 'non disponibile'}`,
        item.once.life === 'h' ? 'Il file ha una durata: dopo, il sito non lo mostra più.' : 'Attenzione: aprire il link dal browser cancella il file dal sito dopo la visione.',
        item.once.plain ? 'Il file non è cifrato: per vederlo senza cancellarlo si scarica dall\'indirizzo qui sopra.' : `Per decifrare senza cancellare: scaricare dall'indirizzo qui sopra; AES-256-GCM, IV di 12 byte a zero, chiave = SHA-256 del testo "bk-chiave:${item.once.code}"; il primo byte dice quanto è lungo il tipo, che precede il file.`,
      );
    } else if (/\/[0-9a-f]{64}\./.test(item.src || '')) out.push(`Impronta SHA-256 del file: ${/\/([0-9a-f]{64})\./.exec(item.src)[1]}`);
    if (info) out.push(`Contenuto visto: ${info.type}, ${info.size} byte, impronta SHA-256 ${info.hash}`);
    out.push('Chi l\'ha inviato può cancellarlo, e il sito può toglierlo in qualsiasi momento.', '');
    if (!buffer.isQuery()) {
      out.push(`ULTIMI MESSAGGI DEL CANALE ${buffer.name}`, '-----------------------------');
      for (const m of buffer.getMessages().slice(-50)) if (m.nick && ['privmsg', 'action'].includes(m.type)) out.push(`[${when(Number(m.time))}] <${m.nick}> ${m.message}`);
      out.push('');
    } else out.push(BK.page.transcriptOf(n, nick, who, 'export'), '');
    out.push(whois, '');
    return out.join('\n');
  }

  // ctx: { message, buffer, item, info, hide(), sound(): salva l'audio ricevuto, se c'e' }
  BK.report = (ctx) => {
    if (ctx.hide) ctx.hide();
    const nick = ctx.message.nick;
    const d = dialog('Segnala ' + nick);
    const body = el('div');
    d.card.append(body);
    body.append(el('p', '', 'Il file non viene salvato. Che cosa mostra?'));
    for (const [id, name] of KINDS) body.append(button('bk-plain', name, () => step(id, name)));

    async function step(id, name) {
      body.textContent = '';
      body.append(el('p', 'bk-info', 'Raccolgo nick, WHOIS, data e testo della chat\u2026'));
      let text;
      try {
        text = await build(ctx, name);
      } catch (e) {
        body.textContent = '';
        body.append(el('p', 'bk-bad', 'Non riesco a preparare la segnalazione: ' + e.message + '.'), button('bk-go', 'Riprova', () => step(id, name)));
        return;
      }
      const t = new Date();
      const p = (x) => String(x).padStart(2, '0');
      const file = `segnalazione_${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}_${p(t.getHours())}-${p(t.getMinutes())}_${nick.replace(/[^\w-]/g, '_')}.txt`;
      const blob = new Blob(['\ufeff' + text], { type: 'text/plain' });
      body.textContent = '';
      const save = button('bk-go', 'Salva la segnalazione', async () => {
        if (await BK.saveBlob(blob, file) !== false) save.textContent = 'Salvata. Salva di nuovo';
      });
      const steps = el('ol', 'bk-list');
      const one = el('li');
      one.append('Salva il testo qui sopra. Non contiene il file.');
      const two = el('li');
      two.append('Fai subito la segnalazione alla ', link('https://www.commissariatodips.it/segnalazioni/index.html', 'Polizia Postale'), ': chi ha inviato il file può ancora cancellarlo.');
      const three = el('li');
      three.append(id === 'minacce' ? 'Se c\'è un pericolo immediato chiama il 112.' : 'Non inoltrare il file a nessuno e non farne copie, nemmeno per mostrarlo.');
      steps.append(one, two, three);
      if (id === 'minori') {
        const li = el('li');
        li.append('Se un minore è in pericolo adesso chiama il 112.');
        steps.append(li);
      }
      body.append(save);
      // minacce e ricatti a voce: qui la copia e' la prova. Per gli altri motivi (minori, foto intime) tenerne una puo' essere un reato
      if (id === 'minacce' && ctx.sound) {
        const sound = button('bk-plain', 'Salva anche l\'audio, come prova', async () => {
          try { if (await ctx.sound() !== false) sound.textContent = 'Audio salvato'; } catch (e) { BK.toast('Non salvato: ' + e.message + '.'); }
        });
        body.append(sound);
      }
      body.append(steps);
      if (!BK.isBlocked(nick)) {
        const block = button('bk-plain', 'Blocca ' + nick, async () => {
          block.disabled = true;
          await BK.page.blockTarget(ctx.buffer.getNetwork(), nick, { kind: 'molestia', reason: 'contenuto illegale segnalato' });
          block.textContent = nick + ': richiesta di blocco inviata';
        });
        body.append(block);
      }
      save.focus();
    }
  };
});
