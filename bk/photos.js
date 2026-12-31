// Better Kiwi web - foto rapide: incolla, trascina o scegli una foto e parte subito nella chat aperta.
// SimosNap accetta caricamenti solo dal proprio sito, quindi la foto va su un server gratuito (vedi media.js).
// Lo storico tiene una copia sul dispositivo: se la foto online e' scaduta, si ricarica da sola.
/* global kiwi, BK, KBLC, BKOnce */
kiwi.plugin('better-kiwi-foto', (kiwi) => {
  'use strict';
  const SECRET = KBLC.KEYS.SECRET;
  const MAX = 60;
  const MAX_SIDE = 2048;
  const state = kiwi.state;

  // ---------------------------------------------------------------- storico (IndexedDB, o solo memoria senza "Ricordami")
  const mem = new Map();
  let dbp = null;
  const keep = () => BK.keepsData();
  function db() {
    if (!dbp) {
      dbp = new Promise((resolve, reject) => {
        const r = indexedDB.open('bk-foto', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('foto', { keyPath: 'id' });
        r.onsuccess = () => {
          r.result.onversionchange = () => { r.result.close(); dbp = null; };
          resolve(r.result);
        };
        r.onerror = () => reject(r.error);
      });
    }
    return dbp;
  }
  async function op(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction('foto', mode);
      const q = fn(t.objectStore('foto'));
      t.oncomplete = () => resolve(q && q.result);
      t.onerror = t.onabort = () => reject(t.error);
    });
  }
  async function all() {
    let rows = [];
    if (keep()) {
      try { rows = await op('readonly', (s) => s.getAll()); } catch (e) { rows = []; }
    }
    for (const m of mem.values()) if (!rows.some((r) => r.id === m.id)) rows.push(m);
    return rows.sort((a, b) => b.at - a.at);
  }
  async function put(row) {
    mem.set(row.id, row);
    if (keep()) {
      try {
        await op('readwrite', (s) => s.put(row));
        mem.delete(row.id);
      } catch (e) { /* memoria piena: resta in questa pagina */ }
    }
    for (const old of (await all()).slice(MAX)) await del(old.id);
  }
  async function del(id) {
    mem.delete(id);
    try { await op('readwrite', (s) => s.delete(id)); } catch (e) { /* niente memoria */ }
  }

  // ---------------------------------------------------------------- foto
  // Rimpicciolisce le foto grandi e toglie i dati nascosti del telefono (posizione GPS compresa).
  async function prepare(file) {
    if (file.type === 'image/gif') return file;
    const png = file.type === 'image/png' && file.size < 3e6;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      const g = c.getContext('2d');
      if (!png) {
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
      }
      g.drawImage(bmp, 0, 0, c.width, c.height);
      return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('foto non leggibile'))), png ? 'image/png' : 'image/jpeg', 0.88));
    } catch (e) {
      throw new Error('il browser non riesce a leggere questa foto');
    }
  }
  const dataUrl = (blob) => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });
  async function hash(blob) {
    const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  const hasKey = () => !!((BK.read(SECRET) || {}).imgbbKey || '').trim();

  // Un solo avviso per tutto il client: in basso al centro, sopra il campo di scrittura.
  // stay: resta finche' non lo si tocca fuori; 'carico' in piu' non torna se lo si e' chiuso.
  let toastTimer = null;
  let waved = false; // caricamento in corso, avviso chiuso apposta
  function place(t) {
    t.style.bottom = '';
    const r = t.getBoundingClientRect();
    // se c'e' un riquadro aperto (faccine, foto, tris, Tieni/Scarta) l'avviso gli sta sopra, non davanti
    const tops = Array.from(document.querySelectorAll('.bk-cite-bar, #bk-ask, .bk-want, .bk-pop, #bk-foto, #bk-tris, #bk-find, .bk-save'), (e) => e.getBoundingClientRect())
      .filter((b) => b.height && b.left < r.right && b.right > r.left && b.bottom > r.top).map((b) => b.top);
    const up = Math.min(...tops) - 8;
    if (tops.length && up - r.height > 8) t.style.bottom = window.innerHeight - up + 'px';
  }
  function toast(text, stay, act) {
    let t = document.getElementById('bk-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'bk-toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
      // si chiude toccando in qualunque altro punto; il tocco fa comunque il suo effetto
      const shut = () => { waved = !t.hidden && t.dataset.kind === 'carico'; t.hidden = true; };
      document.addEventListener('pointerdown', (e) => { if (!t.hidden && !t.contains(e.target)) shut(); }, true);
      // il pannello e' una cornice: i tocchi li' dentro qui non arrivano
      window.addEventListener('blur', () => setTimeout(() => { if (!t.hidden && document.activeElement && document.activeElement.tagName === 'IFRAME') shut(); }, 0));
    }
    if (stay !== 'carico') waved = false;
    else if (waved) return;
    t.dataset.kind = stay || '';
    const said = document.createElement('span');
    said.textContent = text;
    t.replaceChildren(said);
    if (act) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = act.label;
      b.onclick = () => { t.hidden = true; act.run(); };
      t.appendChild(b);
    }
    t.hidden = !text;
    if (text) place(t);
    clearTimeout(toastTimer);
    if (!stay) toastTimer = setTimeout(() => { t.hidden = true; }, act ? 3500 : 5000);
  }

  BK.toast = toast;

  function target(what) {
    const b = state.getActiveBuffer();
    if (!b || !(b.isQuery() || b.isChannel())) {
      toast('Apri prima la chat a cui vuoi mandare ' + (what || 'la foto') + '.');
      return null;
    }
    if (b.getNetwork().state !== 'connected') {
      toast('Non sei in linea: riprova appena torna la connessione.');
      return null;
    }
    if (BK.minors.refuse(b)) return null;
    return b;
  }

  BK.target = target;

  // Kiwi mostra subito quello che si manda, anche se poi il server lo respinge. Per foto, audio, file e inviti
  // si aspetta la risposta: al primo rifiuto il link riparte senza https://, al secondo si dice che non e' arrivato.
  const waiting = []; // { b, text, what, at }
  const NO = { 401: 'non è più in linea', 531: '', 477: '', 404: '', 408: '', 716: 'accetta messaggi solo da chi ha autorizzato', 936: '', 937: '' };
  const bare = (t) => t.replace(/https:\/\//, '');
  const sentOf = (w) => w.b.getMessages().slice().reverse().find((m) => m.message === w.text && !BK.msg.idOf(m) && m.time >= w.at - 1000);
  const forget = (w) => { const i = waiting.indexOf(w); if (i >= 0) waiting.splice(i, 1); };
  kiwi.on('bk.msgid', (b, m) => { // il server ha rimandato la copia: consegnato
    const w = waiting.find((x) => x.b === b && x.text === m.message);
    if (w) forget(w);
  });
  for (const code of Object.keys(NO)) {
    kiwi.on('irc.raw.' + code, (cmd, ev, n) => {
      const [, nick, said] = (ev && ev.params) || [];
      const low = (s) => String(s || '').toLowerCase();
      const w = waiting.find((x) => Date.now() - x.at < 15000 && x.b.getNetwork() === n && low(x.b.name) === low(nick));
      if (!w) return;
      ev.handled = true; // niente riga rossa: lo dice il client
      const m = sentOf(w);
      const abuse = /abuse|blackmail|sextortion|blocked website/i.test(said || ''); // sito bloccato per sicurezza: non si ritenta in un altro modo
      if (code !== '401' && code !== '716' && !abuse && BK.brand.plain(bare(w.text)) !== w.text) {
        if (bare(w.text) !== w.text) BK.linksBarred();
        if (BK.brand.plain(w.text) !== w.text) BK.brand.barred();
        w.text = BK.brand.plain(bare(w.text));
        w.at = Date.now();
        if (m) {
          state.$emit('bk.retext', w.b, m, w.text); // client.js lo cambia anche nella chat salvata
          m.message = w.text;
        }
        n.ircClient.say(w.b.name, w.text);
        return;
      }
      forget(w);
      if (m) BK.receipts.failed(w.b, m);
      const links = /\blinks?\b/i.test(said) && !BK.isKnown();
      const why = links ? 'questo server accetta i link solo da chi ha registrato il nick' : NO[code] ? nick + ' ' + NO[code] : 'il server l\'ha respinto: ' + (said || 'non dice perché');
      toast(`${w.what[0].toUpperCase() + w.what.slice(1)} non è arrivat${w.what.startsWith('la ') ? 'a' : 'o'} a ${nick}: ${why}.`, true);
    });
  }

  // 707: SimosNap limita quante chat nuove si aprono in poco tempo e lo stesso testo mandato a piu' persone (m_tgchange, nel loro codice)
  if (BK.home) {
    kiwi.on('irc.raw.707', (cmd, ev, n) => {
      const [, name, said] = (ev && ev.params) || [];
      ev.handled = true;
      const b = state.getBufferByName(n.id, name);
      const same = /^Repeated/i.test(said || '');
      const turn = /Warning (\d+)\/(\d+)/i.exec(said || '');
      const text = 'L\'ultimo messaggio non è arrivato: per SimosNap hai ' + (same ? 'mandato lo stesso testo a troppe persone' : 'scritto in troppe chat nuove') + ' in poco tempo. Aspetta qualche minuto.'
        + (turn ? ` Avviso ${turn[1]} di ${turn[2]}: se continui SimosNap può scollegarti.` : '');
      const w = b && waiting.find((x) => x.b === b);
      if (w) {
        forget(w);
        const m = sentOf(w);
        if (m) BK.receipts.failed(b, m);
      }
      if (b) state.addMessage(b, { time: Date.now(), nick: '', message: text, type: 'error' });
      if (!b || b !== state.getActiveBuffer()) toast(text, true);
    });
  }

  function deliver(b, link, before, what) {
    const url = BKOnce.shorten(link);
    // senza https:// Better Kiwi riconosce i link lo stesso; nei canali chi non e' registrato li manda sempre cosi'
    let text = (before || '') + ((b.isQuery() ? BK.linksNow() : BK.isKnown()) ? url : bare(url));
    if (b.isQuery()) {
      // la connessione puo' essere caduta durante il caricamento: Kiwi lo mostrerebbe come mandato
      if (b.getNetwork().state !== 'connected') throw new Error('non sei in linea, riprova appena torna la connessione');
      const more = BK.brand.line(b.getNetwork(), b.name, BK.brand.kindOf(before), text);
      if (more) text += ' - ' + more;
      waiting.push({ b, text, what: what || 'la foto', at: Date.now() });
      if (waiting.length > 20) waiting.shift();
      b.say(text);
      return true;
    }
    // nei canali i bot possono punire i link: la foto non parte da sola
    const ed = document.querySelector('.kiwi-ircinput-editor');
    if (state.getActiveBuffer() === b && ed) {
      ed.focus();
      document.execCommand('insertText', false, text + ' ');
      toast('Link pronto nel campo di scrittura: premi Invio per mandarlo nel canale.');
    } else toast(what ? 'Hai cambiato chat: ' + what + ' non è partita. Link: ' + text : 'Foto pronta nello storico: torna nel canale e toccala.', !!what);
    return false;
  }
  BK.deliver = deliver;

  let busy = Promise.resolve();
  function queue(fn) {
    const run = busy.then(fn, fn);
    busy = run.catch(() => {});
    return run;
  }

  // chi e' registrato usa SimosNap, quando accetta il nostro sito (vedi simosnap.js)
  async function uploadSimos(b, blob, name, old) {
    const clean = (name || 'foto').replace(/\.[^.]*$/, '').replace(/[^\w.-]+/g, '_').slice(0, 60) + '.' + ((blob.type || 'image/jpeg').split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    const res = await BK.simos.upload(blob, clean);
    BK.simos.say(b, res);
    toast('Foto mandata a ' + b.name + '.');
    const id = (old && old.id) || await hash(blob);
    const was = ((old || (await all()).find((x) => x.id === id) || {}).to || []).filter((x) => x !== b.name);
    await put({ id, blob, name: name || clean, url: res.url, info: res.info, expires: res.info.expires * 1000, at: Date.now(), to: was.concat(b.name).slice(-20) });
    if (box) draw();
  }

  // ImgBB serve solo di riserva, a chi ha gia' salvato la chiave
  async function online(blob, name, life) {
    const onProgress = (n) => toast('Carico la foto\u2026 ' + n + '%', 'carico');
    const { uploadHours } = KBLC.sanitizeSettings(BK.read(KBLC.KEYS.SETTINGS));
    if (life !== 'h') return BK.host.once(blob, { kind: 'image', life, onProgress });
    // link corto e cifrato per tutti: SimosNap respinge quelli diretti di chi non e' registrato
    try { return await BK.host.once(blob, { kind: 'image', life, hours: uploadHours, onProgress }); } catch (e) { /* passo agli altri siti */ }
    try {
      const ext = ((blob.type || 'image/jpeg').split('/')[1] || 'jpg').replace('jpeg', 'jpg');
      return await BK.host.upload(blob, { ext, hours: uploadHours, onProgress });
    } catch (e) {
      if (!hasKey()) throw e;
      const r = await BK.background({ type: 'upload-image', dataUrl: await dataUrl(blob), name: name || 'foto.jpg' });
      if (!r || !r.ok) throw new Error((r && r.error) || 'nessuna risposta');
      return r;
    }
  }

  async function upload(b, blob, name, old) {
    waved = false;
    toast('Carico la foto\u2026', 'carico');
    try {
      const life = BK.life('photo', b);
      if (life === 'h' && BK.simos.on()) return await uploadSimos(b, blob, name, old);
      const r = await online(blob, name, life);
      const id = (old && old.id) || await hash(blob);
      const before = old || (await all()).find((x) => x.id === id);
      const row = { id, blob, name: name || 'foto.jpg', url: r.url, expires: r.expires || 0, at: Date.now(), to: (before && before.to) || [] };
      if (!row.to.includes(b.name)) row.to = row.to.concat(b.name).slice(-20);
      const sent = deliver(b, r.url, life === 'h' ? (BKOnce.parse(r.url) ? 'Foto: ' : '') : `Foto ${BKOnce.LIFE[life].image}: `);
      if (sent) toast('Foto mandata a ' + b.name + (life === 'h' ? '.' : ': si apre una volta sola. Chi la riceve può tenerla o segnalarla.'));
      await put(row);
      if (box) draw();
    } catch (e) {
      toast('Foto non mandata: ' + ((e && e.message) || e));
    }
  }

  function send(files) {
    const list = Array.from(files || []).filter((f) => /^image\//i.test(f.type));
    if (!list.length) {
      if (files && files[0] && BK.askFile) BK.askFile(files[0]);
      if (files && files.length > 1) toast('Video e documenti si mandano uno alla volta: ho preso il primo.');
      return !!(files && files[0]);
    }
    const b = target();
    if (!b) return true;
    closeBox();
    BK.agree().then((yes) => {
      if (!yes) return;
      const left = [list.length > 10 && 'al massimo 10 foto alla volta', list.length < files.length && 'video e documenti si mandano a parte'].filter(Boolean).join('; ');
      if (left) queue(async () => { toast('Alcuni file restano fuori: ' + left + '.', true); await new Promise((r) => { setTimeout(r, 2500); }); });
      for (const f of list.slice(0, 10)) {
        queue(async () => {
          try {
            await upload(b, await prepare(f), f.name);
          } catch (e) {
            toast('Foto non mandata: ' + e.message);
          }
        });
      }
    });
    return true;
  }

  const sendAll = (files) => { const list = Array.from(files || []); return BK.minors.guard(() => send(list)); };
  BK.sendPhotos = sendAll;

  async function resend(row) {
    const b = target();
    if (!b) return;
    closeBox(); // un tocco, un invio
    if (!(await BK.agree())) return;
    if (BK.life('photo', b) === 'h' && (!row.expires || row.expires - Date.now() > 10 * 60000) && (!row.info || BK.isKnown())) {
      let sent = false;
      try { sent = row.info ? (BK.simos.say(b, { url: row.url, info: row.info }), true) : deliver(b, row.url, BKOnce.parse(row.url) ? 'Foto: ' : ''); } catch (e) { toast('Foto non mandata: ' + e.message + '.'); return; }
      if (sent) toast('Foto rimandata a ' + b.name + '.');
      put(Object.assign({}, row, { at: Date.now(), to: row.to.filter((x) => x !== b.name).concat(b.name).slice(-20) })).then(() => box && draw());
    } else queue(() => upload(b, row.blob, row.name, row)); // scaduta online: la ricarico dalla copia
  }

  // ---------------------------------------------------------------- incolla e trascina
  kiwi.on('buffer.paste', (ev) => {
    const files = ev.clipboardData && ev.clipboardData.files;
    if (files && files.length && sendAll(files)) ev.preventDefault();
  });
  const dragsFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  window.addEventListener('dragover', (e) => { if (dragsFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!dragsFiles(e)) return;
    e.preventDefault(); // senza questo il browser aprirebbe la foto al posto della chat
    if (state.networks.length) sendAll(e.dataTransfer.files);
  });

  // ---------------------------------------------------------------- riquadro
  let box = null;
  let urls = [];
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  function closeBox() {
    if (box) box.remove();
    box = null;
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
  }
  BK.closePhotos = closeBox;
  function openBox() {
    if (BK.minors.refuse(state.getActiveBuffer())) return;
    if (BK.closePop) BK.closePop();
    if (!box) {
      box = el('div');
      box.id = 'bk-foto';
      document.body.appendChild(box);
    }
    draw();
  }
  function pick() {
    const i = el('input');
    i.type = 'file';
    i.accept = 'image/*';
    i.multiple = true;
    i.style.display = 'none';
    i.onchange = () => { sendAll(i.files); i.remove(); };
    document.body.appendChild(i);
    i.click();
  }
  async function draw() {
    const mine = box;
    const rows = await all();
    if (!mine || mine !== box) return;
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
    box.textContent = '';
    const head = el('header');
    const x = el('button', 'bk-x', '\u00d7');
    x.type = 'button';
    x.setAttribute('aria-label', 'Chiudi');
    x.onclick = closeBox;
    head.append(el('b', '', 'Foto'), x);
    box.appendChild(head);
    const p = el('button', 'bk-main', 'Scegli una foto');
    p.type = 'button';
    p.onclick = pick;
    box.append(BK.lifePicker('photo', state.getActiveBuffer()), BK.lifeWhere('photo'), BK.lifeWarn(), p);
    box.appendChild(el('p', 'bk-hint', rows.length
      ? 'Tocca una foto per rimandarla alla chat aperta.'
      : 'Puoi anche incollare una foto nel campo di scrittura. Una copia di quelle mandate resta su questo dispositivo, pronta da rimandare.'));
    const grid = el('div', 'bk-grid');
    for (const r of rows) {
      const cell = el('div', 'bk-cell');
      const b = el('button');
      b.type = 'button';
      b.title = r.name + (r.to.length ? '\nmandata a ' + r.to.join(', ') : '');
      b.setAttribute('aria-label', 'Rimanda ' + r.name);
      const img = el('img');
      img.alt = '';
      img.src = URL.createObjectURL(r.blob);
      urls.push(img.src);
      b.appendChild(img);
      b.onclick = () => resend(r);
      const d = el('button', 'bk-x', '\u00d7');
      d.type = 'button';
      d.setAttribute('aria-label', 'Togli ' + r.name + ' dallo storico');
      d.onclick = async () => { await del(r.id); draw(); };
      cell.append(b, d);
      grid.appendChild(cell);
    }
    box.appendChild(grid);
    return undefined;
  }

  const btn = el('a', 'bk-fotobtn');
  btn.title = 'Foto: invio rapido e storico';
  btn.setAttribute('role', 'button');
  btn.appendChild(el('i', 'fa fa-picture-o'));
  btn.onclick = (e) => { e.preventDefault(); if (box) closeBox(); else BK.minors.guard(openBox); };
  kiwi.addUi('input', btn);
});
