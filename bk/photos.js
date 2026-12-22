// Better KiwiIrc web - foto rapide: incolla, trascina o scegli una foto e parte subito nella chat aperta.
// SimosNap accetta caricamenti solo dal proprio sito, quindi la foto va su ImgBB (chiave gratuita).
// Lo storico tiene una copia sul dispositivo: se la foto online e' scaduta, si ricarica da sola.
/* global kiwi, BK, KBLC */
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
    if (file.type === 'image/gif' || (file.type === 'image/png' && file.size < 3e6)) return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0, c.width, c.height);
      return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('foto non leggibile'))), 'image/jpeg', 0.88));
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

  let toastTimer = null;
  function toast(text, stay) {
    let t = document.getElementById('bk-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'bk-toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.textContent = text;
    t.hidden = !text;
    clearTimeout(toastTimer);
    if (!stay) toastTimer = setTimeout(() => { t.hidden = true; }, 5000);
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
    return b;
  }

  BK.target = target;

  function deliver(b, url, before, what) {
    // chi non e' registrato non puo' mandare link: senza https:// passa, e Better KiwiIrc lo riconosce lo stesso
    const text = (before || '') + (BK.isKnown() ? url : url.replace(/^https:\/\//, ''));
    if (b.isQuery()) {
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

  async function upload(b, blob, name, old) {
    toast('Carico la foto\u2026', true);
    try {
      if (BK.simos.on()) return await uploadSimos(b, blob, name, old);
      if (!hasKey()) throw new Error('per SimosNap serve un nick riconosciuto, altrimenti una chiave ImgBB');
      const r = await BK.background({ type: 'upload-image', dataUrl: await dataUrl(blob), name: name || 'foto.jpg' });
      if (!r || !r.ok) throw new Error((r && r.error) || 'nessuna risposta');
      const id = (old && old.id) || await hash(blob);
      const before = old || (await all()).find((x) => x.id === id);
      const row = { id, blob, name: name || 'foto.jpg', url: r.url, expires: r.expires || 0, at: Date.now(), to: (before && before.to) || [] };
      if (!row.to.includes(b.name)) row.to = row.to.concat(b.name).slice(-20);
      const sent = deliver(b, r.url);
      if (sent) toast('Foto mandata a ' + b.name + '.');
      await put(row);
      if (box) draw();
    } catch (e) {
      toast('Foto non mandata: ' + ((e && e.message) || e));
    }
  }

  function send(files) {
    const list = Array.from(files || []).filter((f) => /^image\//i.test(f.type));
    if (!list.length) return false;
    const b = target();
    if (!b) return true;
    if (!hasKey() && !BK.simos.on()) {
      waiting = list;
      openBox();
      return true;
    }
    for (const f of list.slice(0, 10)) {
      queue(async () => {
        try {
          await upload(b, await prepare(f), f.name);
        } catch (e) {
          toast('Foto non mandata: ' + e.message);
        }
      });
    }
    return true;
  }

  function resend(row) {
    const b = target();
    if (!b) return;
    if ((!row.expires || row.expires - Date.now() > 10 * 60000) && (!row.info || BK.isKnown())) {
      const sent = row.info ? (BK.simos.say(b, { url: row.url, info: row.info }), true) : deliver(b, row.url);
      if (sent) toast('Foto rimandata a ' + b.name + '.');
      put(Object.assign({}, row, { at: Date.now(), to: row.to.filter((x) => x !== b.name).concat(b.name).slice(-20) })).then(() => box && draw());
    } else queue(() => upload(b, row.blob, row.name, row)); // scaduta online: la ricarico dalla copia
  }

  // ---------------------------------------------------------------- incolla e trascina
  kiwi.on('buffer.paste', (ev) => {
    const files = ev.clipboardData && ev.clipboardData.files;
    if (files && files.length && send(files)) ev.preventDefault();
  });
  const dragsFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  window.addEventListener('dragover', (e) => { if (dragsFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!dragsFiles(e)) return;
    e.preventDefault(); // senza questo il browser aprirebbe la foto al posto della chat
    if (state.networks.length) send(e.dataTransfer.files);
  });

  // ---------------------------------------------------------------- riquadro
  let box = null;
  let waiting = null;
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
    waiting = null;
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
  }
  BK.closePhotos = closeBox;
  function openBox() {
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
    i.onchange = () => { send(i.files); i.remove(); };
    document.body.appendChild(i);
    i.click();
  }
  function keyForm() {
    const f = el('form', 'bk-key');
    f.appendChild(el('p', '', 'Per mandare foto serve una chiave gratuita di ImgBB, il sito che le ospita. Si fa una volta sola:'));
    const ol = el('ol');
    const li = el('li', '', 'apri ');
    const a = el('a', '', 'api.imgbb.com');
    a.href = 'https://api.imgbb.com/';
    a.target = '_blank';
    a.rel = 'noopener';
    li.append(a, ' e accedi o registrati;');
    ol.append(li, el('li', '', 'premi "Get API key" e copia il codice;'), el('li', '', 'incollalo qui.'));
    const input = el('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Chiave ImgBB');
    const ok = el('button', 'bk-main', waiting ? 'Salva e manda la foto' : 'Salva la chiave');
    f.append(ol, input, ok);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const key = input.value.trim();
      if (!/^[A-Za-z0-9]{16,64}$/.test(key)) return toast('Questa non sembra una chiave di ImgBB: ricopiala per intero.');
      await BK.storage.local.set({ [SECRET]: Object.assign({}, BK.read(SECRET) || {}, { imgbbKey: key }) });
      const files = waiting;
      waiting = null;
      if (files) send(files);
      draw();
    };
    return f;
  }
  async function draw() {
    const mine = box;
    const rows = await all();
    if (!mine || mine !== box) return;
    const typed = box.querySelector('.bk-key input');
    if (typed && typed.value && !hasKey()) return; // non cancellare quello che si sta scrivendo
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
    if (!hasKey() && !BK.simos.on()) return box.appendChild(keyForm());
    const p = el('button', 'bk-main', 'Scegli una foto');
    p.type = 'button';
    p.onclick = pick;
    box.appendChild(p);
    box.appendChild(el('p', 'bk-hint', rows.length
      ? 'Tocca una foto per rimandarla alla chat aperta.'
      : 'Puoi anche incollare una foto nel campo di scrittura. Quelle mandate restano qui, pronte da rimandare.'));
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
  btn.onclick = (e) => { e.preventDefault(); if (box) closeBox(); else openBox(); };
  kiwi.addUi('input', btn);
});
