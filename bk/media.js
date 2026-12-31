// Better Kiwi web - foto, audio, video e file per tutti, anche senza nick registrato.
// Caricamento: server Blossom gratuiti (protocollo aperto, https://github.com/hzrd149/blossom).
// Non vogliono un account: ogni invio e' firmato con una chiave usa e getta, che poi serve a cancellarlo.
// In chat i file si aprono sul posto: lettore audio, foto, video, scarica.
/* global kiwi, BK, KBLC, BKOnce */
kiwi.plugin('better-kiwi-media', (kiwi) => {
  'use strict';
  const state = kiwi.state;
  const conf = state.settings.betterKiwi || {};
  const HOSTS = conf.blossom || ['nostr.download', 'blossom.primal.net'];
  const KNOWN = HOSTS.concat('24242.io'); // siti da cui i file si aprono in chat
  const MAX = 20e6;
  const SENT = 'sent_v1';
  const HOUR = 3600000;
  const lib = (f) => import(new URL('bk/lib/' + f, document.baseURI).href);

  // ================================================================ caricamento e cancellazione
  const { sha, hex, permit } = BKOnce;
  function put(host, blob, type, auth, onProgress) {
    return new Promise((done, fail) => {
      const x = new XMLHttpRequest();
      x.open('PUT', `https://${host}/upload`);
      x.timeout = 180000;
      x.setRequestHeader('Authorization', auth);
      x.setRequestHeader('Content-Type', type);
      if (onProgress) x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round(100 * e.loaded / e.total)); };
      x.onload = () => (x.status >= 200 && x.status < 300 ? done() : fail(new Error(host + ' ha risposto ' + x.status)));
      x.onerror = () => fail(new Error(host + ' non è raggiungibile'));
      x.ontimeout = () => fail(new Error(host + ' è troppo lento'));
      x.send(blob);
    });
  }
  const sent = () => (Array.isArray(BK.read(SENT)) ? BK.read(SENT) : []);
  // Restituisce { url, expires }. hours: dopo quanto cancellarlo (0 = mai).
  async function upload(blob, { ext, hours, onProgress }) {
    if (blob.size > MAX) throw new Error('il file supera i 20 MB');
    const type = (blob.type || 'application/octet-stream').split(';')[0];
    const hash = await sha(await blob.arrayBuffer());
    let last = null;
    for (const host of HOSTS) {
      const key = hex(crypto.getRandomValues(new Uint8Array(32)));
      try {
        await put(host, blob, type, await permit('upload', hash, key), onProgress);
        const expires = hours ? Date.now() + hours * HOUR : 0;
        if (expires) BK.write(SENT, sent().concat({ host, hash, key, expires }).slice(-300));
        return { url: `https://${host}/${hash}.${ext}`, expires };
      } catch (e) {
        last = e;
      }
    }
    throw last;
  }
  // foto, audio, video e documenti cifrati, con un link corto (vedi once.js). Se nessuno li apre, dopo un giorno (o alla scadenza) li cancella chi li ha mandati.
  async function once(blob, { kind, life, hours, onProgress }) {
    let f = await BKOnce.seal(blob, kind, life);
    if (f.body.size > MAX + 1000) throw new Error('il file supera i 20 MB');
    try {
      await put(f.host, f.body, f.body.type, await permit('upload', f.hash, f.key), onProgress);
    } catch (e) {
      if (life === 'h') throw e; // chi chiama passa da solo agli altri siti
      if (!(await BK.agreePlain(kind))) throw new Error('il sito dei file cifrati non risponde: riprova più tardi');
      f = await BKOnce.seal(blob, kind, life, true);
      try {
        await put(f.host, f.body, f.body.type, await permit('upload', f.hash, f.key), onProgress);
      } catch (x) {
        throw new Error(x.message + '. Non risponde nemmeno il sito di riserva: riprova più tardi');
      }
    }
    const expires = life === 'h' && !hours ? 0 : Date.now() + (life === 'h' ? hours : 24) * HOUR; // 0 = resta finche' non la si cancella
    if (expires) BK.write(SENT, sent().concat({ host: f.host, hash: f.hash, key: f.key, expires }).slice(-300));
    return { url: f.url, expires: life === 'h' ? expires : 1 }; // a tempo: ogni invio ha il suo file
  }
  let cleaning = false;
  async function clean(everything) {
    if (cleaning) return;
    cleaning = true;
    try {
      const now = Date.now();
      const due = sent().filter((r) => everything || r.expires <= now);
      const gone = await Promise.all(due.map(async (r) => {
        try {
          const a = await permit('delete', r.hash, r.key);
          const res = await fetch(`https://${r.host}/${r.hash}`, { method: 'DELETE', headers: { Authorization: a }, credentials: 'omit', keepalive: true });
          return res.ok || res.status === 404 || now - r.expires > 30 * 24 * HOUR;
        } catch (e) {
          return false; // si riprova piu' tardi
        }
      }));
      const done = new Set(due.filter((r, i) => gone[i]).map((r) => r.key));
      if (done.size) BK.write(SENT, sent().filter((r) => !done.has(r.key)));
    } finally {
      cleaning = false;
    }
  }
  setTimeout(clean, 8000);
  setInterval(clean, 5 * 60000);
  BK.host = { upload, once, clean, count: () => sent().length, hosts: HOSTS };

  // Il microfono registra in formati diversi da browser a browser: l'MP3 si sente ovunque.
  async function toMp3(blob) {
    const A = window.AudioContext || window.webkitAudioContext;
    const c = new A();
    let raw;
    try { raw = await c.decodeAudioData(await blob.arrayBuffer()); } finally { c.close(); }
    const RATE = 24000;
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(raw.duration * RATE)), RATE);
    const src = off.createBufferSource();
    src.buffer = raw;
    src.connect(off.destination);
    src.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    const { Mp3Encoder } = await lib('lame.js');
    const enc = new Mp3Encoder(1, RATE, 48);
    const out = [];
    for (let i = 0; i < pcm.length; i += 1152 * 40) {
      const part = pcm.subarray(i, i + 1152 * 40);
      const ints = new Int16Array(part.length);
      for (let j = 0; j < part.length; j++) ints[j] = Math.max(-1, Math.min(1, part[j])) * 32767;
      out.push(enc.encodeBuffer(ints));
      await new Promise((r) => setTimeout(r, 0)); // la chat resta fluida
    }
    out.push(enc.flush());
    return new Blob(out, { type: 'audio/mpeg' });
  }
  BK.toMp3 = toMp3;

  // ================================================================ cosa c'e' in un link
  const CALLS = /^(?:(?:www\.)?sylaps\.com|meet\.ffmuc\.net)$/i;
  const CHATS = /^(?:t\.me|teams\.live\.com|teams\.microsoft\.com)$/i;
  // programmi, script e pagine: chi riceve non trova ne' il pulsante ne' il link
  const RISKY = /^(?:exe|msi|msix|bat|cmd|com|scr|pif|cpl|ps1|vbs?|vbe|jse?|wsf|wsh|hta|jar|apk|xapk|ipa|app|dmg|pkg|deb|rpm|appimage|sh|run|lnk|url|reg|dll|iso|img|vhdx?|html?|xhtml|svg|docm|xlsm|pptm)$/i;
  function what(url) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    if (u.protocol !== 'https:' || u.pathname.length < 2) return null;
    const o = BKOnce.parse(u.href);
    if (o) return o.life === 'h' ? { kind: o.kind, url: u.href, src: u.href, once: o, read: true, ext: { image: 'jpg', audio: 'mp3', video: 'mp4', file: '' }[o.kind], name: '' } : { kind: 'once', url: u.href, once: o };
    const d = BKOnce.door(u.href);
    if (d) return d.app ? { kind: 'chat', url: d.url, app: d.app } : { kind: 'call', url: d.url };
    const host = u.hostname.toLowerCase();
    if (CALLS.test(host)) return { kind: 'call', url: u.href };
    if (CHATS.test(host)) return { kind: 'chat', url: u.href, app: host === 't.me' ? 'Telegram' : 'Teams' };
    if (/^(?:www\.)?ibb\.co$/.test(host)) return { kind: 'page', url: u.href };
    const m = KBLC.mediaUrl(url);
    const ours = KNOWN.includes(host) && /^\/[0-9a-f]{64}\.[a-z0-9]{1,8}$/i.test(u.pathname);
    if (!m && !ours && !/^i\.(?:ibb\.co|postimg\.cc)$/.test(host)) return null;
    const src = m ? m.direct : u.href;
    const ext = KBLC.extOf(m ? m.name : u.pathname);
    const cat = KBLC.categoryOf(ext);
    const kind = { immagine: 'image', audio: 'audio', video: 'video' }[cat] || 'file';
    return { kind, risky: RISKY.test(ext), url: m ? m.viewer : u.href, src, ext, name: m ? m.name : '', read: !m };
  }
  BK.linkKind = (url) => (what(url) || {}).kind || '';
  BK.linkIn = (text) => BK.linkKind(firstLink(String(text)));
  const BARE = /(^|[\s(])((?:betterkiwi\.it\/v|betterkiwiirc\.github\.io\/betterkiwiirc\/v|filebin\.net|(?:www\.)?sylaps\.com|meet\.ffmuc\.net|t\.me|teams\.live\.com|teams\.microsoft\.com|(?:i\.)?ibb\.co|i\.postimg\.cc|nostr\.download|blossom\.primal\.net|24242\.io)\/[^\s<>"']+)/i;
  const LINK = /https:\/\/[^\s<>"']+/i;
  function firstLink(text) {
    const m = LINK.exec(text);
    if (m) return m[0].replace(/[.,;:!?)]+$/, '');
    const b = BARE.exec(text);
    if (b) return 'https://' + b[2].replace(/[.,;:!?)]+$/, '');
    // "Foto su ibb, codice: XXXX" dell'addon: la pagina di ImgBB non si legge ne' si incornicia da un altro sito
    const sure = /\bFoto su ibb, codice: ([A-Za-z0-9]{4,20})\b/.exec(text); // frase esatta: vale anche un codice senza cifre
    if (sure) return 'https://ibb.co/' + sure[1];
    const c = KBLC.IMG_CODE_RE.exec(text);
    KBLC.IMG_CODE_RE.lastIndex = 0;
    return (c && KBLC.codeToUrl(c[1], c[2].replace(/[.,;:!?]+$/, ''))) || '';
  }
  // Chi non e' registrato manda i link senza https:// (altrimenti vengono respinti): qui restano cliccabili.
  // Se sotto c'e' gia' il lettore o la foto, l'indirizzo lungo diventa "apri".
  kiwi.on('message.blocks', (ev) => {
    for (let i = 0; i < ev.blocks.length; i++) {
      const b = ev.blocks[i];
      const m = (b.type && b.type !== 'text') || typeof b.content !== 'string' ? null : BARE.exec(b.content);
      if (!m) continue;
      const at = m.index + m[1].length;
      const link = m[2].replace(/[.,;:!?)]+$/, '');
      const part = (content, extra) => Object.assign({}, b, { content, containsContent: !!content }, extra);
      ev.blocks.splice(i, 1, part(b.content.slice(0, at)), part(link, { type: 'url', meta: { url: 'https://' + link } }), part(b.content.slice(at + link.length)));
      i += 1;
    }
    if (!ev.message.bodyTemplate) return;
    const { shut } = ev.message.bodyTemplateProps || {};
    if (shut && shut()) { // tutela dei minori: resta il testo, non l'indirizzo
      for (const b of ev.blocks) if (b.type === 'url' && b.meta && BK.minors.link(b.meta.url)) Object.assign(b, { type: 'text', content: '', containsContent: false, meta: {} });
      return;
    }
    // file di SimosNap: stesse parole dei nostri, e niente indirizzo, perche' sotto c'e' gia' tutto
    const up = ev.blocks.find((b) => b.type === 'url' && b.meta && KBLC.mediaUrl(b.meta.url));
    if (up) {
      const w = what(up.meta.url);
      const name = { image: 'Foto:', audio: 'Nota audio:' }[w.kind] || `File ${w.name}:`;
      for (const b of ev.blocks) if (typeof b.content === 'string' && b !== up) b.content = b.content.replace(/^\s*uploaded file:(?: \S+)?\s*$/i, name);
      Object.assign(up, { type: 'text', content: '', containsContent: false, meta: {} });
    }
    // sotto c'e' gia' il pulsante che la apre
    for (const b of ev.blocks) if (typeof b.content === 'string') b.content = b.content.replace(/ - per vederla scrivi nel browser ibb\.co\/ seguito dal codice/, '');
    for (const b of ev.blocks) {
      const w = b.type === 'url' && b.meta ? what(b.meta.url) : null;
      if (w && (w.once || w.risky || w.kind === 'call' || w.kind === 'chat')) Object.assign(b, { type: 'text', content: '', containsContent: false, meta: {} }); // si apre solo dal pulsante
      else if (w) b.content = 'apri';
    }
  });

  // ================================================================ lettura dei file
  const cache = new Map(); // indirizzo -> Promise({ blob, local })
  function load(src) {
    if (!cache.has(src)) {
      const p = (async () => {
        const o = BKOnce.parse(src);
        if (o) {
          const { blob } = await BKOnce.read(o);
          return { blob, local: URL.createObjectURL(blob) };
        }
        const r = await fetch(src, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout ? AbortSignal.timeout(180000) : undefined });
        if (r.status === 404 || r.status === 410) throw new Error('non è più disponibile');
        if (!r.ok) throw new Error('il sito ha risposto ' + r.status);
        const blob = await r.blob();
        return { blob, local: URL.createObjectURL(blob) };
      })();
      cache.set(src, p);
      p.catch(() => cache.delete(src));
      if (cache.size > 40) {
        const [k, old] = cache.entries().next().value;
        cache.delete(k);
        old.then((o) => URL.revokeObjectURL(o.local), () => {});
      }
    } else { // appena usato: e' l'ultimo da buttare
      const p = cache.get(src);
      cache.delete(src);
      cache.set(src, p);
    }
    return cache.get(src);
  }
  // Le pagine ibb.co non si leggono da un altro sito. Microlink (gratuito, senza chiave) dice qual e' la foto;
  // la foto poi arriva da ImgBB. Poche richieste al giorno per connessione: solo quando si tocca il pulsante.
  // Finite quelle resta la miniatura: ImgBB la serve a partire dal solo codice, con qualunque nome di file.
  function smallOf(page) {
    const m = /^\/([A-Za-z0-9]{4,20})\/?$/.exec(new URL(page).pathname);
    return m && Object.assign(what(`https://i.ibb.co/${m[1]}/foto.jpg`), { small: page });
  }
  async function photoOf(page, quiet) { // quiet: da sola, senza consumare le poche richieste a Microlink
    const key = 'bk:ibb:' + page;
    let src = null;
    try { src = sessionStorage.getItem(key); } catch (e) { /* niente memoria */ }
    if (!src) {
      const ok = (u) => (/^https:\/\/i\.ibb\.co\/[^\s"'<>]+$/.test(u || '') ? u : '');
      // ImgBB dice qual e' la foto (oembed.json), ma non alle pagine di altri siti: cors.dev fa da tramite
      // (forma ?url=: con l'indirizzo dopo la barra i browser ricevevano 400, provato il 23/12/2026).
      const o = await fetch('https://proxy.cors.dev/?url=' + encodeURIComponent(page.replace(/\/+$/, '') + '/oembed.json'), { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
      src = ok(o && o.url);
      // di riserva Microlink, che gratis risponde 5 volte al giorno
      if (!src && quiet) throw new Error('foto non trovata');
      const j = src ? null : await fetch('https://api.microlink.io/?filter=image&url=' + encodeURIComponent(page), { credentials: 'omit', referrerPolicy: 'no-referrer' })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
      src = src || ok(j && j.data && j.data.image && j.data.image.url);
      if (!src) {
        const small = smallOf(page);
        if (small) return small;
        throw new Error('foto non trovata: aprila su ImgBB');
      }
      try { sessionStorage.setItem(key, src); } catch (e) { /* niente memoria */ }
    }
    return what(src);
  }
  const why = (e) => (e instanceof TypeError ? 'sito non raggiungibile' : /^(?:Timeout|Abort)Error$/.test(e.name) ? 'il sito è troppo lento, riprova' : e.message);
  BK.why = why;
  BK.loadFile = load;
  const noGif = () => KBLC.sanitizeSettings(BK.read(KBLC.KEYS.SETTINGS)).blockExts;
  async function isGif(blob) {
    return BK.detect(new Uint8Array(await blob.slice(0, 64).arrayBuffer())) === 'gif'; // anche webp, png e avif animati
  }
  // gif arrivata in un file cifrato: page.js non puo' leggerla, quindi il blocco parte da qui. Per gli altri siti ci pensa lui.
  function gifCame(b, m) {
    const P = BK.page;
    const n = b.getNetwork();
    if (!P || !n || !P.isFresh(m) || P.friendOf(n.id, m.nick) || !P.autoScopeOk(b) || BK.isBlocked(m.nick)) return;
    P.blockTarget(n, m.nick, { kind: 'file', ext: 'gif', reason: 'ha inviato una gif' });
  }
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  let playing = null;
  // un solo suono alla volta: audio a ore, audio a un ascolto (once.js) e video
  const alone = (who) => window.dispatchEvent(new CustomEvent('bk-suona', { detail: who }));
  window.addEventListener('bk-suona', (e) => {
    if (playing && playing !== e.detail) playing.pause();
    document.querySelectorAll('.bk-film video').forEach((v) => { if (v !== e.detail) v.pause(); });
  });
  document.addEventListener('play', (e) => { if (e.target.closest && e.target.closest('.bk-film')) alone(e.target); }, true);

  const Player = {
    props: ['item', 'secs'],
    template: `<div class="bk-audio">
      <button type="button" class="bk-play" :aria-label="on ? 'Pausa' : 'Ascolta'" :disabled="busy" @click="flip"><i class="fa" :class="busy ? 'fa-spinner fa-spin' : on ? 'fa-pause' : 'fa-play'" aria-hidden="true"></i></button>
      <input type="range" min="0" :max="len || 1" step="0.1" :value="at" aria-label="Posizione" @input="seek(Number($event.target.value))">
      <span class="bk-time">{{ error || time }}</span>
      <button type="button" class="bk-speed" :aria-label="'Velocità ' + speed" @click="faster">{{ speed }}×</button></div>`,
    data() { return { on: false, busy: false, at: 0, len: this.secs || 0, speed: 1, error: '' }; },
    computed: { time() { return mmss(this.on || this.at ? this.at : this.len); } },
    mounted() { if (!this.len && !this.item.read) this.ready(); }, // SimosNap non scrive la durata: si legge dal file
    beforeDestroy() { if (this.a) this.a.pause(); },
    methods: {
      async ready() {
        if (this.a) return;
        const src = this.item.read ? (await load(this.item.src)).local : this.item.src;
        const a = new Audio(src);
        a.onplay = () => { this.on = true; this.$emit('seen'); };
        a.onpause = () => { this.on = false; };
        a.onended = () => { this.on = false; this.at = 0; };
        a.ontimeupdate = () => { if (!a.ended) this.at = a.currentTime; };
        a.ondurationchange = () => { if (Number.isFinite(a.duration)) this.len = a.duration; };
        a.onerror = () => { this.error = 'audio non leggibile'; if (this.a === a) this.a = null; }; // al prossimo tocco si riprova
        this.a = a;
      },
      async flip() {
        this.error = '';
        if (this.on) { this.a.pause(); return; }
        this.busy = true;
        try {
          await this.ready();
          playing = this.a;
          alone(this.a);
          this.a.playbackRate = this.speed;
          await this.a.play();
        } catch (e) {
          if (e.name !== 'AbortError') this.error = why(e);
        }
        this.busy = false;
      },
      async seek(t) {
        this.at = t;
        try { await this.ready(); this.a.currentTime = t; } catch (e) { this.error = why(e); }
      },
      faster() {
        this.speed = { 1: 1.5, 1.5: 2, 2: 1 }[this.speed];
        if (this.a) this.a.playbackRate = this.speed;
      },
    },
  };

  // foto o audio a tempo
  const Once = {
    props: ['item', 'own', 'fate', 'told', 'closed', 'seen', 'report', 'gif'], // fate: che cosa ne ha fatto l'altra persona; told: chi l'ha mandata lo sapra'
    template: `<div class="bk-once-card">
      <template v-if="own">
        <span class="bk-gone"><i v-if="state !== 'ritirata' && !note && fate" class="fa" :class="fate.icon" aria-hidden="true"></i> {{ state === 'ritirata' ? 'Cancellata: non si può più aprire' : note || (fate ? fate.text : 'Mandata') }}</span>
        <button v-if="state !== 'ritirata' && !over && !(fate && fate.done)" type="button" class="bk-link" :disabled="busy" @click="undo">{{ busy ? 'Cancello…' : 'Cancella ora' }}</button></template>
      <template v-else>
        <button v-if="!state && !over" type="button" class="bk-pill" :disabled="busy" @click="open"><i class="fa" :class="item.once.kind === 'audio' ? 'fa-volume-up' : 'fa-eye'" aria-hidden="true"></i> {{ busy ? 'Carico…' : item.once.kind === 'audio' ? 'Ascolta' : 'Apri la foto' }}</button>
        <span v-if="state" class="bk-gone">{{ said }}</span>
        <small v-if="told && !state && !over" class="bk-gone bk-told">Chi l'ha mandata saprà se {{ hear }}.</small>
        <small v-if="note" class="bk-gone">{{ note }}</small><div ref="place"></div>
        <div class="bk-acts"><button v-if="!state && !over && !busy" type="button" class="bk-link" @click="$emit('discard')">Scarta</button>
          <button type="button" class="bk-link" @click="report()">Segnala</button></div></template></div>`,
    data() { return { state: BKOnce.stateOf(this.item.once), busy: !this.own && BKOnce.loading(this.item.once), note: '', over: false }; },
    computed: {
      hear() { return this.item.once.kind === 'audio' ? 'l\'ascolti' : 'la apri'; },
      said() { return { aperta: 'Aperta', tenuta: 'Aperta e tenuta', segnalata: 'Segnalata', scartata: 'Aperta e scartata' }[this.state] || 'Già aperta'; },
    },
    created() { this.off = BKOnce.watch((code, s) => { if (code === this.item.once.code) { this.state = s; this.busy = false; } }); },
    mounted() {
      if (this.$refs.place) BKOnce.adopt(this.item.once, this.$refs.place);
      // la chat si e' ridisegnata mentre caricava: se non arriva niente torna il pulsante
      if (this.busy) this.t = setInterval(() => { if (!BKOnce.loading(this.item.once)) { clearInterval(this.t); this.busy = false; } }, 500);
    },
    beforeDestroy() { this.off(); clearInterval(this.t); },
    methods: {
      async open() {
        this.busy = true;
        this.note = '';
        try {
          await BKOnce.open(this.item.once, {
            into: this.$refs.place,
            // funzioni della scheda, non segnali: se si cambia chat questo componente viene distrutto e i segnali si perdono
            shown: this.seen,
            closed: this.closed,
            fit: (box) => { // il riquadro, non questo componente: la chat puo' essersi ridisegnata nel frattempo
              const list = box.closest('.kiwi-messagelist');
              if (!list) return;
              const below = box.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
              if (below > 0) list.scrollTop += below + 8;
            },
            report: this.report,
            save: (blob, name) => BK.saveBlob(blob, name),
            verify: (blob) => BK.verify('', blob),
            check: async (blob) => { if (!noGif().includes('gif') || !(await isGif(blob))) return ''; this.gif(); return 'gif non mostrata'; },
          });
        } catch (e) {
          this.note = e.message;
          this.over = e.message === BKOnce.GONE;
        }
        this.busy = false;
      },
      async undo() {
        this.busy = true;
        try {
          if (await BKOnce.remove(this.item.once) === 'ok') BKOnce.mark(this.item.once, 'ritirata');
          else { this.note = 'Già aperta o scaduta: sul sito non c\'è più'; this.over = true; this.$emit('lost'); }
        } catch (e) {
          this.note = 'Non cancellata: sito non raggiungibile, riprova';
        }
        this.busy = false;
      },
    },
  };

  // "Scarta" vale per sempre su questo dispositivo: la scelta sta nel messaggio (bk/off) e client.js la conserva.
  // Se il messaggio e' solo la foto o il file sparisce tutto; se c'e' anche altro testo, quello resta.
  // Il messaggio non viene distrutto: esportazione e segnalazioni lo hanno ancora, per chi deve tutelarsi.
  const LABEL = /^(?:foto(?: a [^:]{1,40})?:|foto su ibb, codice: \S+|nota audio(?: [^:(]{1,40})?(?: \([\d:]+\))?:|file .{1,80} \([^)]*\):|uploaded file:(?: \S+)?)?$/i;
  function bare(m) {
    const text = BK.brand.strip(m.message).replace(/ - per vederla scrivi nel browser ibb\.co\/ seguito dal codice.*$/, '');
    return LABEL.test(text.replace(LINK, ' ').replace(BARE, '$1 ').replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim());
  }
  function off(b, m, how) { // how: 'tutto', 'file', 'segnalata' oppure '' per tornare indietro
    m.tags = Object.assign({}, m.tags);
    if (how) m.tags['bk/off'] = how; else delete m.tags['bk/off'];
    m.ignore = how === 'tutto'; // Kiwi non mostra i messaggi ignorati
    b.message_count += 1; // fa rifare l'elenco
    state.$emit('bk.extra', b, m);
  }
  const OFF = { file: 'Scartata', segnalata: 'Segnalata' };
  function discard(b, m, undone) {
    const { item } = m.bodyTemplateProps;
    off(b, m, bare(m) ? 'tutto' : 'file');
    BK.receipts.dropped(b, m);
    // a tempo breve e mai aperta: passato il tempo per ripensarci si toglie anche dal sito
    const wipe = item.kind === 'once' && setTimeout(() => { BKOnce.refuse(item.once).then(() => BK.receipts.dropped(b, m)); }, 5000);
    const kind = item.kind === 'once' ? item.once.kind : item.kind;
    if (BK.page && BK.page.closeCard) BK.page.closeCard([item.src, item.url]);
    BK.toast({ image: 'Foto scartata.', page: 'Foto scartata.', audio: 'Audio scartato.', video: 'Video scartato.' }[kind] || 'File scartato.', false, { label: 'Annulla', run: () => { clearTimeout(wipe); off(b, m, ''); BK.receipts.back(b, m); if (undone) undone(); } });
  }
  // "Scarta" nell'anteprima in un angolo (page.js): vale anche per la foto in chat
  BK.discardUrl = (url, nick) => {
    for (const n of state.networks) {
      const b = state.getBufferByName(n.id, nick);
      const m = b && b.getMessages().slice().reverse().find((x) => x.bodyTemplateProps && x.bodyTemplateProps.item && !x.bodyTemplateProps.own && [x.bodyTemplateProps.item.src, x.bodyTemplateProps.item.url].includes(url));
      if (m) { discard(b, m); return; }
    }
  };

  state.$watch('ui.active_buffer', () => { const b = state.getActiveBuffer(); if (b && b.isQuery() && BK.page && BK.page.closeNick) BK.page.closeNick(b.name); });

  const FILES = ['once', 'image', 'audio', 'video', 'file', 'page'];
  const Card = {
    name: 'card',
    components: { Player, Once, Film: BK.Film },
    props: ['item', 'auto', 'label', 'secs', 'own', 'message', 'buffer', 'inner'],
    template: `<div class="bk-media">
      <div v-if="shut === 'chiedi' && !gone" class="bk-shut"><button type="button" class="bk-pill" @click="adult"><i class="fa fa-lock" aria-hidden="true"></i> Apri: serve avere 18 anni</button>
        <div v-if="!own"><button type="button" class="bk-link" @click="report()">Segnala</button></div></div>
      <div v-else-if="shut && !gone" class="bk-shut"><p class="bk-warn">{{ shut === 'io' ? 'Contenuto non mostrato: hai indicato meno di 18 anni.' : 'Contenuto non mostrato: chi lo ha mandato ha indicato meno di 18 anni.' }}</p>
        <button v-if="!own" type="button" class="bk-link" @click="report()">Segnala</button></div>
      <small v-else-if="gone" class="bk-gone">{{ gone }}</small>
      <card v-else-if="got" :item="got" :auto="true" :label="label" :own="own" :message="message" :buffer="buffer" :inner="true"/>
      <once v-else-if="item.kind === 'once'" :item="item" :own="own" :fate="fate" :told="told" :closed="closed" :seen="seen" :report="report" :gif="gif" @discard="discard" @lost="lost"/>
      <player v-else-if="item.kind === 'audio'" :item="item" :secs="secs" @seen="seen"/>
      <template v-else-if="item.kind === 'image'">
        <button v-if="img" ref="photo" type="button" class="bk-thumb" aria-label="Ingrandisci la foto" @click="big"><img :src="img" alt="Foto" @load="loaded" @error="error = 'foto non più disponibile'; img = ''"></button>
        <button v-else-if="!error" type="button" class="bk-pill" :disabled="busy" @click="show"><i class="fa fa-picture-o" aria-hidden="true"></i> {{ busy ? 'Carico…' : 'Mostra la foto' }}</button>
      </template>
      <template v-else-if="item.kind === 'video'">
        <film :item="item" :name="fileName" :own="own" @seen="seen"/>
      </template>
      <p v-else-if="item.risky" class="bk-warn">File .{{ item.ext }} fermato: può contenere un programma dannoso.</p>
      <button v-else-if="item.kind === 'file'" type="button" class="bk-pill" :disabled="busy" @click="save"><i class="fa fa-download" aria-hidden="true"></i> {{ busy ? 'Scarico…' : (item.read ? 'Scarica' : 'Apri') + (item.ext ? ' .' + item.ext : '') }}</button>
      <template v-else-if="item.kind === 'page'">
        <button type="button" class="bk-pill" :disabled="busy" @click="find"><i class="fa fa-picture-o" aria-hidden="true"></i> {{ busy ? 'Cerco la foto…' : 'Mostra la foto' }}</button>
        <a class="bk-link" :href="item.url" target="_blank" rel="noopener noreferrer">Apri su ImgBB</a></template>
      <template v-else-if="item.kind === 'vroom'"><button v-if="!own" type="button" class="bk-pill" @click="answer"><i class="fa fa-video-camera" aria-hidden="true"></i> Entra nella videochiamata</button></template>
      <a v-else-if="item.kind !== 'link'" class="bk-pill" :href="item.url" target="_blank" rel="noopener noreferrer"><i class="fa" :class="icon" aria-hidden="true"></i> {{ text }}</a>
      <small v-if="error && !shut" class="bk-gone">{{ error }}</small>
      <small v-if="item.small && !gone && !shut" class="bk-gone"><template v-if="img">Anteprima piccola. </template><a class="bk-link" :href="item.small" target="_blank" rel="noopener noreferrer">Apri quella grande su ImgBB</a></small>
      <small v-if="own && fate && !inner && !shut && item.kind !== 'once'" class="bk-gone bk-fate"><i class="fa" :class="fate.icon" aria-hidden="true"></i> {{ fate.text }}</small>
      <div v-if="!own && !gone && !shut && !got && file_ && item.kind !== 'once'" class="bk-acts">
        <button v-if="item.kind === 'image' && img" type="button" class="bk-link" @click="big">Ingrandisci</button>
        <button v-if="item.kind === 'audio'" type="button" class="bk-link" @click="keepAudio">Salva l'audio</button>
        <button type="button" class="bk-link" @click="discard">Scarta</button>
        <button v-if="item.kind === 'image' && !error" type="button" class="bk-link" @click="verify">Verifica</button>
        <button type="button" class="bk-link" @click="report()">Segnala</button></div></div>`,
    data: () => ({ img: '', busy: false, error: '', gone: '', got: null }),
    computed: {
      fate() { return this.own ? BK.receipts.fate(this.buffer, this.message, this.item) : null; },
      told() { return BK.receipts.box.on && this.buffer.isQuery(); },
      shut() { return BK.minors.stopped(this.buffer.getNetwork(), this.message.nick); },
      fileName() { return nameOf(this.item, this.label); },
      file_() { return FILES.includes(this.item.kind); },
      icon() { return this.item.kind === 'call' ? 'fa-video-camera' : this.item.app === 'Telegram' ? 'fa-telegram' : 'fa-users'; },
      text() { return { call: 'Entra nella videochiamata', chat: 'Continua su ' + this.item.app }[this.item.kind]; },
    },
    created() {
      this.gone = OFF[this.message.tags && this.message.tags['bk/off']] || '';
      if (!this.gone && !this.shut) this.begin();
      if (this.own) this.unfollow = BK.receipts.follow(this.buffer, this.message, this.item);
    },
    beforeDestroy() {
      if (this.unfollow) this.unfollow();
      if (this.eye) { this.eye.disconnect(); document.removeEventListener('visibilitychange', this.again); }
    },
    watch: { shut(v) { if (!v) keepCopy(this.buffer, this.message); if (!v && !this.gone && !this.img && !this.got) this.begin(); } },
    methods: {
      begin() { // in privato la foto compare da sola, da qualunque sito arrivi
        if (!this.auto) return;
        if (this.item.kind === 'image') this.show();
        else if (this.item.kind === 'page') this.find(null);
      },
      gif() { if (!this.own) gifCame(this.buffer, this.message); },
      adult() { BK.minors.ask(); },
      seen() { if (!this.own) BK.receipts.seen(this.buffer, this.message); },
      closed() { BK.receipts.dropped(this.buffer, this.message); }, // anche se intanto si e' cambiata chat
      lost() { BK.receipts.gone(this.buffer, this.message); },
      loaded() {
        this.fit();
        // vista quando e' davvero sullo schermo, non solo caricata piu' in su o in un'altra scheda del browser
        if (this.own || this.eye || !this.$refs.photo) return;
        this.eye = new IntersectionObserver((x) => {
          if (document.hidden || !x.some((e) => e.isIntersecting)) return;
          this.eye.disconnect();
          this.seen();
        }, { threshold: 0.5 });
        this.eye.observe(this.$refs.photo);
        this.again = () => { if (!document.hidden && this.$refs.photo) { this.eye.unobserve(this.$refs.photo); this.eye.observe(this.$refs.photo); } };
        document.addEventListener('visibilitychange', this.again);
      },
      discard() {
        this.drop('Scartata');
        discard(this.buffer, this.message, () => { this.gone = ''; this.begin(); });
      },
      async find(tap) {
        this.busy = true;
        this.error = '';
        try { this.got = await photoOf(this.item.url, !tap); } catch (e) { if (tap) this.error = why(e); }
        this.busy = false;
      },
      drop(why) { // via dallo schermo e dalla memoria di questa pagina
        this.img = '';
        this.gone = why;
        const old = cache.get(this.item.src);
        cache.delete(this.item.src);
        BK.forgetVideo(this.item.src);
        if (old) old.then((o) => URL.revokeObjectURL(o.local), () => {});
      },
      keepAudio() {
        BK.savable(this.message).run();
        if (!this.item.read) BK.toast('L\'audio si apre in un\'altra scheda: da lì usa il tasto destro, o i tre puntini del lettore, per salvarlo.'); // SimosNap non lo lascia leggere da qui
      },
      async verify() {
        const { src, once, read } = this.item;
        try {
          BK.verify(once ? '' : src, read ? (await load(src)).blob : null);
        } catch (e) { if (once) this.error = why(e); else BK.verify(src); }
      },
      report(info) {
        const { item, label } = this;
        const sound = info && info.blob && /^audio\//.test(info.type) ? () => BK.saveBlob(info.blob, info.name) : item.kind === 'audio' && item.read ? () => load(item.src).then((f) => BK.saveBlob(f.blob, nameOf(item, label))) : null;
        BK.report({ message: this.message, buffer: this.buffer, item: this.item, info, sound, hide: () => { if (this.item.kind !== 'once') { this.drop('Segnalata'); off(this.buffer, this.message, 'segnalata'); } else if (!info) BKOnce.mark(this.item.once, 'segnalata'); } });
      },
      async show(tap) {
        if (!this.item.read) {
          if (this.item.kind === 'image' && !this.own && noGif().includes('gif')) {
            this.busy = true;
            const r = await BK.checkType({ url: this.item.src });
            this.busy = false;
            if (r.ok && r.type === 'gif') { this.error = 'gif non mostrata'; return; }
            if (!r.ok && !tap) return; // controllo non riuscito: resta il pulsante, decide chi riceve
          }
          this.img = this.item.src;
          return;
        }
        this.busy = true;
        this.error = '';
        try {
          const f = await load(this.item.src);
          if (noGif().includes('gif') && await isGif(f.blob)) { this.error = 'gif non mostrata'; if (this.item.once) this.gif(); }
          else this.img = f.local;
        } catch (e) {
          this.error = why(e);
        }
        this.busy = false;
      },
      fit() {
        const list = this.$el.closest('.kiwi-messagelist');
        if (list && list.scrollHeight - list.scrollTop - list.clientHeight < 260) list.scrollTop = list.scrollHeight;
      },
      answer() { BK.vroom.open(this.buffer, false); },
      async big() { // con tante foto in chat la copia puo' essere uscita dalla memoria
        if (this.item.read) { const f = await load(this.item.src).catch(() => null); if (f && this.img) this.img = f.local; }
        if (this.img) BK.viewer(this.img, nameOf(this.item, this.label));
      },
      async save() { // solo i documenti: pulsante "Scarica"
        this.busy = true;
        this.error = '';
        try {
          if (this.item.read) {
            const { blob } = await load(this.item.src);
            const it = this.item.once ? Object.assign({}, this.item, { ext: BKOnce.extOf(blob.type) }) : this.item; // conta il contenuto, non il nome scritto in chat
            await BK.saveBlob(blob, nameOf(it, this.label));
          }
          else window.open(this.item.src || this.item.url, '_blank', 'noopener');
          this.seen();
        } catch (e) {
          this.error = why(e);
        }
        this.busy = false;
      },
    },
  };

  function nameOf(item, label) {
    return (item.name || label || 'chat-' + item.src.split('/').pop().replace(/\.\w{1,8}$/, '').replace(/[^\w-]/g, '').slice(0, 40)).replace(/\.[a-z0-9]{1,8}$/i, '') + '.' + (item.ext || 'bin');
  }
  // Audio e video non hanno un menu del browser da cui salvarli: la voce sta nel menu del messaggio (react.js).
  BK.savable = (m) => {
    const { item, own, label } = (m && m.bodyTemplateProps) || {};
    if (!item || own || m.bodyTemplateProps.shut()) return null;
    const held = item.kind === 'once' && item.once.kind === 'audio' && BKOnce.held(item.once);
    if (held) return { text: 'Salva l\'audio', run: () => BK.saveBlob(held.blob, held.name) };
    if (item.kind !== 'audio' && item.kind !== 'video') return null;
    if (item.kind === 'video') return { text: 'Scarica il video', run: () => BK.saveVideo(item, nameOf(item, label)).catch((e) => BK.toast('Non salvato: ' + why(e) + '.')) };
    if (!item.read) return { text: 'Apri in un\'altra scheda', run: () => window.open(item.src || item.url, '_blank', 'noopener') };
    return { text: 'Salva l\'audio', run: () => load(item.src).then((f) => BK.saveBlob(f.blob, nameOf(item, label))).catch((e) => BK.toast('Non salvato: ' + why(e) + '.')) };
  };

  // Salvataggio automatico (src/autosave.js): solo foto in privato, mai quelle a una visualizzazione
  async function autosave(item, m) {
    const f = item.kind === 'page' ? await photoOf(item.url) : item;
    const name = `${m.nick.replace(/[^\w-]/g, '_')}-${nameOf(f, '')}`.replace('-chat-', '-');
    if (f.read) {
      const { blob } = await load(f.src);
      if (!(noGif().includes('gif') && await isGif(blob))) await BK.auto.save(blob, name);
      return;
    }
    // SimosNap non lascia leggere le sue foto da un altro sito: la copia passa da cors.dev, come dice l'opzione
    if (await BK.addonSave(f.src, name)) return;
    const blob = await BK.borrow(f.src).catch(() => new Promise((ok) => { setTimeout(ok, 4000); }).then(() => BK.borrow(f.src)));
    if (!(noGif().includes('gif') && await isGif(blob))) await BK.auto.save(blob, name);
  }
  // una volta sola per messaggio; se la foto era chiusa per l'eta' non indicata, quando si apre
  function keepCopy(b, m) {
    const { item, own, shut } = m.bodyTemplateProps || {};
    if (!BK.auto.on || !item || own || !b.isQuery() || !['image', 'page'].includes(item.kind) || (m.tags && (m.tags['bk/saved'] || m.tags['bk/off'])) || shut() || kept.has(m) || BK.isBlocked(m.nick) || BK.passed(b)) return;
    kept.add(m);
    autosave(item, m).catch((e) => BK.auto.failed(why(e), item));
  }
  const kept = new WeakSet();

  // la frase su Better Kiwi Chat (brand.js) sta dopo il link: qui il link diventa la foto, e la frase va sotto
  function split(html) {
    if (!/Better Kiwi Chat/.test(html)) return [html, ''];
    const box = document.createElement('template');
    box.innerHTML = html;
    const all = box.content.textContent;
    let left = BK.brand.strip(all).length;
    if (left === all.length) return [html, ''];
    const walk = document.createTreeWalker(box.content, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const t = walk.currentNode;
      if (left > t.length) { left -= t.length; continue; }
      const r = document.createRange();
      r.setStart(t, left);
      r.setEndAfter(box.content.lastChild);
      const tail = document.createElement('div');
      tail.append(r.extractContents());
      return [box.innerHTML, tail.innerHTML.replace(/^\s*- /, '')];
    }
    return [html, ''];
  }
  const Body = kiwi.Vue.extend({
    components: { Card },
    props: ['buffer', 'message', 'idx', 'ml', 'item', 'auto', 'label', 'secs', 'own', 'shut'],
    data: () => ({ n: 0 }),
    computed: { closed() { return !!this.shut(); } },
    watch: { closed() { this.message.hasRendered = false; this.n += 1; } }, // gli indirizzi tornano, o spariscono
    template: '<div><span :key="n" v-html="parts()[0]"></span><card :item="item" :auto="auto" :label="label" :secs="secs" :own="own" :message="message" :buffer="buffer"/><small v-if="parts()[1]" class="bk-brand" v-html="parts()[1]"></small></div>',
    methods: { parts() { return split(this.ml.formatMessage(this.message)); } },
  });
  kiwi.on('message.new', (ev) => {
    const m = ev && ev.message;
    const b = ev && ev.buffer;
    if (!m || !b || m.ignore || m.bodyTemplate || !['privmsg', 'action', 'notice'].includes(m.type) || !m.nick || m.nick === '*') return;
    const n = b.getNetwork();
    let item = BK.vroom && BK.vroom.is(b, m) ? { kind: 'vroom' } : what(firstLink(String(m.message || '')));
    // per la tutela dei minori conta anche un file su un sito che qui di solito resta un semplice link
    if (!item && n && BK.minors.stopped(n, m.nick) && BK.minors.carries(m.message)) item = { kind: 'link', url: firstLink(m.message) };
    if (!item) return;
    const label = /^File (.{1,80}?) \(/.exec(m.message);
    if (item.once && item.kind === 'file' && label) item.ext = (/\.(pdf|txt)$/i.exec(label[1]) || ['', ''])[1].toLowerCase();
    const own = n && String(m.nick).toLowerCase() === String(n.nick || n.connection.nick).toLowerCase(); // al rientro le chat tornano prima del collegamento, quando n.nick e' ancora vuoto
    if (item.ext && !own && noGif().includes(item.ext)) return; // tipo vietato: ci pensano i blocchi
    const time = /\((\d+):(\d\d)\)/.exec(m.message);
    m.bodyTemplateProps = {
      item,
      own: !!own,
      shut: () => BK.minors.stopped(n, m.nick),
      auto: own || (b.isQuery() && !BK.isBlocked(m.nick) && !BK.passed(b)), // nei canali si apre solo se la tocchi
      label: label ? label[1] : '',
      secs: time ? Number(time[1]) * 60 + Number(time[2]) : 0,
    };
    m.bodyTemplate = Body;
    m.hasRendered = false;
    if (!own && !(m.tags && m.tags['bk/saved']) && FILES.includes(item.kind)) BK.receipts.arrived(b, m);
    if (m.tags && m.tags['bk/off'] === 'tutto') { // scartata prima di un rientro
      m.ignore = true;
      b.message_count += 1;
      return;
    }
    keepCopy(b, m);
  });
});
