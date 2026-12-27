// Better Kiwi web - link corti: foto e audio a tempo (una visualizzazione, 10 secondi, 1 minuto) e, a ore, anche video,
// PDF e TXT. Da qui passano pure gli inviti a videochiamate, Telegram e Teams: SimosNap respinge i link diretti.
// Il file viene cifrato qui prima di partire (AES-GCM). La chiave sta solo nel link, dopo il #,
// e non arriva mai al sito che ospita il file. Dallo stesso segreto nasce il permesso di cancellarlo,
// cosi' lo cancella chi lo apre, anche se chi l'ha mandato e' uscito.
// Usato dalla chat (media.js) e dalla pagina v/ per chi ha un altro programma.
(function () {
  'use strict';
  const HOST = 'nostr.download'; // l'unico provato che accetta file cifrati (gli altri li rifiutano)
  // Riserva per le durate brevi, solo col consenso di chi manda: accetta soltanto foto e audio leggibili, quindi
  // NON cifrati. Il resto e' uguale: il codice trova il file e permette di cancellarlo. Nel link la lettera e' maiuscola.
  const PLAIN = 'cdn.nostrcheck.me';
  const hostOf = (it) => (it.plain ? PLAIN : HOST);
  const VIEW = 'https://betterkiwi.it/v/';
  const SITES = ['betterkiwi.it', 'betterkiwiirc.github.io', new URL(VIEW).host, location.host]; // valgono i link vecchi e nuovi
  const STORE = 'bk:once_v1';
  const LOOK = 5 * 60; // "una visualizzazione" lasciata aperta si chiude da sola
  const DECIDE = 2 * 60; // tempo per tenere o segnalare dopo la scadenza
  const LIFE = { // h = a ore, si puo' rivedere
    h: { secs: 0, image: '', audio: '' },
    u: { secs: 0, image: 'a una visualizzazione', audio: 'a un ascolto' },
    s: { secs: 10, image: 'da 10 secondi' },
    m: { secs: 60, image: 'da 1 minuto' },
  };
  const WARN = 'Una visualizzazione non vuol dire senza traccia. Chi riceve può salvare, cercare sul web o segnalare ciò che mandi, per tutelarsi. Rispondi di ciò che invii, anche in anonimato.';

  const hex = (u) => Array.from(new Uint8Array(u), (b) => b.toString(16).padStart(2, '0')).join('');
  const bytes = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16));
  const text = (s) => new TextEncoder().encode(s);
  const sha = async (data) => hex(await crypto.subtle.digest('SHA-256', data));

  // un sito fermo a meta' risposta non deve lasciare "Carico…" per sempre
  const SLOW = { image: 60000, audio: 60000, video: 180000, file: 180000 };
  const patience = (ms) => (AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);
  const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const stuck = (e) => new Error(/Timeout|Abort/.test(e.name) ? 'il sito è troppo lento, riprova' : 'il sito non è raggiungibile, riprova');

  // permesso firmato, come chiedono i server Blossom
  async function permit(what, hash, key) {
    const { schnorr } = await import(new URL('bk/lib/secp256k1.js', document.baseURI).href);
    const pubkey = hex(schnorr.getPublicKey(bytes(key)));
    const at = Math.floor(Date.now() / 1000) - 30; // orologi un po' avanti
    const tags = [['t', what]].concat(hash ? [['x', hash]] : [], [['expiration', String(at + 900)]]);
    const id = await sha(text(JSON.stringify([0, pubkey, at, 24242, tags, 'file'])));
    const sig = hex(await schnorr.signAsync(bytes(id), bytes(key)));
    return 'Nostr ' + btoa(JSON.stringify({ id, pubkey, created_at: at, kind: 24242, tags, content: 'file', sig }));
  }

  // ---------------------------------------------------------------- cifra e link
  // Il link ha una lettera (tipo e durata) e un codice di 16 caratteri. Dal codice nascono la chiave per
  // decifrare e quella usa e getta con cui il file e' stato caricato: il sito dice quale file le appartiene,
  // cosi' il link resta corto.
  const TYPES = { u: ['image', 'u'], s: ['image', 's'], m: ['image', 'm'], h: ['image', 'h'], a: ['audio', 'u'], b: ['audio', 'h'], v: ['video', 'h'], f: ['file', 'h'] };
  const GOOD = {
    image: /^image\/(?:jpeg|png|webp|gif|avif)$/, audio: /^audio\/[\w.+-]+$/, video: /^video\/(?:mp4|webm|quicktime)$/, file: /^(?:application\/pdf|text\/plain)$/,
  };
  const extOf = (type) => ({ 'image/jpeg': 'jpg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'video/quicktime': 'mov', 'text/plain': 'txt' }[type] || type.split('/')[1]);
  // inviti: una lettera per il sito e solo la parte che cambia. I siti sono questi e basta: la pagina non rimanda altrove
  const PATH = /^[\w\-./?=&%~+]{1,400}$/;
  const DOORS = {
    j: { site: 'https://meet.ffmuc.net/bk-', tail: '#config.p2p.enabled=false', good: /^[0-9a-z]{16,24}$/, app: '' },
    y: { site: 'https://sylaps.com/', good: PATH, app: '' },
    t: { site: 'https://t.me/', good: /^\+?[\w-]{4,60}$/, app: 'Telegram' },
    l: { site: 'https://teams.live.com/', good: PATH, app: 'Teams' },
    w: { site: 'https://teams.microsoft.com/', good: PATH, app: 'Teams' },
  };
  function shorten(url) {
    const full = url.replace(/^https:\/\/www\.sylaps\.com\//i, 'https://sylaps.com/');
    for (const [k, d] of Object.entries(DOORS)) {
      const tail = d.tail || '';
      if (!full.startsWith(d.site) || !full.endsWith(tail)) continue;
      const rest = full.slice(d.site.length, full.length - tail.length);
      if (d.good.test(rest)) return `${VIEW}#${k}/${rest}`;
    }
    return url;
  }
  // { url, app } se il link corto e' un invito
  function door(url) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    const m = SITES.includes(u.host) && u.pathname.endsWith('/v/') && /^#([a-z])\/(.+)$/.exec(u.hash);
    const d = m && DOORS[m[1]];
    return d && d.good.test(m[2]) ? { url: d.site + m[2] + (d.tail || ''), app: d.app } : null;
  }
  const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  function newCode() {
    let c = '';
    while (c.length < 16) for (const n of crypto.getRandomValues(new Uint8Array(24))) if (n < 248 && c.length < 16) c += ABC[n % 62];
    return c;
  }
  const aes = async (code, use) => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', text('bk-chiave:' + code)), 'AES-GCM', false, [use]);
  const ownKey = (code) => sha(text('bk-cancella:' + code));
  const IV = new Uint8Array(12); // ogni file ha la sua chiave, mai riusata
  async function seal(blob, kind, life, spare) {
    const code = newCode();
    if (spare) {
      // qualche byte a caso in coda (foto e audio li ignorano): lo stesso file mandato due volte resta due file distinti
      const body = new Blob([blob, crypto.getRandomValues(new Uint8Array(16))], { type: (blob.type || '').split(';')[0] });
      const up = Object.keys(TYPES).find((k) => TYPES[k][0] === kind && TYPES[k][1] === life).toUpperCase();
      return { host: PLAIN, hash: await sha(await body.arrayBuffer()), key: await ownKey(code), body, url: `${VIEW}#${up}${code}` };
    }
    const type = text((blob.type || '').split(';')[0].slice(0, 100));
    const plain = new Uint8Array(await new Blob([new Uint8Array([type.length]), type, blob]).arrayBuffer());
    const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: IV }, await aes(code, 'encrypt'), plain);
    const letter = Object.keys(TYPES).find((k) => TYPES[k][0] === kind && TYPES[k][1] === life);
    return { host: HOST, hash: await sha(body), key: await ownKey(code), body: new Blob([body], { type: 'application/octet-stream' }), url: `${VIEW}#${letter}${code}` };
  }
  function parse(url) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    if (!SITES.includes(u.host) || !u.pathname.endsWith('/v/')) return null;
    const m = /^#([usmhabvfUSMA])([A-Za-z0-9]{16})$/.exec(u.hash);
    if (!m) return null;
    const [kind, life] = TYPES[m[1].toLowerCase()];
    return { kind, life, code: m[2], url: u.href, plain: m[1] < 'a' };
  }
  const GONE = 'non c\'è più: è già stata aperta, cancellata o è scaduta';
  // chiede al sito quale file corrisponde al codice; '' se non c'e' piu'
  const found = new Map();
  async function locate(it) {
    if (found.has(it.code)) return found.get(it.code);
    const key = await ownKey(it.code);
    const { schnorr } = await import(new URL('bk/lib/secp256k1.js', document.baseURI).href);
    let r;
    try {
      r = await fetch(`https://${hostOf(it)}/list/${hex(schnorr.getPublicKey(bytes(key)))}`, { headers: { Authorization: await permit('list', '', key) }, credentials: 'omit', cache: 'no-store', signal: patience(20000) });
    } catch (e) { throw stuck(e); }
    if (r.status === 404) return '';
    if (!r.ok) throw new Error('il sito ha risposto ' + r.status);
    const f = (await r.json().catch((e) => { throw stuck(e); }))[0];
    if (!f || !/^[0-9a-f]{64}$/.test(f.sha256)) return '';
    found.set(it.code, f.sha256);
    return f.sha256;
  }
  // e' ancora sul sito? Chiesto da chi l'ha mandato (receipts.js), senza fidarsi della risposta di prima
  const there = async (it) => { found.delete(it.code); return !!(await locate(it)); };
  // Segno di apertura, per chi apre dalla pagina v/ (altri programmi): il file si cancella solo alla chiusura, quindi fino ad
  // allora chi l'ha mandato lo crederebbe ancora chiuso. Sono 64 byte a caso, con una chiave ricavata dallo stesso codice:
  // sul sito dicono solo "qualcosa e' qui da quest'ora" a chi ha il link. Chi l'ha mandato li legge e li cancella.
  const signKey = (it) => sha(text('bk-aperta:' + it.code));
  async function sign(it) {
    const key = await signKey(it);
    const body = crypto.getRandomValues(new Uint8Array(64));
    await fetch(`https://${HOST}/upload`, { method: 'PUT', headers: { Authorization: await permit('upload', await sha(body), key), 'Content-Type': 'application/octet-stream' }, body, credentials: 'omit', keepalive: true, signal: patience(20000) });
  }
  // quando e' stato aperto (millisecondi), 0 se non risulta
  async function signed(it) {
    const key = await signKey(it);
    const { schnorr } = await import(new URL('bk/lib/secp256k1.js', document.baseURI).href);
    const r = await fetch(`https://${HOST}/list/${hex(schnorr.getPublicKey(bytes(key)))}`, { headers: { Authorization: await permit('list', '', key) }, credentials: 'omit', cache: 'no-store', signal: patience(20000) });
    if (r.status === 404) return 0;
    if (!r.ok) throw new Error('il sito ha risposto ' + r.status);
    const f = (await r.json())[0];
    if (!f || !/^[0-9a-f]{64}$/.test(f.sha256)) return 0;
    permit('delete', f.sha256, key).then((auth) => fetch(`https://${HOST}/${f.sha256}`, { method: 'DELETE', headers: { Authorization: auth }, credentials: 'omit', signal: patience(20000) })).catch(() => {});
    return f.uploaded > 0 ? Math.min(Date.now(), f.uploaded * 1000) : Date.now();
  }
  const fileUrl = (hash, it) => `https://${hostOf(it)}/${hash}`;
  const name = (it) => ({ image: 'Foto ', audio: 'Audio ', video: 'Video ', file: 'Documento ' }[it.kind] + (LIFE[it.life][it.kind] || '')).trim();

  // ---------------------------------------------------------------- che fine ha fatto ogni file (solo su questo dispositivo)
  let mem = null;
  const watchers = new Set();
  function book() {
    if (mem) return mem;
    try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; }
  }
  function mark(it, state, del) {
    const b = book();
    b[it.code] = { s: state, t: Date.now() };
    if (it.plain) b[it.code].p = 1; // sta sul sito di riserva
    if (del) b[it.code].del = 1; // finche' il sito non conferma la cancellazione
    const rows = Object.entries(b).sort((x, y) => y[1].t - x[1].t).slice(0, 400);
    const cut = Object.fromEntries(rows);
    try { localStorage.setItem(STORE, JSON.stringify(cut)); } catch (e) { mem = cut; }
    watchers.forEach((f) => f(it.code, state));
  }
  const stateOf = (it) => (book()[it.code] || {}).s || '';

  // ---------------------------------------------------------------- lettura e cancellazione
  async function fetchFile(it) {
    let hash = await locate(it);
    // appena mandata il sito puo' non averla ancora in elenco: prima di darla per persa si guarda un'altra volta
    if (!hash) { await pause(2000); hash = await locate(it); }
    if (!hash) throw new Error(GONE);
    let r;
    try {
      r = await fetch(fileUrl(hash, it), { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: patience(SLOW[it.kind]) });
    } catch (e) { throw stuck(e); }
    if (r.status === 404 || r.status === 410) throw new Error(GONE);
    if (!r.ok) throw new Error('il sito ha risposto ' + r.status);
    const body = await r.arrayBuffer().catch((e) => { throw stuck(e); });
    if (await sha(body) !== hash) throw new Error('il file è rovinato');
    const good = GOOD[it.kind];
    if (it.plain) {
      const got = (r.headers.get('content-type') || '').split(';')[0];
      if (!good.test(got)) throw new Error('il contenuto non è quello annunciato');
      return { blob: new Blob([body], { type: got }), hash };
    }
    let plain;
    try {
      plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: IV }, await aes(it.code, 'decrypt'), body));
    } catch (e) { throw new Error('il link non è completo'); }
    const type = new TextDecoder().decode(plain.subarray(1, 1 + plain[0]));
    if (!good.test(type)) throw new Error('il contenuto non è quello annunciato');
    const data = plain.slice(1 + plain[0]);
    return { blob: new Blob([data], { type }), hash: await sha(data) };
  }
  const wipe = (it, hash, auth) => fetch(fileUrl(hash, it), { method: 'DELETE', headers: { Authorization: auth }, credentials: 'omit', keepalive: true, signal: patience(20000) });
  // 'ok' = cancellato adesso, 'gone' = non c'era gia' piu'
  async function remove(it, auth) {
    const hash = await locate(it);
    if (!hash) return 'gone';
    const r = await wipe(it, hash, auth || await permit('delete', hash, await ownKey(it.code)));
    if (r.status === 404) return 'gone';
    if (!r.ok) throw new Error('il sito ha risposto ' + r.status);
    return 'ok';
  }
  async function erase(it, auth) {
    try {
      await remove(it, auth);
      const b = book()[it.code];
      if (b && b.del) mark(it, b.s);
    } catch (e) { /* ci riprova retry() */ }
  }
  // file aperti adesso, anche piu' d'uno: codice -> { box, held: { blob, name }, audio, spot }
  // spot e' il posto nel messaggio: cambia se la chat si ridisegna
  const live = new Map();
  function retry() {
    for (const [code, r] of Object.entries(book())) {
      if (!r.del || live.has(code) || Date.now() - r.t < (LOOK + DECIDE + 30) * 1000) continue;
      erase({ code, plain: !!r.p });
    }
  }
  // un audio alla volta, anche con quelli a ore e con i video (media.js)
  addEventListener('bk-suona', (e) => live.forEach((x) => { if (x.audio && x.audio !== e.detail) x.audio.pause(); }));
  setTimeout(retry, 6000);
  setInterval(retry, 5 * 60000);

  // ---------------------------------------------------------------- apertura
  const el = (tag, cls, t) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (t !== undefined) e.textContent = t;
    return e;
  };
  const btn = (cls, t, run) => { const b = el('button', cls, t); b.type = 'button'; b.onclick = run; return b; };
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  // opts: { into: elemento della chat dove aprirla (senza, a tutto schermo),
  //         verify(blob): cerca la stessa foto sul web, shown(): la foto si vede o l'audio e' partito, closed(): chiusa e cancellata dal sito, save(blob, nome): solo per gli audio, il pulsante per tenerli come prova, report(dati), check(blob) -> motivo per non mostrarlo }
  async function open(it, opts) {
    if (stateOf(it) || live.has(it.code)) throw new Error('l\'hai già aperta');
    const me = { box: null, held: null, audio: null, spot: opts.into };
    live.set(it.code, me);
    let got;
    let auth;
    let hash;
    try {
      got = await fetchFile(it);
      const no = opts.check && await opts.check(got.blob);
      if (no) throw new Error(no);
      hash = await locate(it);
      auth = await permit('delete', hash, await ownKey(it.code));
    } catch (e) {
      live.delete(it.code);
      throw e;
    }
    mark(it, 'aperta', true);
    let told = false;
    const shown1 = () => { if (!told && opts.shown) opts.shown(); told = true; };
    const local = URL.createObjectURL(got.blob);
    const ext = extOf(got.blob.type);
    const fileName = (it.kind === 'audio' ? 'audio-' : 'foto-') + new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-') + '.' + ext;
    const back = document.activeElement;
    const box = el('div');
    box.id = 'bk-once';
    box.setAttribute('role', 'dialog');
    if (opts.into) box.className = 'bk-inline';
    else box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', name(it));
    const time = el('span', 'bk-once-time');
    const head = el('header');
    head.append(el('b', '', name(it)), time);
    const stage = el('div', 'bk-once-stage');
    const row = el('div', 'bk-once-row');
    const note = el('p', '', 'Se mostra abusi su minori, sesso con animali o altro materiale illegale non salvarne copie: tocca Segnala.');
    let over = false; // non si vede piu', si puo' ancora decidere
    let end = Infinity;
    let timer = null;
    let audio = null;
    const hide = (why) => {
      over = true;
      if (audio) audio.pause();
      stage.textContent = '';
      stage.append(el('p', 'bk-once-over', why));
      end = Date.now() + DECIDE * 1000;
    };
    const away = () => { if (stateOf(it) === 'aperta') wipe(hash, auth).catch(() => {}); };
    function finish(state) {
      clearInterval(timer);
      removeEventListener('pagehide', away);
      document.removeEventListener('keydown', esc);
      if (audio) audio.pause();
      box.remove();
      URL.revokeObjectURL(local);
      live.delete(it.code);
      const info = { hash: got.hash, size: got.blob.size, type: got.blob.type, blob: got.blob, name: fileName };
      got = null;
      if (state === 'segnalata') {
        mark(it, state); // il file resta sul sito: puo' servire a chi indaga
        opts.report(info);
      } else {
        mark(it, state, true);
        erase(it, auth).then(() => { if (opts.closed) opts.closed(); });
      }
      if (!opts.into && back && back.focus) back.focus();
    }
    // nella chat la foto e' piccola: "Ingrandisci" la porta a tutto schermo, il tempo continua a scorrere
    const large = (on) => {
      box.classList.toggle('bk-inline', !on);
      (on ? document.body : me.spot).append(box);
      zoom.textContent = on ? 'Riduci' : 'Ingrandisci';
      zoom.focus();
    };
    const zoom = btn('bk-once-zoom', 'Ingrandisci', () => large(box.classList.contains('bk-inline')));
    const esc = (e) => {
      if (e.key !== 'Escape') return;
      if (opts.into && box.classList.contains('bk-inline')) return;
      e.stopPropagation();
      if (opts.into) large(false); else finish('scartata');
    };
    const drop = btn('bk-once-drop', 'Scarta', () => finish('scartata'));
    if (opts.into && it.kind === 'image') row.append(zoom);
    if (opts.verify && it.kind === 'image') {
      const blob = got.blob;
      row.append(btn('bk-once-verify', 'Verifica', () => {
        if (opts.into && !box.classList.contains('bk-inline')) large(false); // la finestra starebbe sotto
        opts.verify(blob);
      }));
    }
    if (opts.save && it.kind === 'audio') { // si salva la copia decifrata: il file sul sito e' cifrato e si cancella alla chiusura
      const { blob } = got;
      const keep = btn('bk-once-save', 'Salva l\'audio', async () => { if (await opts.save(blob, fileName) !== false) keep.textContent = 'Salvato'; });
      row.append(keep);
    }
    row.append(drop, btn('bk-once-report', 'Segnala', () => finish('segnalata')));
    if (it.kind === 'image') {
      const img = el('img');
      img.alt = 'Foto ricevuta';
      img.draggable = false;
      img.onload = () => { shown1(); if (opts.fit) opts.fit(box); if (!over) end = Date.now() + (LIFE[it.life].secs || LOOK) * 1000; };
      img.onerror = () => { if (!over) hide('Il browser non riesce a mostrare questa foto.'); };
      img.src = local;
      stage.append(img);
    } else {
      end = Date.now() + LOOK * 1000;
      audio = new Audio(local);
      me.audio = audio;
      const bar = el('progress');
      bar.max = 1;
      bar.value = 0;
      const play = btn('bk-once-play', 'Ascolta', () => { if (audio.paused) audio.play().catch(() => hide('Il browser non riesce a leggere questo audio.')); else audio.pause(); });
      audio.onplay = () => { dispatchEvent(new CustomEvent('bk-suona', { detail: audio })); shown1(); play.textContent = 'Pausa'; };
      audio.onpause = () => { play.textContent = 'Continua'; };
      audio.ontimeupdate = () => { if (audio.duration > 0) bar.value = audio.currentTime / audio.duration; };
      audio.onended = () => hide(opts.save ? 'Ascolto finito. Se ti serve come prova, salvalo adesso.' : 'Ascolto finito.');
      stage.append(play, bar);
    }
    timer = setInterval(() => {
      const left = (end - Date.now()) / 1000;
      const rest = clock(Math.max(0, Math.ceil(left)));
      if (over) time.textContent = 'decidi entro ' + rest;
      else if (audio) { // qui si legge la durata dell'audio, non il tempo per aprirlo: quello compare solo quando sta per finire
        const len = Number.isFinite(audio.duration) ? clock(Math.round(audio.duration)) : '';
        const at = clock(Math.min(audio.currentTime, Math.round(audio.duration) || Infinity));
        time.textContent = audio.paused && left < 60 ? 'si chiude tra ' + rest : audio.currentTime > 0 ? at + (len && ' / ' + len) : len;
      } else time.textContent = Number.isFinite(left) ? rest : '';
      if (left > 0 || (!over && audio && !audio.paused)) return;
      if (over) finish('scartata');
      else hide(audio ? 'Tempo scaduto: non si può più ascoltare.' : 'Tempo scaduto: non si può più vedere.');
    }, 200);
    box.append(head, stage, note, row);
    addEventListener('pagehide', away);
    me.box = box;
    me.held = { blob: got.blob, name: fileName };
    document.addEventListener('keydown', esc);
    if (opts.into) me.spot.append(box); // se intanto la chat si e' ridisegnata, nel posto nuovo
    else {
      document.body.append(box);
      drop.focus();
    }
  }

  window.BKOnce = {
    HOST, PLAIN, hostOf, LIFE, WARN, GONE, sha, hex, permit, seal, parse, shorten, door, extOf, name, stateOf, mark, open, remove, locate, there, sign, signed, refuse(it) { mark(it, 'scartata', true); return erase(it); }, fileUrl, read: fetchFile,
    watch(f) { watchers.add(f); return () => watchers.delete(f); },
    // il riquadro aperto torna nel suo messaggio quando si rientra nella chat
    adopt(it, into) {
      const o = live.get(it.code);
      if (!o) return;
      o.spot = into;
      if (o.box && o.box.classList.contains('bk-inline')) into.append(o.box);
    },
    loading: (it) => live.has(it.code) && !live.get(it.code).box,
    // il file aperto in questo momento, finche' si puo' decidere
    held: (it) => (live.get(it.code) || {}).held || null,
  };
})();
