// Better Kiwi web - strato di adattamento.
// L'addon parla con le API di Firefox (storage, runtime, downloads, webRequest, tabs).
// Qui le stesse API sono rifatte con quello che una normale pagina web puo' usare,
// cosi' il codice dell'addon resta lo stesso e si aggiorna copiandolo.
(function () {
  'use strict';
  if (window.BK) return;

  const PREFIX = 'bk:';
  const SECRET = 'kbl_secret_v1';
  const KIWI_URL = 'https://kiwiirc.simosnap.com/';
  const PANEL_URL = 'bk-panel://';
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  // ---------------------------------------------------------------- memoria
  // Se la memoria del browser non e' disponibile (o "Ricordami" e' spento per la password)
  // i dati restano solo in questa pagina.
  // Un nick non e' la stessa persona su due reti: amici, bloccati, password e chat sono separati per server.
  // SimosNap usa i nomi di sempre, gli altri aggiungono "@server".
  const HOME = 'simosnap';
  const OWN = new Set(['kbl_state_v2', 'kbl_state_v1', SECRET, 'history_v1', 'filtro_v1']);
  let server = null; // null = SimosNap, altrimenti { id, name, url }
  try { server = JSON.parse(sessionStorage.getItem(PREFIX + 'server') || localStorage.getItem(PREFIX + 'server')); } catch (e) { /* niente memoria */ }
  if (!server || !server.id || server.id === HOME || !/^wss?:\/\//.test(server.url)) server = null;
  const at = (key) => (server && OWN.has(key) ? key + '@' + server.id : key);
  const mem = new Map();
  let keepSecrets = false;
  try { keepSecrets = localStorage.getItem(PREFIX + 'keep') === '1'; } catch (e) { /* niente memoria */ }

  function read(name) {
    const key = at(name);
    let v;
    try {
      const raw = localStorage.getItem(PREFIX + key);
      v = raw === null ? undefined : JSON.parse(raw);
    } catch (e) {
      v = undefined;
    }
    if (name === SECRET) return mem.has(key) ? clone(mem.get(key)) : v;
    return v === undefined ? clone(mem.get(key)) : v;
  }

  function write(name, value) {
    const key = at(name);
    let disk = value;
    if (name === SECRET) {
      mem.set(key, clone(value));
      if (!keepSecrets && value && value.password) {
        disk = Object.assign({}, value);
        delete disk.password;
      }
    }
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(disk));
      if (name !== SECRET) mem.delete(key);
    } catch (e) {
      mem.set(key, clone(value)); // memoria piena o vietata
    }
  }

  const listeners = new Set();
  function notify(changes) {
    for (const f of Array.from(listeners)) {
      setTimeout(() => {
        try { f(clone(changes), 'local'); } catch (e) { console.error('[BK]', e); }
      }, 0);
    }
  }
  window.addEventListener('storage', (ev) => {
    if (!ev.key || !ev.key.startsWith(PREFIX + 'kbl_') || ev.newValue === null) return;
    let key = ev.key.slice(PREFIX.length);
    const name = key.replace(/@.*/, '');
    if (at(name) !== key) return; // dati di un altro server
    key = name;
    if (key === SECRET) return; // la password in memoria di questa scheda vince
    try {
      notify({ [key]: { newValue: JSON.parse(ev.newValue) } });
    } catch (e) { /* valore non leggibile */ }
  });

  const storage = {
    local: {
      get: async (keys) => {
        const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys || {});
        const out = {};
        for (const k of list) {
          const v = read(k);
          if (v !== undefined && v !== null) out[k] = v;
        }
        return out;
      },
      set: async (obj) => {
        const changes = {};
        for (const [k, v] of Object.entries(obj)) {
          changes[k] = { oldValue: read(k), newValue: clone(v) };
          write(k, v);
        }
        notify(changes);
      },
    },
    onChanged: { addListener: (f) => listeners.add(f) },
  };

  // ---------------------------------------------------------------- salvataggio dei file
  // telefono o tablet. Il numero di tocchi da solo non basta: ce l'hanno i portatili con lo schermo touch, e Firefox
  // con la protezione dalle impronte lo dichiara su ogni PC. L'iPad invece si presenta come un Mac.
  const handheld = () => /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && !/Firefox/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const touch = () => (window.matchMedia && matchMedia('(pointer: coarse)').matches) || handheld();
  const baseName = (p) => String(p || 'file').split('/').pop();
  // "KiwiIRC/molestie/x.txt" -> "molestia_x.txt": una pagina web non puo' creare cartelle
  function fileName(p) {
    const n = baseName(p);
    if (/\/molestie\//.test(p)) return 'molestia_' + n;
    if (/\/chat\//.test(p)) return 'chat_' + n;
    return n;
  }

  function clickLink(url, name, newTab) {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener noreferrer';
    if (newTab) a.target = '_blank';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // Testi chiesti dal pannello (esportazioni, backup): su telefono il salvataggio parte solo da un tocco.
  function saveCard(name, onSave, verb, drop) {
    let box = document.getElementById('bk-saves');
    if (!box) {
      box = document.createElement('div');
      box.id = 'bk-saves';
      document.body.appendChild(box);
    }
    const card = document.createElement('div');
    card.className = 'bk-save';
    const label = document.createElement('span');
    label.textContent = name;
    const ok = document.createElement('button');
    ok.type = 'button';
    ok.textContent = verb || 'Salva';
    const no = document.createElement('button');
    no.type = 'button';
    no.className = drop ? 'bk-x bk-word' : 'bk-x';
    no.textContent = drop || '\u00d7';
    no.setAttribute('aria-label', 'Chiudi senza salvare');
    ok.onclick = async () => { if ((await onSave()) !== false) card.remove(); };
    no.onclick = () => card.remove();
    card.append(label, ok, no);
    box.appendChild(card);
    while (box.children.length > 6) box.firstChild.remove();
  }

  // Foto ingrandita. Niente testi ne' pulsanti per salvarla: chi vuole usa il menu del browser sulla foto.
  function viewer(url, name) {
    const old = document.getElementById('bk-viewer');
    if (old) old.remove();
    const v = document.createElement('div');
    v.id = 'bk-viewer';
    v.setAttribute('role', 'dialog');
    v.setAttribute('aria-label', 'Foto ingrandita');
    const img = document.createElement('img');
    img.src = url;
    img.alt = name;
    const x = document.createElement('button');
    x.type = 'button';
    x.textContent = 'Chiudi';
    const close = () => { v.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    x.onclick = close;
    v.onclick = (e) => { if (e.target === v) close(); };
    document.addEventListener('keydown', esc);
    v.append(img, x);
    document.body.appendChild(v);
    x.focus();
  }

  // Una pagina non puo' leggere (ne' quindi salvare) una foto di media.simosnap.com; l'addon per Firefox si'.
  // Se l'addon c'e' e conosce questo sito, mette data-bk-addon="1" su <html> e salva lui.
  let asked = 0;
  function addonSave(url, name) {
    if (document.documentElement.dataset.bkAddon !== '1') return Promise.resolve(false);
    return new Promise((done) => {
      const id = 'bk' + Date.now() + '-' + ++asked;
      const end = (ok) => { clearTimeout(timer); window.removeEventListener('message', heard); done(ok); };
      const heard = (ev) => {
        const d = ev.data;
        if (ev.source === window && ev.origin === location.origin && d && d.__bk === 'addon' && d.id === id) end(d.ok === true);
      };
      const timer = setTimeout(() => end(false), 15000);
      window.addEventListener('message', heard);
      window.postMessage({ __bk: 'page', type: 'save', id, url, name }, location.origin);
    });
  }
  async function saveBlob(blob, name) {
    // iPhone e Android: il menu di condivisione permette "Salva immagine" / "Salva su File"
    if (touch() && navigator.canShare && typeof File === 'function') {
      const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          return true;
        } catch (e) {
          if (e && e.name === 'AbortError') return false;
        }
      }
    }
    const url = URL.createObjectURL(blob);
    clickLink(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }

  const downloads = {
    download: async (o) => {
      const name = fileName(o.filename);
      const local = /^(blob|data):/.test(o.url);
      let blob = null;
      try {
        const r = await fetch(o.url, { credentials: 'omit' });
        if (r.ok) blob = await r.blob();
      } catch (e) {
        blob = null; // il sito non permette la lettura da altre pagine
      }
      if (local && !blob) throw new Error('file non leggibile');
      if (blob && !touch()) {
        await saveBlob(blob, name);
        return 'file';
      }
      if (blob) {
        saveCard(name, () => saveBlob(blob, name));
        return 'scheda';
      }
      saveCard(name, () => { clickLink(o.url, name, true); return true; }, 'Apri');
      return 'a mano';
    },
    showDefaultFolder: () => {},
  };

  // ---------------------------------------------------------------- messaggi tra le parti dell'addon
  const pageSender = { id: 'bk', url: KIWI_URL };
  const panelSender = { id: 'bk', url: PANEL_URL + 'sidebar.html' };
  function bus() {
    const fs = [];
    return {
      add: (f) => fs.push(f),
      send: async (msg, sender) => {
        for (const f of fs) {
          const r = f(clone(msg), sender);
          if (r !== undefined) return clone(await r);
        }
        return undefined;
      },
    };
  }
  const toBackground = bus();
  const toPage = bus();
  const base = {
    id: 'bk',
    getURL: (p) => PANEL_URL + (p || ''),
    getManifest: () => ({ version: BK.version }),
  };

  const BK = {
    version: '0.28.0',
    storage,
    downloads,
    saveCard,
    saveBlob,
    viewer,
    addonSave,
    clickLink,
    touch,
    handheld,
    background: (m) => toBackground.send(m, pageSender),
    keepsData: () => keepSecrets,
    isKnown: () => false, // client.js lo sostituisce
    read,
    write,
    // una API per ogni parte dell'addon, come in Firefox
    backgroundApi: {
      storage, downloads,
      runtime: Object.assign({ onMessage: { addListener: toBackground.add } }, base),
      webRequest: { onBeforeRequest: { addListener: () => {} } }, // una pagina non puo' fermare la rete
    },
    bridgeApi: {
      storage,
      runtime: Object.assign({ onMessage: { addListener: toPage.add }, sendMessage: (m) => toBackground.send(m, pageSender) }, base),
    },
    panelApi: () => ({
      storage, downloads,
      runtime: Object.assign({ sendMessage: (m) => toBackground.send(m, panelSender) }, base),
      tabs: {
        query: async () => [{ id: 1, windowId: 1 }],
        sendMessage: (id, m) => toPage.send(m, pageSender),
        update: async () => BK.closePanelOnPhone && BK.closePanelOnPhone(),
      },
    }),
    get server() { return server; },
    get home() { return !server; }, // SimosNap: solo li' ci sono avatar, controllo dei nick e caricamenti ufficiali
    get serverName() { return server ? server.name : 'SimosNap'; },
    // cambia server: chi chiama ricarica la pagina, perche' ogni parte legge i dati all'avvio
    setServer(s) {
      server = s && s.id !== HOME ? { id: s.id, name: s.name, url: s.url } : null;
      const text = JSON.stringify(server || { id: HOME });
      try { sessionStorage.setItem(PREFIX + 'server', text); localStorage.setItem(PREFIX + 'server', text); } catch (e) { /* niente memoria */ }
    },
    // "Ricordami": decide se la password resta sul dispositivo
    keepSecrets(on) {
      const cur = read(SECRET);
      keepSecrets = !!on;
      try {
        if (on) localStorage.setItem(PREFIX + 'keep', '1');
        else localStorage.removeItem(PREFIX + 'keep');
      } catch (e) { /* niente memoria */ }
      if (cur) write(SECRET, cur);
    },
    // tolto "Ricordami": via dal dispositivo anche chat e foto salvate prima
    forgetChats() {
      try {
        for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX + 'history_v1')) localStorage.removeItem(k);
        indexedDB.deleteDatabase('bk-foto');
        indexedDB.deleteDatabase('emoji-picker-element-it');
      } catch (e) { /* niente memoria */ }
    },
    wipe() {
      mem.clear();
      try { indexedDB.deleteDatabase('bk-foto');
        indexedDB.deleteDatabase('bk-files'); // cartella del salvataggio automatico
        indexedDB.deleteDatabase('emoji-picker-element-it'); } catch (e) { /* niente memoria */ }
      try {
        for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX) || /^kbl_/.test(k) || k === 'bk-kiwi') localStorage.removeItem(k);
        for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k);
      } catch (e) { /* niente memoria */ }
    },
  };
  window.BK = BK;
})();

;
// Better Kiwi (SimosNap) - dati e regole comuni a pagina, ponte, background e pannello.
(function (g) {
  'use strict';
  if (g.KBLC) return;

  const H = 3600 * 1000;

  const KEYS = Object.freeze({
    STATE: 'kbl_state_v2',
    STATE_V1: 'kbl_state_v1',
    SETTINGS: 'kbl_settings_v1',
    SECRET: 'kbl_secret_v1',
    STATUS: 'kbl_status_v1',
    FILES: 'kbl_files_v1',
    EVENTS: 'kbl_events_v1',
    DOWNLOADED: 'kbl_downloaded_v1',
    UPLOADS: 'kbl_uploads_v1',
    SENT: 'kbl_sent_v1',
  });

  const KINDS = ['manuale', 'file', 'parola', 'molestia'];

  const KIND_LABEL = {
    manuale: 'A mano',
    file: 'File vietato',
    parola: 'Parola vietata',
    molestia: 'Molestia',
  };

  const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'avif', 'heic', 'heif', 'tif', 'tiff', 'gif'];
  const VIDEO_EXT = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'wmv', '3gp', 'mpg', 'mpeg'];
  const AUDIO_EXT = ['mp3', 'ogg', 'oga', 'wav', 'm4a', 'flac', 'aac', 'opus', 'weba'];

  const DEFAULT_SETTINGS = Object.freeze({
    version: 1,
    autoRecover: true,
    holdJoins: true,
    blockExts: [],
    autoBlockScope: 'private', // 'private' = solo chat private, 'all' = anche canali
    realTypeCheck: true,
    netBlock: true,
    dlVideo: true,
    dlAudio: true,
    imgPreview: true,
    previewMinutes: 3,
    words: [],
    harassMessage:
      'Avviso automatico: {nick} ({ident}@{host}), i tuoi messaggi del {data} sono stati salvati e ' +
      'verranno segnalati ai moderatori di SimosNap e, se necessario, alle autorità competenti. Ti ho bloccato.',
    // Avviso a chi viene bloccato (manuale e automatico). Segnaposto: {nick} {durata} {motivo} {tipo}
    blockWarn: true,
    blockMessages: {
      manuale:
        'Ti ho bloccato {durata}: ogni altro tuo messaggio verrà ignorato. Se insisti, anche con altri nick, ' +
        'potrei procedere con segnalazioni più pesanti.',
      file: 'I file {tipo} non sono graditi: ti ho bloccato {durata} e ogni altro tuo messaggio verrà ignorato.',
      parola: 'Il tuo messaggio conteneva parole non gradite: ti ho bloccato {durata} e ogni altro tuo messaggio verrà ignorato.',
    },
    hours: { manuale: 48, file: 48, parola: 48, molestia: 168 },
    chatNotices: true,
    sendGapMs: 800,
    uploadStyle: 'codice', // 'codice' | 'senza-https' | 'completo'
    uploadHours: 2, // le foto caricate su ImgBB si cancellano da sole dopo queste ore (0 = mai)
    setupDone: false,
  });

  const MIN_HOURS = 48;
  // tipi di file proposti nelle impostazioni (nessuno è attivo di base)
  const SUGGESTED_EXTS = ['gif', 'gifv', 'exe', 'scr', 'bat', 'cmd', 'apk', 'vbs', 'js', 'zip', 'rar'];
  const OLD_HARASS = 'Avviso automatico: {nick} ({ident}@{host}), i tuoi messaggi del {data} sono stati salvati e ' +
    'verranno segnalati ai moderatori di SimosNap e, se necessario, alle autorita competenti. Sei stato bloccato.';

  function clone(o) {
    return JSON.parse(JSON.stringify(o));
  }

  function str(v, max) {
    return typeof v === 'string' ? v.slice(0, max) : '';
  }

  function num(v) {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }

  function cleanExt(e) {
    return String(e || '')
      .toLowerCase()
      .replace(/^\./, '')
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 8);
  }

  function normText(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function hoursValue(v, def) {
    if (v === 0 || v === '0') return 0; // per sempre
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0) return def;
    return Math.min(Math.max(n, MIN_HOURS), 24 * 365);
  }

  function sanitizeSettings(s) {
    const d = DEFAULT_SETTINGS;
    s = s && typeof s === 'object' ? s : {};
    const bool = (k) => (typeof s[k] === 'boolean' ? s[k] : d[k]);
    const exts = Array.isArray(s.blockExts) ? s.blockExts.map(cleanExt).filter(Boolean) : d.blockExts.slice();
    const words = Array.isArray(s.words)
      ? s.words.map((w) => normText(w).slice(0, 100)).filter(Boolean)
      : [];
    const h = s.hours && typeof s.hours === 'object' ? s.hours : {};
    let minutes = Math.round(Number(s.previewMinutes));
    if (!Number.isFinite(minutes)) minutes = d.previewMinutes;
    let gap = Math.round(Number(s.sendGapMs));
    if (!Number.isFinite(gap)) gap = d.sendGapMs;
    return {
      version: 1,
      autoRecover: bool('autoRecover'),
      holdJoins: bool('holdJoins'),
      blockExts: Array.from(new Set(exts)).slice(0, 50),
      autoBlockScope: s.autoBlockScope === 'all' ? 'all' : 'private',
      realTypeCheck: bool('realTypeCheck'),
      netBlock: bool('netBlock'),
      dlVideo: bool('dlVideo'),
      dlAudio: bool('dlAudio'),
      imgPreview: bool('imgPreview'),
      previewMinutes: Math.min(Math.max(minutes, 1), 30),
      words: Array.from(new Set(words)).slice(0, 300),
      harassMessage: (s.harassMessage === OLD_HARASS ? d.harassMessage : str(s.harassMessage, 400) || d.harassMessage).replace(/[\r\n]+/g, ' '),
      blockWarn: bool('blockWarn'),
      blockMessages: (() => {
        const bm = s.blockMessages && typeof s.blockMessages === 'object' ? s.blockMessages : {};
        const one = (k) => (str(bm[k], 400) || d.blockMessages[k]).replace(/[\r\n]+/g, ' ');
        return { manuale: one('manuale'), file: one('file'), parola: one('parola') };
      })(),
      hours: {
        manuale: hoursValue(h.manuale, d.hours.manuale),
        file: hoursValue(h.file, d.hours.file),
        parola: hoursValue(h.parola, d.hours.parola),
        molestia: hoursValue(h.molestia, d.hours.molestia),
      },
      chatNotices: bool('chatNotices'),
      uploadStyle: ['codice', 'senza-https', 'completo'].includes(s.uploadStyle) ? s.uploadStyle : d.uploadStyle,
      uploadHours: [0, 1, 2, 6, 24, 168].includes(Number(s.uploadHours)) ? Number(s.uploadHours) : d.uploadHours,
      setupDone: bool('setupDone'),
      sendGapMs: Math.min(Math.max(gap, 500), 5000),
    };
  }

  function sanitizeEntry(e) {
    if (!e || typeof e.mask !== 'string' || !e.mask || e.mask.length > 200) return null;
    return {
      mask: e.mask,
      nicks: Array.isArray(e.nicks)
        ? e.nicks.filter((x) => typeof x === 'string' && x).slice(0, 20).map((x) => x.slice(0, 64))
        : [],
      added: num(e.added),
      expires: num(e.expires),
      kind: KINDS.includes(e.kind) ? e.kind : 'manuale',
      reason: str(e.reason, 200),
      note: str(e.note, 300),
      lastHit: num(e.lastHit),
      transcript: str(e.transcript, 200),
    };
  }

  function sanitizeFriend(f) {
    if (!f || typeof f.nick !== 'string' || !f.nick.trim()) return null;
    return {
      nick: f.nick.trim().slice(0, 64),
      host: str(f.host, 200),
      added: num(f.added),
      note: str(f.note, 300),
    };
  }

  function sanitizeState(s) {
    s = s && typeof s === 'object' ? s : {};
    const entries = (Array.isArray(s.entries) ? s.entries : []).slice(0, 2000).map(sanitizeEntry).filter(Boolean);
    const seen = new Set();
    const uniq = entries.filter((e) => {
      const k = e.mask.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const fseen = new Set();
    const friends = (Array.isArray(s.friends) ? s.friends : [])
      .slice(0, 500)
      .map(sanitizeFriend)
      .filter(Boolean)
      .filter((f) => {
        const k = f.nick.toLowerCase();
        if (fseen.has(k)) return false;
        fseen.add(k);
        return true;
      });
    return {
      version: 2,
      entries: uniq,
      friends,
      myNick: str(s.myNick, 64).trim(),
    };
  }

  // Versione 0.1/0.2 -> 0.3: i blocchi esistenti restano permanenti.
  function migrateV1(v1) {
    if (!v1 || !Array.isArray(v1.entries)) return null;
    return sanitizeState({
      entries: v1.entries.map((e) => Object.assign({}, e, { expires: 0, kind: 'manuale' })),
      friends: [],
      myNick: typeof v1.myNick === 'string' ? v1.myNick : '',
    });
  }

  // Il link in chat (https://media.simosnap.com/files/<codice>/<nome>) apre una pagina HTML di anteprima.
  // Il file vero è https://media.simosnap.com/<codice>/<nome>.
  const MEDIA_RE = /^https:\/\/media\.simosnap\.com\/(?:files\/)?([0-9a-f]{16,64})\/([^/?#]+)$/i;

  function mediaUrl(raw) {
    let u;
    try {
      u = new URL(String(raw || ''));
    } catch (e) {
      return null;
    }
    if (u.protocol !== 'https:' || u.hostname !== 'media.simosnap.com') return null;
    const m = MEDIA_RE.exec(u.origin + u.pathname);
    if (!m) return null;
    let name = m[2];
    try {
      name = decodeURIComponent(name);
    } catch (e) {
      /* nome non decodificabile */
    }
    return {
      direct: 'https://media.simosnap.com/' + m[1] + '/' + m[2],
      viewer: 'https://media.simosnap.com/files/' + m[1] + '/' + m[2],
      code: m[1],
      name,
    };
  }

  // Siti di condivisione immagini usati da chi non può caricare file su Kiwi.
  const IMG_SITES = [
    { name: 'ibb', page: /^(?:www\.)?(?:ibb\.co|imgbb\.com)$/i, direct: /^i\.ibb\.co$/i },
    { name: 'postimg', page: /^(?:www\.)?(?:postimg\.cc|postimages\.org)$/i, direct: /^i\.postimg\.cc$/i },
    { name: 'imgur', page: /^(?:www\.|m\.)?imgur\.com$/i, direct: /^i\.imgur\.com$/i },
    { name: 'catbox', page: /^$/, direct: /^files\.catbox\.moe$/i },
  ];
  const IMG_LINK_RE = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:ibb\.co|imgbb\.com|postimg\.cc|postimages\.org|imgur\.com|catbox\.moe)\/[^\s<>"']+/gi;

  // Formato senza link: "Foto su ibb, codice: AbC123" oppure "Foto su catbox, codice: ab12cd.jpg"
  const IMG_CODE_RE = /\b(?:foto|immagine)(?:\s+(?:e'|è))?\s+su\s+(ibb|catbox)\b[\s,.:;-]*(?:e\s+)?(?:(?:il\s+)?(?:codice|code))?(?:\s+(?:e'|è))?\s*:?\s*(?!(?:codice|code|il)\b)([A-Za-z0-9][A-Za-z0-9._-]{3,60})/gi;

  function codeToUrl(site, code) {
    if (/^ibb$/i.test(site) && /^(?=.*\d)[A-Za-z0-9]{4,20}$/.test(code)) return 'https://ibb.co/' + code;
    if (/^catbox$/i.test(site) && /^[a-z0-9]{4,20}\.[a-z0-9]{2,5}$/i.test(code)) return 'https://files.catbox.moe/' + code;
    return '';
  }

  function imageSite(raw) {
    let s = String(raw || '').trim().replace(/[.,;:!?)\]]+$/, '');
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    let u;
    try {
      u = new URL(s);
    } catch (e) {
      return null;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    u.protocol = 'https:';
    for (const site of IMG_SITES) {
      if (site.direct.test(u.hostname)) return { site: site.name, kind: 'direct', url: u.href };
      if (site.page.test(u.hostname) && u.pathname.length > 1) return { site: site.name, kind: 'page', url: u.href };
    }
    return null;
  }

  function extOf(name) {
    const m = /\.([a-z0-9]{1,8})$/i.exec(String(name || '').trim());
    return m ? m[1].toLowerCase() : '';
  }

  function categoryOf(ext) {
    if (IMAGE_EXT.includes(ext)) return 'immagine';
    if (VIDEO_EXT.includes(ext)) return 'video';
    if (AUDIO_EXT.includes(ext)) return 'audio';
    return 'altro';
  }

  function fmtDuration(ms) {
    if (!(ms > 0)) return 'per sempre';
    const h = Math.round(ms / H);
    if (h < 1) return 'meno di un\'ora';
    if (h < 48) return h + ' ore';
    return Math.round(h / 24) + ' giorni';
  }

  g.KBLC = Object.freeze({
    H,
    KEYS,
    KINDS,
    KIND_LABEL,
    IMAGE_EXT,
    VIDEO_EXT,
    AUDIO_EXT,
    DEFAULT_SETTINGS,
    MIN_HOURS,
    SUGGESTED_EXTS,
    clone,
    normText,
    cleanExt,
    sanitizeSettings,
    sanitizeState,
    sanitizeEntry,
    migrateV1,
    extOf,
    mediaUrl,
    imageSite,
    IMG_LINK_RE,
    IMG_CODE_RE,
    codeToUrl,
    categoryOf,
    fmtDuration,
  });
})(globalThis);

;
(function (browser) {
// Better Kiwi (SimosNap) - ponte tra la pagina di Kiwi e l'estensione.
// Gira nel mondo isolato dei content script: la pagina (page.js) non può usare
// browser.storage né parlare con il background, quindi passa da qui.
(() => {
  'use strict';
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const C = globalThis.KBLC;
  const K = C.KEYS;

  // Messaggi che la pagina può girare al background.
  const BG_TYPES = new Set([
    'download', 'savetext', 'checktype', 'log-file', 'log-event', 'own-url', 'resolve-image', 'image-data', 'upload-image', 'upload-ready',
  ]);

  const post = (msg) =>
    window.postMessage(Object.assign({ __kbl: 'bridge' }, msg), window.location.origin);

  async function loadState() {
    const r = await api.storage.local.get([K.STATE, K.STATE_V1]);
    if (r[K.STATE]) return C.sanitizeState(r[K.STATE]);
    const migrated = C.migrateV1(r[K.STATE_V1]);
    if (migrated) {
      await api.storage.local.set({ [K.STATE]: migrated });
      return migrated;
    }
    return null; // primo avvio
  }

  async function loadSettings() {
    const r = await api.storage.local.get([K.SETTINGS, K.SECRET]);
    const pwd = r[K.SECRET] && typeof r[K.SECRET].password === 'string' ? r[K.SECRET].password : '';
    return { settings: C.sanitizeSettings(r[K.SETTINGS]), hasPassword: !!pwd };
  }

  let actionId = 0;
  const actionWait = new Map();

  window.addEventListener('message', async (ev) => {
    if (ev.source !== window) return;
    const d = ev.data;
    if (!d || d.__kbl !== 'page') return;
    try {
      if (d.type === 'load') {
        const state = await loadState();
        const s = await loadSettings();
        post({ type: 'init', state, settings: s.settings, hasPassword: s.hasPassword });
      } else if (d.type === 'save-state') {
        await api.storage.local.set({ [K.STATE]: C.sanitizeState(d.state) });
      } else if (d.type === 'get-secret') {
        const r = await api.storage.local.get(K.SECRET);
        const pwd = r[K.SECRET] && typeof r[K.SECRET].password === 'string' ? r[K.SECRET].password : '';
        post({ type: 'secret', id: d.id, password: pwd });
      } else if (d.type === 'sent-add' || d.type === 'sent-del') {
        // storico delle foto inviate con il caricamento di SimosNap (tra una sessione e l'altra)
        const r = await api.storage.local.get(K.SENT);
        let list = Array.isArray(r[K.SENT]) ? r[K.SENT] : [];
        const e = d.entry && typeof d.entry === 'object' ? d.entry : {};
        const url = typeof e.url === 'string' && C.mediaUrl(e.url) ? e.url : '';
        if (!url) return;
        const old = list.find((x) => x.url === url);
        if (d.type === 'sent-del') list = list.filter((x) => x.url !== url);
        else if (old) {
          old.at = Date.now();
          const to = String(e.to || '').slice(0, 64);
          if (to && !old.to.includes(to)) old.to = old.to.concat(to).slice(-20);
          list = list.filter((x) => x !== old).concat(old);
        } else {
          list.push({
            url,
            direct: C.mediaUrl(url).direct,
            name: String(e.name || '').slice(0, 200),
            size: Number(e.size) || 0,
            mime: /^image\/[a-z0-9.+-]+$/i.test(e.mime) ? e.mime : '',
            expires: Number(e.expires) || 0,
            at: Date.now(),
            to: e.to ? [String(e.to).slice(0, 64)] : [],
          });
        }
        await api.storage.local.set({ [K.SENT]: list.slice(-150) });
      } else if (d.type === 'get-sent') {
        const r = await api.storage.local.get(K.SENT);
        post({ type: 'sent-list', id: d.id, entries: Array.isArray(r[K.SENT]) ? r[K.SENT] : [] });
      } else if (d.type === 'status') {
        const st = d.status && typeof d.status === 'object' ? d.status : {};
        await api.storage.local.set({ [K.STATUS]: JSON.parse(JSON.stringify(st)) });
      } else if (d.type === 'action-reply') {
        const f = actionWait.get(d.id);
        if (f) {
          actionWait.delete(d.id);
          f(d.res && typeof d.res === 'object' ? JSON.parse(JSON.stringify(d.res)) : { ok: false });
        }
      } else if (d.type === 'bg') {
        const msg = d.msg && typeof d.msg === 'object' ? d.msg : {};
        if (!BG_TYPES.has(msg.type)) return;
        let res = null;
        try {
          res = await api.runtime.sendMessage(msg);
        } catch (e) {
          res = { ok: false, error: String((e && e.message) || e) };
        }
        post({ type: 'bg-reply', id: d.id, res: res || null });
      }
    } catch (e) {
      console.error('[BetterKiwi bridge]', e);
    }
  });

  // Modifiche fatte dal pannello (o da un'altra scheda): avviso la pagina.
  api.storage.onChanged.addListener((changes, area) => {
    if (area && area !== 'local') return;
    if (changes[K.STATE] && changes[K.STATE].newValue) {
      post({ type: 'state-changed', state: C.sanitizeState(changes[K.STATE].newValue) });
    }
    if (changes[K.SETTINGS] || changes[K.SECRET]) {
      loadSettings().then((s) =>
        post({ type: 'settings-changed', settings: s.settings, hasPassword: s.hasPassword })
      );
    }
  });

  // Comandi dal pannello laterale (recupera nick, blocca, ...).
  api.runtime.onMessage.addListener((msg, sender) => {
    if (!msg || msg.type !== 'page-action') return undefined;
    if (!sender || sender.id !== api.runtime.id) return undefined;
    if (!msg.wantReply) {
      post({ type: 'action', action: String(msg.action || ''), args: msg.args || {} });
      return Promise.resolve({ ok: true });
    }
    // azione che aspetta una risposta dalla pagina (es. dove si trova un amico)
    const id = ++actionId;
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        actionWait.delete(id);
        resolve({ ok: false, error: 'Better Kiwi non ha risposto in tempo.' });
      }, 12000);
      actionWait.set(id, (res) => { clearTimeout(t); resolve(res); });
      post({ type: 'action', id, action: String(msg.action || ''), args: msg.args || {} });
    });
  });
})();

})(BK.bridgeApi);

;
(function (browser) {
// Better Kiwi (SimosNap) - script in background.
// 1. Salva in Download/KiwiIRC i file media e in Download/KiwiIRC/molestie le conversazioni.
// 2. Ferma a livello di rete i file dei tipi vietati su media.simosnap.com (tranne i tuoi).
// 3. Controlla il tipo reale di un file leggendo i primi byte.
// 4. Tiene il registro dei file ricevuti e quello delle connessioni.
// 5. Apre e chiude il pannello laterale dall'icona nella barra.
(() => {
  'use strict';
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const C = globalThis.KBLC;
  const H = C.H;
  const K = C.KEYS;

  const HOST = 'media.simosnap.com';
  const KIWI_PREFIX = 'https://kiwiirc.simosnap.com/';
  const FOLDER = 'KiwiIRC';
  const MAX_SEEN = 3000;
  const MAX_FILES = 500;
  const MAX_EVENTS = 300;

  let settings = C.sanitizeSettings(null);
  const ownUrls = new Set();

  api.storage.local.get(K.SETTINGS).then((r) => {
    settings = C.sanitizeSettings(r[K.SETTINGS]);
  });
  api.storage.onChanged.addListener((changes, area) => {
    if (area && area !== 'local') return;
    if (changes[K.SETTINGS]) settings = C.sanitizeSettings(changes[K.SETTINGS].newValue);
  });

  // ---- pannello laterale dall'icona (la chiamata deve restare sincrona)
  if (api.action && api.action.onClicked && api.sidebarAction) {
    api.action.onClicked.addListener(() => {
      api.sidebarAction.toggle();
    });
  }

  // ---- blocco di rete dei tipi vietati
  function pathExt(url) {
    try {
      const segs = new URL(url).pathname.split('/').filter(Boolean);
      let n = segs[segs.length - 1] || '';
      try {
        n = decodeURIComponent(n);
      } catch (e) {
        /* nome non decodificabile */
      }
      return C.extOf(n);
    } catch (e) {
      return '';
    }
  }

  api.webRequest.onBeforeRequest.addListener(
    (details) => {
      if (!settings.netBlock) return {};
      if (ownUrls.has(details.url)) return {};
      const ext = pathExt(details.url);
      if (ext && settings.blockExts.includes(ext)) return { cancel: true };
      return {};
    },
    { urls: ['https://' + HOST + '/*'] },
    ['blocking']
  );

  // ---- nome file sicuro per Windows
  function safeName(raw, maxBase) {
    let n = String(raw || '').normalize('NFC');
    n = n.replace(/[\u0000-\u001f\u007f<>:"/\\|?*\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '_');
    n = n.replace(/\.{2,}/g, '.').replace(/^[.\s]+|[.\s]+$/g, '');
    if (!n) return null;
    const dot = n.lastIndexOf('.');
    let base = dot > 0 ? n.slice(0, dot) : n;
    const ext = dot > 0 ? n.slice(dot) : '';
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)) base = '_' + base;
    if (base.length > (maxBase || 100)) base = base.slice(0, maxBase || 100);
    return base + ext;
  }

  // ---- operazioni sullo storage in fila (niente scritture sovrapposte)
  let chain = Promise.resolve();
  const exclusive = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
  };

  function allowedDownloadExt(ext) {
    if (!ext || settings.blockExts.includes(ext)) return false;
    return C.IMAGE_EXT.includes(ext) || C.VIDEO_EXT.includes(ext) || C.AUDIO_EXT.includes(ext);
  }

  // Accetta il link della chat di SimosNap (/files/<codice>/<nome>, pagina HTML) o quello diretto,
  // e gli indirizzi diretti dei siti di immagini (i.ibb.co, i.postimg.cc, i.imgur.com).
  // Restituisce sempre l'indirizzo diretto del file.
  function checkUrl(raw) {
    const m = C.mediaUrl(raw);
    if (m) return new URL(m.direct);
    const site = C.imageSite(raw);
    if (site && site.kind === 'direct' && /^https:/i.test(String(raw))) return new URL(site.url);
    return null;
  }

  async function fetchText(url, limit) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => ctrl && ctrl.abort(), 10000);
    try {
      const res = await fetch(url, { credentials: 'omit', signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      return text.slice(0, limit || 400000);
    } finally {
      clearTimeout(timer);
    }
  }

  // Da un link di ibb / postimg / imgur ricava l'indirizzo diretto dell'immagine.
  async function handleResolveImage(msg) {
    const site = C.imageSite(msg.url);
    if (!site) return { ok: false, error: 'sito non supportato' };
    let direct = site.kind === 'direct' ? site.url : '';
    if (!direct) {
      try {
        const html = await fetchText(site.url);
        const pats = [
          /<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i,
          /<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:image["']/i,
          /<link[^>]+rel=["']image_src["'][^>]*href=["']([^"']+)["']/i,
        ];
        for (const re of pats) {
          const m = re.exec(html);
          if (m) {
            direct = m[1].replace(/&amp;/g, '&');
            break;
          }
        }
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
    }
    const d = C.imageSite(direct);
    if (!d || d.kind !== 'direct') return { ok: false, error: 'immagine non trovata nella pagina' };
    const u = new URL(d.url);
    let name = u.pathname.split('/').filter(Boolean).pop() || '';
    try {
      name = decodeURIComponent(name);
    } catch (e) {
      /* nome non decodificabile */
    }
    return { ok: true, url: u.href, name: safeName(name) || 'immagine.jpg', site: d.site };
  }

  // Immagine come data: URL, per le anteprime quando la pagina di Kiwi non riesce a caricarla.
  async function handleImageData(msg) {
    const u = checkUrl(msg.url);
    if (!u) return { ok: false, error: 'indirizzo non consentito' };
    try {
      const res = await fetch(u.href, { credentials: 'omit' });
      if (!res.ok) return { ok: false, error: 'HTTP ' + res.status };
      const blob = await res.blob();
      if (blob.size > 10 * 1024 * 1024) return { ok: false, error: 'immagine troppo grande' };
      const data = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
      });
      return { ok: true, data };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  async function handleDownload(msg) {
    const u = checkUrl(msg.url);
    if (!u) return { ok: false, error: 'indirizzo non consentito' };
    const segs = u.pathname.split('/').filter(Boolean);
    let rawName = segs[segs.length - 1] || '';
    try {
      rawName = decodeURIComponent(rawName);
    } catch (e) {
      /* usa il nome non decodificato */
    }
    const name = safeName(rawName);
    const ext = name ? C.extOf(name) : '';
    if (!name || !allowedDownloadExt(ext)) {
      return { ok: false, name: name || rawName, error: 'tipo di file non consentito' };
    }

    return exclusive(async () => {
      const stored = await api.storage.local.get(K.DOWNLOADED);
      const seen = Array.isArray(stored[K.DOWNLOADED]) ? stored[K.DOWNLOADED] : [];
      if (seen.includes(u.href) && !msg.force) return { ok: false, duplicate: true, name };
      if (!seen.includes(u.href)) seen.push(u.href);
      await api.storage.local.set({ [K.DOWNLOADED]: seen.slice(-MAX_SEEN) });
      try {
        const id = await api.downloads.download({
          url: u.href,
          filename: FOLDER + '/' + name,
          conflictAction: 'uniquify',
          saveAs: false,
        });
        return { ok: true, name, id };
      } catch (e) {
        const s2 = await api.storage.local.get(K.DOWNLOADED);
        const cur = Array.isArray(s2[K.DOWNLOADED]) ? s2[K.DOWNLOADED] : [];
        await api.storage.local.set({ [K.DOWNLOADED]: cur.filter((x) => x !== u.href) });
        return { ok: false, name, error: String((e && e.message) || e) };
      }
    });
  }

  // ---- salvataggio delle conversazioni (molestie)
  async function handleSaveText(msg) {
    const text = String(msg.text || '');
    if (!text || text.length > 2000000) return { ok: false, error: 'testo vuoto o troppo lungo' };
    let name = safeName(String(msg.name || 'conversazione') .replace(/\.txt$/i, ''), 120);
    if (!name) name = 'conversazione';
    name += '.txt';
    const sub = msg.folder === 'chat' ? 'chat' : 'molestie'; // solo due cartelle ammesse
    const blob = new Blob(['\ufeff' + text.replace(/\r?\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const id = await api.downloads.download({
        url,
        filename: FOLDER + '/' + sub + '/' + name,
        conflictAction: 'uniquify',
        saveAs: false,
      });
      return { ok: true, name: (sub === 'chat' ? 'chat_' : 'molestia_') + name, id };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  }

  // ---- tipo reale del file dai primi byte
  function detect(b) {
    const s = (i, n) => String.fromCharCode.apply(null, Array.from(b.slice(i, i + n)));
    const hex = (i, n) => Array.from(b.slice(i, i + n)).map((x) => x.toString(16).padStart(2, '0')).join('');
    if (b.length < 4) return 'sconosciuto';
    if (s(0, 4) === 'GIF8') return 'gif';
    if (hex(0, 8) === '89504e470d0a1a0a') return s(33, 31).includes('acTL') ? 'gif' : 'png';
    if (hex(0, 3) === 'ffd8ff') return 'jpg';
    if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return s(12, 4) === 'VP8X' && (b[20] & 2) ? 'gif' : 'webp';
    if (s(0, 4) === 'RIFF' && s(8, 4) === 'WAVE') return 'wav';
    if (s(0, 4) === 'RIFF' && s(8, 4) === 'AVI ') return 'avi';
    if (s(0, 2) === 'BM') return 'bmp';
    if (s(4, 4) === 'ftyp') {
      const brand = s(8, 4).toLowerCase();
      if (/^avis/.test(brand)) return 'gif';
      if (/^avif/.test(brand)) return 'avif';
      if (/^(heic|heix|mif1|msf1)/.test(brand)) return 'heic';
      if (/^m4a/.test(brand)) return 'm4a';
      if (/^qt/.test(brand)) return 'mov';
      return 'mp4';
    }
    if (hex(0, 4) === '1a45dfa3') return 'webm';
    if (s(0, 4) === 'OggS') return 'ogg';
    if (s(0, 4) === 'fLaC') return 'flac';
    if (s(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3';
    if (s(0, 2) === 'MZ') return 'exe';
    if (hex(0, 4) === '504b0304') return 'zip';
    if (s(0, 4) === '%PDF') return 'pdf';
    if (/^\s*<(!doctype|html|head|body|\?xml)/i.test(s(0, 64))) return 'html';
    if (hex(0, 4) === '49492a00' || hex(0, 4) === '4d4d002a') return 'tiff';
    return 'sconosciuto';
  }

  BK.detect = detect;
  const checked = new Map();
  const handleCheckType = BK.checkType = (msg) => {
    if (!checked.has(msg.url)) {
      const p = lookType(msg);
      checked.set(msg.url, p);
      p.then((r) => { if (!r.ok) checked.delete(msg.url); });
      if (checked.size > 200) checked.delete(checked.keys().next().value);
    }
    return checked.get(msg.url);
  };
  async function lookType(msg) {
    const u = checkUrl(msg.url);
    if (!u) return { ok: false, error: 'indirizzo non consentito' };
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => ctrl && ctrl.abort(), 8000);
    try {
      const via = BK.readable(u.href);
      const res = await fetch(via, {
        headers: via === u.href ? { Range: 'bytes=0-63' } : {},
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
        signal: ctrl ? ctrl.signal : undefined,
      });
      if (!res.ok) return { ok: false, error: 'HTTP ' + res.status };
      let bytes;
      if (res.body && res.body.getReader) {
        const reader = res.body.getReader();
        const first = await reader.read();
        bytes = first.value ? first.value.slice(0, 64) : new Uint8Array(0);
        try {
          reader.cancel();
        } catch (e) {
          /* ignora */
        }
      } else {
        bytes = new Uint8Array(await res.arrayBuffer()).slice(0, 64);
      }
      return { ok: true, type: detect(bytes) };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    } finally {
      clearTimeout(timer);
    }
  }

  // ---- registri
  function logFile(entry) {
    if (!entry || typeof entry !== 'object') return Promise.resolve({ ok: false });
    const e = {
      time: Number(entry.time) || Date.now(),
      nick: String(entry.nick || '').slice(0, 64),
      name: String(entry.name || '').slice(0, 200),
      url: checkUrl(entry.url) ? checkUrl(entry.url).href.slice(0, 1000) : '',
      ext: C.cleanExt(entry.ext),
      status: String(entry.status || '').slice(0, 40),
      detail: String(entry.detail || '').slice(0, 200),
    };
    return exclusive(async () => {
      const r = await api.storage.local.get(K.FILES);
      const list = Array.isArray(r[K.FILES]) ? r[K.FILES] : [];
      const i = e.url ? list.findIndex((x) => x.url === e.url) : -1;
      if (i >= 0) list[i] = Object.assign(list[i], { status: e.status, detail: e.detail || list[i].detail });
      else list.push(e);
      await api.storage.local.set({ [K.FILES]: list.slice(-MAX_FILES) });
      return { ok: true };
    });
  }

  function logEvent(entry) {
    if (!entry || typeof entry !== 'object') return Promise.resolve({ ok: false });
    const e = {
      time: Number(entry.time) || Date.now(),
      kind: String(entry.kind || 'info').slice(0, 30),
      text: String(entry.text || '').slice(0, 300),
      ms: Number(entry.ms) || 0,
    };
    return exclusive(async () => {
      const r = await api.storage.local.get(K.EVENTS);
      const list = Array.isArray(r[K.EVENTS]) ? r[K.EVENTS] : [];
      list.push(e);
      await api.storage.local.set({ [K.EVENTS]: list.slice(-MAX_EVENTS) });
      return { ok: true };
    });
  }

  function clearLog(which) {
    const key = which === 'files' ? K.FILES : which === 'events' ? K.EVENTS : null;
    if (!key) return Promise.resolve({ ok: false });
    return exclusive(async () => {
      await api.storage.local.set({ [key]: [] });
      return { ok: true };
    });
  }

  // ---- upload di una foto su ImgBB (serve la chiave gratuita).
  // catbox.moe non accetta più caricamenti anonimi dalle estensioni ("Invalid uploader", 20/12/2026).
  async function imgbbKey() {
    const r = await api.storage.local.get(K.SECRET);
    return (r[K.SECRET] && typeof r[K.SECRET].imgbbKey === 'string' && r[K.SECRET].imgbbKey.trim()) || '';
  }
  function dataUrlToBlob(dataUrl) {
    const m = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(String(dataUrl || ''));
    if (!m) return null;
    const bin = atob(m[2].replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, blob: new Blob([bytes], { type: m[1] }), base64: m[2].replace(/\s+/g, ''), size: bytes.length, type: m[1] };
  }

  // Registro delle foto già caricate (impronta SHA-256 -> link), per non ricaricare la stessa foto.
  async function sha256(bytes) {
    const d = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function loadUploads() {
    const r = await api.storage.local.get(K.UPLOADS);
    const now = Date.now();
    return (Array.isArray(r[K.UPLOADS]) ? r[K.UPLOADS] : []).filter((u) => u && u.hash && (!u.expires || u.expires > now)).slice(-200);
  }

  async function handleUpload(msg) {
    const img = dataUrlToBlob(msg.dataUrl);
    if (!img) return { ok: false, error: 'non è un\'immagine' };
    if (img.size > 16 * 1024 * 1024) return { ok: false, error: 'foto troppo grande (massimo 16 MB)' };
    const name = safeName(String(msg.name || 'foto.jpg'), 80) || 'foto.jpg';
    const r = await api.storage.local.get([K.SECRET, K.SETTINGS]);
    const key = (r[K.SECRET] && typeof r[K.SECRET].imgbbKey === 'string' && r[K.SECRET].imgbbKey.trim()) || '';
    const hours = C.sanitizeSettings(r[K.SETTINGS]).uploadHours;
    try {
      if (key) {
        const hash = await sha256(img.bytes);
        const list = await loadUploads();
        // stessa foto già online per almeno altri 10 minuti: riuso il suo link
        const old = list.find((u) => u.hash === hash && (!u.expires || u.expires - Date.now() > 10 * 60000));
        if (old) return { ok: true, url: old.url, viewer: old.viewer, code: old.code, site: 'ibb', service: 'ImgBB', reused: true, expires: old.expires };
        const fd = new FormData();
        fd.append('key', key);
        fd.append('image', img.base64);
        fd.append('name', name.replace(/\.[^.]+$/, ''));
        if (hours > 0) fd.append('expiration', String(Math.min(Math.max(hours * 3600, 60), 15552000)));
        const res = await fetch('https://api.imgbb.com/1/upload', { method: 'POST', body: fd, credentials: 'omit' });
        const j = await res.json().catch(() => null);
        if (!res.ok || !j || !j.success || !j.data || !j.data.url) {
          const why = (j && j.error && (j.error.message || j.error)) || 'HTTP ' + res.status;
          return { ok: false, error: 'ImgBB: ' + why };
        }
        const viewer = String(j.data.url_viewer || '');
        const code = (/^https:\/\/ibb\.co\/([A-Za-z0-9]+)$/.exec(viewer) || [])[1] || '';
        const expires = hours > 0 ? Date.now() + hours * H : 0;
        list.push({ hash, url: String(j.data.url), viewer, code, expires, at: Date.now() });
        await api.storage.local.set({ [K.UPLOADS]: list.slice(-200) });
        return { ok: true, url: String(j.data.url), viewer, code, site: 'ibb', service: 'ImgBB', expires };
      }
      return { ok: false, needKey: true, error: 'manca la chiave di ImgBB' };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  // Al primo avvio apre la configurazione iniziale in una scheda.
  if (api.runtime.onInstalled) {
    api.runtime.onInstalled.addListener((d) => {
      if (d && d.reason === 'install') {
        api.tabs.create({ url: api.runtime.getURL('sidebar/sidebar.html?setup=1') }).catch(() => {});
      }
    });
  }

  // ---- messaggi
  function trustedSender(sender) {
    if (!sender || sender.id !== api.runtime.id) return null;
    const from = String(sender.url || (sender.tab && sender.tab.url) || '');
    if (from.startsWith(KIWI_PREFIX)) return 'page';
    if (from.startsWith(api.runtime.getURL(''))) return 'panel';
    return null;
  }

  api.runtime.onMessage.addListener((msg, sender) => {
    if (!msg || typeof msg !== 'object') return undefined;
    const who = trustedSender(sender);
    if (!who) return undefined;
    switch (msg.type) {
      case 'download':
        return handleDownload({ url: msg.url, force: who === 'panel' && !!msg.force });
      case 'savetext':
        return handleSaveText(msg);
      case 'checktype':
        return handleCheckType(msg);
      case 'upload-ready':
        return imgbbKey().then((k) => ({ ok: true, hasKey: !!k }));
      case 'upload-image':
        return handleUpload(msg);
      case 'resolve-image':
        return handleResolveImage(msg);
      case 'image-data':
        return handleImageData(msg);
      case 'log-file':
        return logFile(msg.entry);
      case 'log-event':
        return logEvent(msg.entry);
      case 'own-url':
        if (C.mediaUrl(msg.url)) {
          ownUrls.add(C.mediaUrl(msg.url).direct);
          ownUrls.add(C.mediaUrl(msg.url).viewer);
          if (ownUrls.size > 300) ownUrls.delete(ownUrls.values().next().value);
        }
        return Promise.resolve({ ok: true });
      case 'clear-log':
        return who === 'panel' ? clearLog(msg.which) : undefined;
      case 'open-folder':
        if (who !== 'panel') return undefined;
        try {
          api.downloads.showDefaultFolder();
        } catch (e) {
          /* ignora */
        }
        return Promise.resolve({ ok: true });
      default:
        return undefined;
    }
  });
})();

})(BK.backgroundApi);

;
BK.savedText = (what, saved) => saved.id === 'scheda'
  ? `${what}: il file ${saved.name} \u00e8 pronto, tocca Salva nel riquadro in basso.`
  : `${what}: salvata nei download come ${saved.name}`;

;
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

;
// Better Kiwi (SimosNap) - logica principale, gira dentro la pagina di KiwiIRC.
//
//  1. Lista di blocchi permanente con scadenza (2 giorni, 7 giorni o per sempre), senza limite di voci.
//     I 32 posti SILENCE del server vanno a rotazione ai bloccati più attivi; gli altri li filtra il browser.
//  2. Lista amici: esclusi da tutti i blocchi automatici.
//  3. Blocco automatico di chi manda in privato file dei tipi scelti (gif di base) o parole vietate.
//  4. Molestia: salva la conversazione in Download/KiwiIRC/molestie, manda un avviso e blocca per 7 giorni.
//  5. Recupero del nick dopo una riconnessione: IDENTIFY, RECOVER, NICK, con i JOIN dei canali trattenuti.
//  6. File ricevuti in privato: anteprima con Tieni/Scarta per le immagini, video e audio salvati da soli.
//  7. Pulsanti nella finestra del privato (al posto dell'ignore di Kiwi) e comandi in chat.
(() => {
  'use strict';
  if (window.__kblLoaded) return;
  window.__kblLoaded = true;

  const C = window.KBLC;
  const H = C.H;
  const TAG = '[BetterKiwi]';
  const log = (...a) => console.log(TAG, ...a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let state = C.sanitizeState(null);
  let settings = C.sanitizeSettings(null);
  let hasPassword = false;
  let loaded = false;
  let compiled = [];
  const recentSaves = [];
  const startTime = Date.now();

  // ================================================================ ponte
  function post(msg) {
    window.postMessage(Object.assign({ __kbl: 'page' }, msg), window.location.origin);
  }

  let rpcId = 0;
  const rpcWait = new Map();
  function rpc(type, msg, timeout) {
    const id = ++rpcId;
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        rpcWait.delete(id);
        resolve(null);
      }, timeout || 15000);
      rpcWait.set(id, (res) => {
        clearTimeout(t);
        resolve(res);
      });
      post(Object.assign({ type, id }, msg));
    });
  }
  const bg = (msg, timeout) => rpc('bg', { msg }, timeout);
  const getSecret = () => rpc('get-secret', {}, 5000).then((r) => (r && r.password) || '');

  window.addEventListener('message', (ev) => {
    if (ev.source !== window) return;
    const d = ev.data;
    if (!d || d.__kbl !== 'bridge') return;
    if (d.type === 'init') onInit(d);
    else if (d.type === 'state-changed') onRemoteState(d.state);
    else if (d.type === 'settings-changed') {
      settings = C.sanitizeSettings(d.settings);
      hasPassword = !!d.hasPassword;
      publishStatus();
    } else if (d.type === 'bg-reply' || d.type === 'secret' || d.type === 'sent-list') {
      const f = rpcWait.get(d.id);
      if (f) {
        rpcWait.delete(d.id);
        f(d.type === 'secret' ? { password: d.password } : d.type === 'sent-list' ? { entries: d.entries || [] } : d.res);
      }
    } else if (d.type === 'action') {
      Promise.resolve(onPanelAction(d.action, d.args || {}))
        .catch((e) => ({ ok: false, error: String((e && e.message) || e) }))
        .then((res) => { if (d.id) post({ type: 'action-reply', id: d.id, res: res || { ok: true } }); });
    }
  });

  function onInit(d) {
    if (loaded) return;
    loaded = true;
    if (d.state) state = C.sanitizeState(d.state);
    settings = C.sanitizeSettings(d.settings);
    hasPassword = !!d.hasPassword;
    recompile();
    log('caricato,', state.entries.length, 'blocchi,', state.friends.length, 'amici');
  }

  function save() {
    if (!loaded) return; // mai sovrascrivere lo storage prima di averlo letto
    state = C.sanitizeState(state);
    recompile();
    const json = JSON.stringify(state);
    recentSaves.push(json);
    if (recentSaves.length > 10) recentSaves.shift();
    post({ type: 'save-state', state: JSON.parse(json) });
    publishStatus();
  }

  // Il pannello ha cambiato la lista: applico le differenze anche al server.
  function onRemoteState(s) {
    if (!loaded) return;
    const next = C.sanitizeState(s);
    const json = JSON.stringify(next);
    if (recentSaves.includes(json)) return; // è l'eco di un mio salvataggio
    const before = new Map(state.entries.map((e) => [e.mask.toLowerCase(), e]));
    const after = new Map(next.entries.map((e) => [e.mask.toLowerCase(), e]));
    state = next;
    recompile();
    const c = client();
    for (const [k, e] of before) {
      if (!after.has(k) && onServer.has(k)) {
        onServer.delete(k);
        if (c && c.connected) enqueue('SILENCE -' + e.mask);
      }
    }
    for (const [k, e] of after) {
      if (!before.has(k)) ensureOnServer(e);
    }
    publishStatus();
  }

  let loadTries = 0;
  const loadTimer = setInterval(() => {
    if (loaded) return clearInterval(loadTimer);
    if (++loadTries > 20) {
      clearInterval(loadTimer);
      console.warn(TAG, "nessuna risposta dal ponte: controlla i permessi dell'estensione (about:addons, Permessi).");
      return;
    }
    post({ type: 'load' });
  }, 500);
  post({ type: 'load' });

  // ================================================================ utilita'
  function maskToRegex(mask) {
    const esc = String(mask)
      .toLowerCase()
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    return new RegExp('^' + esc + '$');
  }

  function recompile() {
    compiled = state.entries.map((e) => ({ entry: e, re: maskToRegex(e.mask) }));
  }

  function wideMask(host) {
    const m = /^[^.]+\.([^.]+\.\d+\.\d+\.IP)$/i.exec(host);
    return m ? '*!*@*.' + m[1] : null;
  }

  function net() {
    try {
      const list = kiwi.state.networks || [];
      return list.find((n) => n && n.ircClient) || kiwi.state.getActiveNetwork() || null;
    } catch (e) {
      return null;
    }
  }

  function client() {
    const n = net();
    return (n && n.ircClient) || null;
  }

  function ownNick() {
    if (curNick) return curNick.toLowerCase();
    try {
      return String(client().user.nick || '').toLowerCase();
    } catch (e) {
      return '';
    }
  }

  function userInfo(netId, nick) {
    try {
      const u = kiwi.state.getUser(netId, nick);
      if (u) return { ident: u.username || '', host: u.host || '' };
    } catch (e) {
      /* ignora */
    }
    return { ident: '', host: '' };
  }

  // important = true: compare anche con gli avvisi in chat disattivati
  function say(text, important) {
    if (!settings.chatNotices && !important) {
      log(text);
      return;
    }
    const lines = String(text).split('\n');
    try {
      const buf = kiwi.state.getActiveBuffer();
      for (const l of lines) {
        kiwi.state.addMessage(buf, { time: Date.now(), nick: '*', message: l, type: 'notice' });
      }
    } catch (e) {
      log(text);
    }
  }

  function logEvent(kind, text, ms) {
    bg({ type: 'log-event', entry: { time: Date.now(), kind, text, ms: ms || 0 } });
  }

  function logFile(entry) {
    bg({ type: 'log-file', entry: Object.assign({ time: Date.now() }, entry) });
  }

  function fmtDate(t) {
    const d = new Date(t);
    const p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  // ================================================================ amici
  function friendOf(netId, nick) {
    if (!nick) return null;
    const low = String(nick).toLowerCase();
    const byNick = state.friends.find((f) => f.nick.toLowerCase() === low);
    if (byNick) return byNick;
    const { host } = userInfo(netId, nick);
    if (!host) return null;
    return state.friends.find((f) => f.host && f.host.toLowerCase() === host.toLowerCase()) || null;
  }

  function toggleFriend(n, nick) {
    const f = state.friends.find((x) => x.nick.toLowerCase() === nick.toLowerCase());
    if (f) {
      state.friends = state.friends.filter((x) => x !== f);
      save();
      say(`${nick} tolto dagli amici.`, true);
      return false;
    }
    const { host } = userInfo(n.id, nick);
    state.friends.push({ nick, host, added: Date.now(), note: '' });
    save();
    BK.befriended(nick);
    say(`${nick} aggiunto agli amici: niente blocchi automatici.`, true);
    return true;
  }

  // ================================================================ blocchi
  function matchesBlock(netId, nick) {
    if (!nick || compiled.length === 0) return null;
    const { ident, host } = userInfo(netId, nick);
    const low = String(nick).toLowerCase();
    for (const c of compiled) {
      if (host) {
        if (c.re.test(`${low}!${(ident || '*').toLowerCase()}@${host.toLowerCase()}`)) return c.entry;
      } else if (c.entry.nicks.some((x) => String(x).toLowerCase() === low)) {
        return c.entry; // host sconosciuto: ripiego sul nick salvato
      }
    }
    return null;
  }

  async function findHost(n, nick) {
    const u = userInfo(n.id, nick);
    if (u.host) return u;
    const c = n.ircClient;
    if (typeof c.whois !== 'function') return null;
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve(null), 6000);
      try {
        c.whois(nick, (ev) => {
          clearTimeout(t);
          const host = ev && (ev.hostname || ev.host);
          resolve(host ? { ident: (ev && (ev.ident || ev.username)) || '', host } : null);
        });
      } catch (e) {
        clearTimeout(t);
        resolve(null);
      }
    });
  }

  function wouldHitMe(n, mask) {
    try {
      const me = curNick || n.ircClient.user.nick;
      const u = userInfo(n.id, me);
      if (!u.host) return false;
      const ident = u.ident || n.ircClient.user.username || '*';
      return maskToRegex(mask).test(`${me}!${ident}@${u.host}`.toLowerCase());
    } catch (e) {
      return false;
    }
  }

  function parseDuration(word) {
    const w = String(word || '').toLowerCase();
    if (/^(sempre|perm|permanente|0)$/.test(w)) return 0;
    let m = /^(\d+)\s*(h|ore?)$/.exec(w);
    if (m) return Number(m[1]);
    m = /^(\d+)\s*(g|gg|giorni?|d)$/.exec(w);
    if (m) return Number(m[1]) * 24;
    return null;
  }

  // Blocca un nick o una mask.
  // opts: { kind, hours, reason, wide, quiet, transcript }
  async function blockTarget(n, target, opts) {
    opts = opts || {};
    const kind = C.KINDS.includes(opts.kind) ? opts.kind : 'manuale';
    let hours = opts.hours === undefined || opts.hours === null ? settings.hours[kind] : opts.hours;
    if (hours > 0) hours = Math.max(hours, C.MIN_HOURS);
    const auto = kind === 'file' || kind === 'parola';
    let mask;
    let nick = '';

    if (/[!@]/.test(target)) {
      if (target.includes('!')) mask = target;
      else if (target.startsWith('@')) mask = '*!*' + target;
      else mask = '*!' + target;
    } else {
      nick = target;
      if (nick.toLowerCase() === ownNick()) {
        say('Non puoi bloccare il tuo stesso nick.', true);
        return null;
      }
      const info = await findHost(n, nick);
      if (!info || !info.host) {
        say(
          `Non conosco l'host di ${nick}${opts.reason ? ' (' + opts.reason + ')' : ''}. ` +
            `Fai /whois ${nick} e usa /blocca *!*@host`,
          true
        );
        return null;
      }
      mask = '*!*@' + info.host;
      if (opts.wide) {
        const w = wideMask(info.host);
        if (!w) {
          say(`L'host ${info.host} non ha il formato atteso per il blocco ampio.`, true);
          return null;
        }
        mask = w;
      }
    }

    if (wouldHitMe(n, mask)) {
      say(`Il blocco ${mask} colpirebbe anche te (stesso host). Non l'ho aggiunto.`, true);
      return null;
    }

    const now = Date.now();
    const expires = hours > 0 ? now + hours * H : 0;
    let entry = state.entries.find((e) => e.mask.toLowerCase() === mask.toLowerCase());
    const isNew = !entry;
    if (entry) {
      if (nick && !entry.nicks.some((x) => x.toLowerCase() === nick.toLowerCase())) entry.nicks.push(nick);
      // la scadenza si allunga, non si accorcia mai; "per sempre" vince
      if (entry.expires !== 0 && (expires === 0 || expires > entry.expires)) entry.expires = expires;
      if (kind === 'molestia') entry.kind = 'molestia';
      if (opts.reason) entry.reason = opts.reason;
      if (opts.transcript) entry.transcript = opts.transcript;
    } else {
      entry = {
        mask,
        nicks: nick ? [nick] : [],
        added: now,
        expires,
        kind,
        reason: opts.reason || '',
        note: '',
        lastHit: now,
        transcript: opts.transcript || '',
      };
      state.entries.push(entry);
    }
    // un blocco esplicito toglie l'utente dagli amici
    if (nick && !auto) state.friends = state.friends.filter((f) => f.nick.toLowerCase() !== nick.toLowerCase());
    save();
    entry = state.entries.find((e) => e.mask.toLowerCase() === mask.toLowerCase());
    if (nick && !opts.noWarn) sendBlockWarning(nick, kind, entry.expires ? entry.expires - now : 0, opts);
    ensureOnServer(entry);
    logEvent('blocco', `${isNew ? 'Bloccato' : 'Blocco aggiornato'} ${nick || mask} (${C.KIND_LABEL[kind]}, ${C.fmtDuration(entry.expires ? entry.expires - now : 0)})`);
    if (!opts.quiet) {
      say(
        `${isNew ? 'Bloccato' : 'Blocco aggiornato:'} ${nick || mask}${opts.reason ? ' (' + opts.reason + ')' : ''}, ` +
          `durata ${C.fmtDuration(entry.expires ? entry.expires - now : 0)}. Voci in lista: ${state.entries.length}.` +
          (opts.wide ? '\nAttenzione: blocco ampio, può colpire anche altri utenti.' : ''),
        !auto
      );
    }
    return entry;
  }

  // Messaggio privato a chi viene bloccato (una volta ogni 10 minuti per nick).
  const warnedAt = new Map();
  function blockWarningText(nick, kind, ms, opts) {
    const tpl = settings.blockMessages && settings.blockMessages[kind];
    if (!tpl) return '';
    const durata = ms > 0 ? 'per ' + C.fmtDuration(ms) : 'per sempre';
    return tpl
      .replace(/\{nick\}/g, nick)
      .replace(/\{durata\}/g, durata)
      .replace(/\{motivo\}/g, (opts && opts.reason) || '')
      .replace(/\{tipo\}/g, (opts && opts.ext) || '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .slice(0, 400);
  }
  function sendBlockWarning(nick, kind, ms, opts) {
    if (!settings.blockWarn || !['manuale', 'file', 'parola'].includes(kind)) return;
    if (!/^[^\s,*?!@#:]{1,40}$/.test(nick)) return;
    const c = client();
    if (!c || !c.connected) return;
    const key = nick.toLowerCase();
    if (Date.now() - (warnedAt.get(key) || 0) < 10 * 60000) return;
    const text = blockWarningText(nick, kind, ms, opts);
    if (!text) return;
    warnedAt.set(key, Date.now());
    BK.brand.add(net(), nick, text, 'block').then((all) => BK.brand.post(net(), nick, all, (t) => enqueue(`PRIVMSG ${nick} :${t}`))).then((r) => BK.warned(nick, r.text, net(), say, undefined, r.why));
    logEvent('avviso', `Avviso di blocco mandato a ${nick}`);
  }

  function unblock(matches) {
    const c = client();
    state.entries = state.entries.filter((e) => !matches.includes(e));
    matches.forEach((e) => e.nicks.forEach((x) => warnedAt.delete(x.toLowerCase())));
    for (const e of matches) {
      const k = e.mask.toLowerCase();
      if (onServer.has(k)) {
        onServer.delete(k);
        if (c && c.connected) enqueue('SILENCE -' + e.mask);
      }
    }
    save();
    fillServerSlots();
  }

  function purgeExpired() {
    const now = Date.now();
    const gone = state.entries.filter((e) => e.expires && e.expires <= now);
    if (!gone.length) return;
    unblock(gone);
    for (const e of gone) logEvent('scadenza', `Blocco scaduto: ${e.nicks.join(', ') || e.mask}`);
    say(`Blocchi scaduti e tolti: ${gone.map((e) => e.nicks[0] || e.mask).join(', ')}`);
  }

  // ================================================================ invio al server, distanziato
  let origRaw = null;
  const queue = [];
  let queueBusy = false;
  let lastSent = 0;

  function rawSend(...args) {
    const c = client();
    if (!c) return;
    if (origRaw) origRaw.apply(c, args);
    else c.raw(...args);
  }

  function enqueue(line) {
    return new Promise((resolve) => {
      queue.push({ args: [line], resolve });
      pump();
    });
  }

  function enqueueArgs(args) {
    return new Promise((resolve) => {
      queue.push({ args, resolve });
      pump();
    });
  }

  async function pump() {
    if (queueBusy) return;
    queueBusy = true;
    try {
      while (queue.length) {
        const wait = lastSent + settings.sendGapMs - Date.now();
        if (wait > 0) await sleep(wait);
        const item = queue.shift();
        const c = client();
        if (c && c.connected) {
          rawSend(...item.args);
          lastSent = Date.now();
        }
        item.resolve();
      }
    } finally {
      queueBusy = false;
    }
  }

  // ================================================================ posti SILENCE sul server
  const onServer = new Set(); // mask in minuscolo attive in questa connessione

  function silenceLimit() {
    try {
      return parseInt(client().network.options.SILENCE, 10) || 32;
    } catch (e) {
      return 32;
    }
  }

  const priority = (e) => Math.max(e.lastHit || 0, e.added || 0);

  function ensureOnServer(entry) {
    const c = client();
    if (!entry || !c || !c.connected || !registered) return;
    const k = entry.mask.toLowerCase();
    if (onServer.has(k)) return;
    const limit = silenceLimit();
    if (onServer.size >= limit) {
      // libero il posto del bloccato inattivo da più tempo
      const victims = state.entries
        .filter((e) => onServer.has(e.mask.toLowerCase()))
        .sort((a, b) => priority(a) - priority(b));
      const v = victims[0];
      if (!v || priority(v) > priority(entry)) return;
      onServer.delete(v.mask.toLowerCase());
      enqueue('SILENCE -' + v.mask);
    }
    onServer.add(k);
    enqueue('SILENCE +' + entry.mask);
    publishStatus();
  }

  function fillServerSlots() {
    const limit = silenceLimit();
    const list = state.entries
      .filter((e) => !onServer.has(e.mask.toLowerCase()))
      .sort((a, b) => priority(b) - priority(a));
    for (const e of list) {
      if (onServer.size >= limit) break;
      ensureOnServer(e);
    }
  }

  async function applySilenceAll(force) {
    const c = client();
    if (!c || !c.connected) return;
    const now = Date.now();
    if (!force && now - lastApplied < 5000) return;
    lastApplied = now;
    purgeExpired();
    fillServerSlots();
    const extra = state.entries.length - onServer.size;
    if (onServer.size) {
      say(
        `Blocchi inviati al server: ${onServer.size}` +
          (extra > 0 ? `. Altri ${extra} filtrati dal browser (a rotazione sui ${silenceLimit()} posti del server).` : '.')
      );
    }
  }
  let lastApplied = 0;

  // ================================================================ connessione, nick, JOIN trattenuti
  let curNick = '';
  let registered = false;
  let holding = false;
  let held = [];
  let joinedEarly = [];
  let parted = [];
  let holdTimer = null;
  let recovering = false;
  let lastDisconnect = 0;
  let connectedSince = 0;
  const hooked = new WeakSet();
  const nsWaiters = [];

  const wantNick = () => (state.myNick || '').trim();
  const sameNick = () => !!wantNick() && ownNick() === wantNick().toLowerCase();
  const needRecovery = () => !!wantNick() && settings.autoRecover && !sameNick();

  function lineOf(args) {
    if (args.length === 1 && Array.isArray(args[0])) return args[0].join(' ');
    if (args.length === 1 && args[0] && typeof args[0] === 'object' && args[0].command) {
      return [args[0].command].concat(args[0].params || []).join(' ');
    }
    return args.map((x) => (typeof x === 'string' ? x : Array.isArray(x) ? x.join(' ') : String(x))).join(' ');
  }

  function joinedChannels(n) {
    try {
      return (n.buffers || [])
        .filter((b) => b && typeof b.isChannel === 'function' && b.isChannel() && b.joined)
        .map((b) => b.name);
    } catch (e) {
      return [];
    }
  }

  function startHold() {
    holding = true;
    held = [];
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => releaseJoins('tempo scaduto'), 45000); // rete di sicurezza
  }

  async function releaseJoins(why) {
    clearTimeout(holdTimer);
    if (!holding && !held.length && !parted.length) return;
    holding = false;
    const list = held;
    held = [];
    if (list.length) log('rientro nei canali:', list.length, why ? '(' + why + ')' : '');
    for (const args of list) await enqueueArgs(args);
    // canali lasciati per il ripiego (JOIN partiti prima che potessi trattenerli)
    const again = parted;
    parted = [];
    for (const ch of again) await enqueue('JOIN ' + ch);
    publishStatus();
  }

  function hookClient(n) {
    const c = n.ircClient;
    if (!c || hooked.has(c)) return;
    hooked.add(c);

    // intercetto i JOIN mandati da Kiwi mentre recupero il nick
    origRaw = c.raw;
    c.raw = function (...args) {
      const line = lineOf(args);
      if (/^JOIN\s/i.test(line)) {
        if (holding) {
          held.push(args);
          return undefined;
        }
        if (registered && Date.now() - connectedSince < 10000) {
          const ch = line.split(/\s+/)[1];
          if (ch) joinedEarly.push(ch);
        }
      }
      return origRaw.apply(c, args);
    };

    // righe in arrivo: mi servono il nick vero (001) e i cambi di nick, prima che Kiwi reagisca
    c.on('raw', (ev) => {
      if (!ev || !ev.from_server || typeof ev.line !== 'string') return;
      onServerLine(ev.line);
    });
    c.on('registered', (ev) => onRegistered(n, ev));
    c.on('notice', (ev) => onNotice(ev));
    c.on('socket close', () => onDisconnect());
    c.on('close', () => onDisconnect());
    if (c.connected && c.user && c.user.nick) {
      curNick = c.user.nick;
      connectedSince = Date.now();
      onRegistered(n, { nick: c.user.nick }); // connessione già attiva quando mi aggancio
    }
  }

  function onServerLine(line) {
    const l = line.replace(/^@\S+\s+/, ''); // via i tag IRCv3
    if (whoisWait.size) onWhoisLine(l);
    if (queryWait.size) onQueryLine(l);
    let m = /^:\S+\s+001\s+(\S+)/.exec(l);
    if (m) {
      curNick = m[1];
      registered = true;
      connectedSince = Date.now();
      onServer.clear();
      joinedEarly = [];
      if (needRecovery() && settings.holdJoins) startHold();
      return;
    }
    m = /^:([^!\s]+)!\S*\s+NICK\s+:?(\S+)/.exec(l);
    if (m && curNick && m[1].toLowerCase() === curNick.toLowerCase()) {
      curNick = m[2];
      publishStatus();
    }
  }

  function onDisconnect() {
    if (!registered) return;
    registered = false;
    lastDisconnect = Date.now();
    onServer.clear();
    logEvent('caduta', 'Connessione persa' + (curNick ? ' (nick ' + curNick + ')' : ''));
    publishStatus();
  }

  function onRegistered(n, ev) {
    if (ev && ev.nick) curNick = ev.nick;
    registered = true;
    if (!connectedSince) connectedSince = Date.now();
    const down = lastDisconnect ? Date.now() - lastDisconnect : 0;
    logEvent(
      'connessione',
      (lastDisconnect ? 'Connessione ripristinata' : 'Connessione riuscita') + ' come ' + curNick + (down ? ' dopo ' + Math.round(down / 1000) + ' s' : ''),
      down
    );
    lastDisconnect = 0;
    log('nick sul server:', curNick);
    publishStatus();
    if (!askedNick && !settings.setupDone) {
      askedNick = true;
      say(
        'Better Kiwi: apri il pannello (pulsante Better Kiwi sopra la lista dei canali) per scegliere le protezioni: ' +
          'file e parole vietati, durata dei blocchi.',
        true
      );
    }
    setTimeout(() => applySilenceAll(false), 1500);
    if (needRecovery()) setTimeout(() => recover(n, false), 2500);
    else setTimeout(() => releaseJoins('nick già giusto'), 300);
  }
  let askedNick = false;

  function onNotice(ev) {
    if (!ev || String(ev.nick || '').toLowerCase() !== 'nickserv') return;
    const text = String(ev.message || '');
    for (const w of nsWaiters.slice()) w(text);
  }

  // Aspetta da NickServ un messaggio che corrisponde a ok o a fail.
  function waitNickServ(ok, fail, timeout) {
    return new Promise((resolve) => {
      const done = (r) => {
        const i = nsWaiters.indexOf(fn);
        if (i >= 0) nsWaiters.splice(i, 1);
        clearTimeout(t);
        resolve(r);
      };
      const fn = (text) => {
        if (fail && fail.test(text)) done({ ok: false, text });
        else if (ok.test(text)) done({ ok: true, text });
      };
      const t = setTimeout(() => done({ ok: false, timeout: true, text: '' }), timeout);
      nsWaiters.push(fn);
    });
  }

  async function waitFor(cond, timeout) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (cond()) return true;
      await sleep(250);
    }
    return cond();
  }

  const RE_IDENT_OK = /accettat|riconosciut|identificat|accepted|identified|recognized/i;
  const RE_IDENT_FAIL = /errat|non valid|incorrect|invalid|denied|non consentit|sconosciut|unknown/i;
  const RE_RECOVER_OK = /fantasma|ghost|disconness|recuperat|rilasciat|recover|released|regained|killed|ripres/i;
  const RE_RECOVER_FAIL = /non consentit|denied|access|password/i;

  async function recover(n, manual) {
    const want = wantNick();
    if (!want) {
      if (manual) say('Imposta prima il tuo nick nel pannello o con /mionick tuonick', true);
      releaseJoins('nessun nick');
      return;
    }
    if (recovering) return;
    const c = n.ircClient;
    if (sameNick()) {
      if (manual) say('Hai già il nick ' + want, true);
      releaseJoins('nick già giusto');
      return;
    }
    recovering = true;
    publishStatus();
    let outcome = '';
    try {
      // ripiego: se sono già nei canali col nick sbagliato, esco e rientro dopo il recupero
      if (!holding && settings.holdJoins) {
        const chans = Array.from(new Set(joinedEarly.concat(joinedChannels(n))));
        joinedEarly = [];
        parted = chans;
        for (const ch of chans) await enqueue('PART ' + ch);
      }
      say(`Il tuo nick è ${curNick}: provo a recuperare ${want}…`);
      const gap = Math.max(settings.sendGapMs, 2000);

      const pwd = hasPassword ? await getSecret() : '';
      if (pwd) {
        const w = waitNickServ(RE_IDENT_OK, RE_IDENT_FAIL, 12000);
        await enqueue(`PRIVMSG NickServ :IDENTIFY ${want} ${pwd}`);
        const r = await w;
        if (!r.ok && !r.timeout) {
          outcome = 'password';
          say('NickServ ha rifiutato la password salvata nel pannello. Controllala e riprova con /recuperanick', true);
          return;
        }
        await sleep(gap);
      }

      if (!c.connected) return;
      const w2 = waitNickServ(RE_RECOVER_OK, RE_RECOVER_FAIL, 12000);
      await enqueue(`PRIVMSG NickServ :RECOVER ${want}`);
      const r2 = await w2;
      if (!r2.ok && !r2.timeout && RE_RECOVER_FAIL.test(r2.text)) {
        outcome = pwd ? 'negato' : 'serve-password';
        say(
          pwd
            ? `NickServ non consente il recupero di ${want}: ${r2.text}`
            : `NickServ chiede di identificarti per recuperare ${want}. Inserisci la password nel pannello e poi usa /recuperanick`,
          true
        );
        return;
      }

      // Anope di solito ti dà il nick da solo dopo RECOVER; altrimenti lo chiedo io
      if (!(await waitFor(sameNick, 4000))) {
        await sleep(1000);
        await enqueue('NICK ' + want);
        await waitFor(sameNick, 6000);
      }
      if (sameNick() && curNick !== want) { await enqueue('NICK ' + want); await waitFor(() => curNick === want, 4000); }
      outcome = sameNick() ? 'ok' : 'fallito';
    } finally {
      recovering = false;
      if (outcome === 'ok') {
        say('Nick recuperato: ' + want, true);
        logEvent('nick', 'Nick recuperato: ' + want);
      } else if (outcome) {
        logEvent('nick', 'Recupero del nick non riuscito (' + outcome + ')');
        if (outcome === 'fallito') say(`Recupero di ${want} non riuscito. Riprova più tardi con /recuperanick`, true);
      }
      await releaseJoins('recupero finito');
      publishStatus();
    }
  }

  // ================================================================ stato per il pannello
  let statusTimer = null;
  function publishStatus() {
    if (statusTimer) return;
    statusTimer = setTimeout(() => {
      statusTimer = null;
      const c = client();
      post({
        type: 'status',
        status: {
          time: Date.now(),
          connected: !!(c && c.connected && registered),
          nick: curNick,
          myNick: wantNick(),
          hasPassword,
          onServer: Array.from(onServer),
          limit: silenceLimit(),
          holding,
          heldJoins: held.length,
          recovering,
          entries: state.entries.length,
        },
      });
    }, 300);
  }

  // ================================================================ filtro messaggi
  const HIDE_TYPES = new Set(['privmsg', 'notice', 'action']);

  function isQuery(buffer) {
    try {
      return !!(buffer && typeof buffer.isQuery === 'function' && buffer.isQuery());
    } catch (e) {
      return false;
    }
  }

  function isOthersMessage(ev) {
    const m = ev && ev.message;
    const b = ev && ev.buffer;
    if (!m || !b || !m.nick || m.nick === '*' || !HIDE_TYPES.has(m.type)) return false;
    return String(m.nick).toLowerCase() !== ownNick();
  }

  function isFresh(m) {
    if (m && m.tags && m.tags['bk/saved']) return false;
    const t = Number(m && m.time);
    return !Number.isFinite(t) || t >= startTime - 60000;
  }

  function fileInfo(raw) {
    const m = C.mediaUrl(raw);
    return m ? { url: m.direct, viewer: m.viewer, name: m.name, ext: C.extOf(m.name) } : null;
  }

  function extractFiles(text) {
    const out = [];
    const re = /https:\/\/media\.simosnap\.com\/[^\s<>"']+/gi;
    let m;
    while ((m = re.exec(String(text || '')))) {
      const info = fileInfo(m[0].replace(/[.,;:!?)\]]+$/, ''));
      if (info && !out.some((x) => x.url === info.url)) out.push(info);
    }
    return out;
  }

  // Link ad altri siti che portano a un tipo vietato: percorso che finisce con .gif (o .gifv per le gif),
  // pagine /gif/ e /gifs/ di qualsiasi sito, e i siti fatti solo di gif.
  const GIF_HOSTS = /(^|\.)(giphy\.com|gph\.is|tenor\.com|redgifs\.com|gfycat\.com|gifs\.com|gifer\.com|gifdb\.com|gifcen\.com|imgflip\.com)$/i;

  function bannedLink(text) {
    // anche senza http(s)://: chi non è registrato toglie il prefisso per far passare il link
    const re = /(?:\bhttps?:\/\/|\b(?=(?:[a-z0-9-]+\.)+[a-z]{2,}\/))[^\s<>"']+/gi;
    let m;
    while ((m = re.exec(String(text || '')))) {
      let u;
      try {
        const raw = m[0].replace(/[.,;:!?)\]]+$/, '');
        u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
      } catch (e) {
        continue;
      }
      if (u.hostname === 'media.simosnap.com') continue; // gestiti come file
      let p = u.pathname;
      try {
        p = decodeURIComponent(p);
      } catch (e) {
        /* tieni il percorso com'e' */
      }
      const ext = C.extOf(p);
      if (ext && settings.blockExts.includes(ext)) return { url: u.href, ext, why: `un link a un file .${ext}` };
      if (settings.blockExts.includes('gif')) {
        if (ext === 'gifv') return { url: u.href, ext: 'gif', why: 'un link a una gif' };
        if (/\/gifs?(\/|$)/i.test(p) || /(^|\.)gifs?\./i.test(u.hostname) || GIF_HOSTS.test(u.hostname)) {
          return { url: u.href, ext: 'gif', why: 'un link a una gif' };
        }
      }
    }
    return null;
  }

  const quietLinks = new Set();
  function extractImageLinks(text) {
    const out = [];
    const re = new RegExp(C.IMG_LINK_RE.source, 'gi');
    let m;
    while ((m = re.exec(String(text || '')))) {
      const site = C.imageSite(m[0]);
      if (site && !out.includes(site.url)) out.push(site.url);
    }
    const reCode = new RegExp(C.IMG_CODE_RE.source, 'gi');
    while ((m = reCode.exec(String(text || '')))) {
      const url = C.codeToUrl(m[1], m[2].replace(/[.,;:!?]+$/, ''));
      if (url && !out.includes(url)) {
        out.push(url);
        quietLinks.add(url); // da un codice: se non è una foto, nessun avviso
      }
    }
    return out;
  }

  function wordHit(text) {
    if (!settings.words.length) return '';
    const t = C.normText(text);
    return settings.words.find((w) => t.includes(w)) || '';
  }

  function autoScopeOk(buffer) {
    return settings.autoBlockScope === 'all' || isQuery(buffer);
  }

  // Decide se un messaggio va nascosto (senza effetti collaterali).
  function hideReason(ev) {
    if (ev && ev.message && ev.message.tags && ev.message.tags['bk/saved']) return '';
    if (!isOthersMessage(ev)) return '';
    const nick = ev.message.nick;
    const netId = ev.buffer.networkid;
    if (matchesBlock(netId, nick)) return 'blocco';
    if (friendOf(netId, nick)) return '';
    if (!autoScopeOk(ev.buffer)) return '';
    if (extractFiles(ev.message.message).some((f) => settings.blockExts.includes(f.ext))) return 'file';
    if (bannedLink(ev.message.message)) return 'file';
    if (wordHit(ev.message.message)) return 'parola';
    return '';
  }

  function maskPassword(ev) {
    // con echo-message il server rimanda anche il nostro IDENTIFY: nascondo la password
    const m = ev && ev.message;
    if (!m || typeof m.message !== 'string' || !/IDENTIFY/i.test(m.message)) return;
    if (String(m.nick || '').toLowerCase() !== ownNick()) return;
    m.message = m.message.replace(/(IDENTIFY\s+\S+\s+)\S+/i, '$1********');
  }

  const processed = new WeakSet();
  const seenKeys = new Set();
  const lastHitSave = { t: 0 };

  function onMessagePrepare(ev) {
    try {
      maskPassword(ev);
      recordPrivate(ev);
      if (hideReason(ev)) ev.message.ignore = true;
      process(ev);
    } catch (e) {
      console.error(TAG, e);
    }
  }

  function onMessageNew(ev) {
    try {
      maskPassword(ev);
      recordPrivate(ev);
      recordSent(ev);
      if (hideReason(ev)) removeFromBuffer(ev);
      process(ev);
    } catch (e) {
      console.error(TAG, e);
    }
  }

  // Kiwi 1.7 non tiene sempre i messaggi in buffer.messages: provo le varie strade.
  function bufferMessages(buf) {
    if (!buf) return [];
    const tries = [
      () => (typeof buf.getMessages === 'function' ? buf.getMessages() : null),
      () => (kiwi.state && typeof kiwi.state.getMessages === 'function' ? kiwi.state.getMessages(buf) : null),
      () => buf.messages,
      () => buf.messages && buf.messages.messages,
    ];
    for (const t of tries) {
      try {
        const r = t();
        if (Array.isArray(r) && r.length) return r;
      } catch (e) {
        /* prova la prossima */
      }
    }
    return Array.isArray(buf.messages) ? buf.messages : [];
  }

  // Copia mia delle chat private (anche dei messaggi nascosti): serve come prova per le molestie.
  const privLog = new Map();
  function recordPrivate(ev) {
    const m = ev && ev.message;
    if (!m || !isQuery(ev.buffer) || !HIDE_TYPES.has(m.type) || typeof m.message !== 'string') return;
    const key = String(ev.buffer.name || '').toLowerCase();
    if (!key) return;
    let list = privLog.get(key);
    if (!list) privLog.set(key, (list = []));
    const item = { time: Number(m.time) || Date.now(), nick: String(m.nick || ''), message: m.message, type: m.type };
    if (list.some((x) => x.time === item.time && x.nick === item.nick && x.message === item.message)) return;
    list.push(item);
    if (list.length > 2000) list.shift();
  }

  function removeFromBuffer(ev) {
    const { message, buffer } = ev;
    const arr = bufferMessages(buffer);
    if (!Array.isArray(arr)) return;
    const i = arr.findIndex((x) => x === message || (x && message.id !== undefined && x.id === message.id));
    if (i >= 0) arr.splice(i, 1);
    try {
      if (arr.length === 0 && isQuery(buffer) && buffer !== kiwi.state.getActiveBuffer()) kiwi.state.removeBuffer(buffer);
    } catch (e) {
      /* ignora */
    }
  }

  // Effetti di un messaggio (una volta sola): aggiornare i blocchi, blocchi automatici, file.
  function process(ev) {
    const m = ev && ev.message;
    if (!m || !ev.buffer) return;
    if (processed.has(m)) return;
    processed.add(m);
    const key = `${m.nick}|${m.time}|${m.message}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    if (seenKeys.size > 2000) seenKeys.delete(seenKeys.values().next().value);

    const own = String(m.nick || '').toLowerCase() === ownNick();
    if (own && isQuery(ev.buffer)) talked.add(String(ev.buffer.name || '').toLowerCase());
    if (own) {
      for (const f of extractFiles(m.message)) {
        bg({ type: 'own-url', url: f.url });
        bg({ type: 'own-url', url: f.viewer });
      }
      return;
    }
    if (!isOthersMessage(ev)) return;
    const nick = String(m.nick);
    const netId = ev.buffer.networkid;

    const blocked = matchesBlock(netId, nick);
    if (blocked) {
      // è attivo: gli do un posto sul server se non ce l'ha
      blocked.lastHit = Date.now();
      if (Date.now() - lastHitSave.t > 60000) {
        lastHitSave.t = Date.now();
        save();
      }
      ensureOnServer(blocked);
      return;
    }
    if (!isFresh(m) || BK.passed(ev.buffer)) return;
    const friend = friendOf(netId, nick);
    const n = net();
    const canAuto = !friend && autoScopeOk(ev.buffer) && n && n.ircClient && n.ircClient.connected;

    const files = extractFiles(m.message);
    const banned = files.find((f) => settings.blockExts.includes(f.ext));
    if (banned && canAuto) {
      for (const f of files) fileSeen.add(f.url);
      logFile({ nick, name: banned.name, url: banned.url, ext: banned.ext, status: 'bloccato', detail: 'tipo vietato' });
      blockTarget(n, nick, { kind: 'file', ext: banned.ext, reason: `ha inviato un file .${banned.ext}` });
      return;
    }
    const link = bannedLink(m.message);
    if (link && canAuto) {
      blockTarget(n, nick, { kind: 'file', ext: link.ext || 'gif', reason: `ha inviato ${link.why}` });
      return;
    }
    const w = wordHit(m.message);
    if (w && canAuto) {
      blockTarget(n, nick, { kind: 'parola', reason: `ha scritto "${w}"` });
      return;
    }
    if (BK.minors.stopped(n, nick)) return;
    if (files.length && isQuery(ev.buffer)) {
      handleFiles(n, nick, files, !!friend).catch((e) => console.error(TAG, e));
    }
    const links = isQuery(ev.buffer) ? extractImageLinks(m.message) : [];
    if (links.length) handleImageLinks(n, nick, links, !!friend).catch((e) => console.error(TAG, e));
  }

  // ================================================================ file ricevuti (solo privati)
  const fileSeen = new Set();
  const dlStamps = [];

  function rateOk() {
    const now = Date.now();
    while (dlStamps.length && now - dlStamps[0] > 60000) dlStamps.shift();
    if (dlStamps.length >= 20) return false;
    dlStamps.push(now);
    return true;
  }

  async function download(f, nick) {
    const res = await bg({ type: 'download', url: f.url }, 30000);
    if (res && res.ok) {
      say(`Salvato: ${res.name}${nick ? ' (da ' + nick + ')' : ''}`);
      logFile({ nick, name: f.name, url: f.url, ext: f.ext, status: 'salvato' });
      return true;
    }
    if (res && res.duplicate) return false;
    say(`Download non riuscito: ${f.name} (${(res && res.error) || 'nessuna risposta'})`, true);
    logFile({ nick, name: f.name, url: f.url, ext: f.ext, status: 'errore', detail: (res && res.error) || '' });
    return false;
  }

  const linkSeen = new Set();

  // Foto condivise con ibb, postimg o imgur: ricavo il file vero e lo tratto come gli altri.
  async function handleImageLinks(n, nick, links, friend) {
    for (const link of links) {
      if (linkSeen.has(link)) continue;
      linkSeen.add(link);
      const r = await bg({ type: 'resolve-image', url: link }, 15000);
      if (!r || !r.ok) {
        if (false) say(`Link immagine non riconosciuto: ${link} da ${nick}${r && r.error ? ' (' + r.error + ')' : ''}`);
        continue;
      }
      await handleFiles(n, nick, [{ url: r.url, viewer: link, name: r.name, ext: C.extOf(r.name), site: r.site }], friend);
    }
  }

  async function handleFiles(n, nick, files, friend) {
    for (const f of files) {
      if (fileSeen.has(f.url)) continue;
      fileSeen.add(f.url);
      if (!rateOk()) {
        say('Troppi file in poco tempo, salto: ' + f.name);
        logFile({ nick, name: f.name, url: f.url, ext: f.ext, status: 'saltato', detail: 'troppi file' });
        continue;
      }
      if (settings.blockExts.includes(f.ext)) {
        if (friend) {
          say(`File di tipo vietato non scaricato: ${f.name} da ${nick}`);
          logFile({ nick, name: f.name, url: f.url, ext: f.ext, status: 'non scaricato', detail: 'tipo vietato (amico)' });
          continue;
        }
        logFile({ nick, name: f.name, url: f.url, ext: f.ext, status: 'bloccato', detail: 'tipo vietato' + (f.site ? ' (' + f.site + ')' : '') });
        await blockTarget(n, nick, { kind: 'file', ext: f.ext, reason: `ha inviato un file .${f.ext}${f.site ? ' tramite ' + f.site : ''}` });
        return;
      }
      let cat = C.categoryOf(f.ext);
      if (settings.realTypeCheck && cat !== 'altro') {
        const r = await bg({ type: 'checktype', url: f.url }, 12000);
        const real = r && r.ok ? r.type : '';
        if (real && real !== 'sconosciuto') {
          if (settings.blockExts.includes(real)) {
            if (friend) {
              logFile({ nick, name: f.name, url: f.url, ext: f.ext, status: 'non scaricato', detail: `in realta è un .${real} (amico)` });
              continue;
            }
            logFile({ nick, name: f.name, url: f.url, ext: f.ext, status: 'bloccato', detail: `in realta è un .${real}` });
            await blockTarget(n, nick, { kind: 'file', ext: real, reason: real === 'gif' ? `ha inviato una gif (file .${f.ext})` : `ha inviato un .${real} travestito da .${f.ext}` });
            return;
          }
          const realCat = C.categoryOf(real);
          if (realCat === 'altro') {
            say(`File sospetto non scaricato: ${f.name} da ${nick} (in realta è un .${real})`, true);
            logFile({ nick, name: f.name, url: f.url, ext: f.ext, status: 'sospetto', detail: `in realta è un .${real}` });
            continue;
          }
          cat = realCat;
        }
      }
      if (cat === 'immagine') {
        if (settings.imgPreview) {
          logFile({ nick, name: f.name, url: f.url, ext: f.ext, status: 'in attesa' });
          const now = kiwi.state.getActiveBuffer();
          if (!now || now.name.toLowerCase() !== nick.toLowerCase()) showPreview(f, nick);
        } else {
          logFile({ nick, name: f.name, url: f.url, ext: f.ext, status: 'ricevuto' });
        }
      } else if ((cat === 'video' && settings.dlVideo) || (cat === 'audio' && settings.dlAudio)) {
        logFile({ nick, name: f.name, url: f.url, ext: f.ext, status: 'ricevuto' });
      } else {
        logFile({ nick, name: f.name, url: f.url, ext: f.ext, status: 'non scaricato' });
      }
    }
  }

  // ================================================================ anteprime Tieni / Scarta
  const MAX_CARDS = 5;
  const cards = [];
  const waiting = [];
  let box = null;
  let counter = null;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function injectStyle() {
    if (document.getElementById('kbl-style')) return;
    const s = document.createElement('style');
    s.id = 'kbl-style';
    s.textContent = [
      '.kiwi-header-option:has(#ignorePlugin){display:none!important}',
      '.kbl-hbtn{cursor:pointer}',
      '.kbl-upload{display:inline-block;padding:0 6px;font-size:1.3em}',
      '.kbl-busy{opacity:.4;pointer-events:none}',
      '.kbl-hbtn.kbl-on i{color:#e25d7a}',
      '.kbl-blocked-query,.kbl-blocked-query *{color:#e0525f!important;text-decoration:line-through!important}',
      '.kbl-blocked-query{opacity:.75}',
      '.kbl-grouped{display:flex!important;flex-direction:column}',
      '.kbl-ghead{cursor:pointer;user-select:none;font-size:11px;letter-spacing:.05em;text-transform:uppercase;opacity:.7;padding:8px 12px 3px}',
      '.kbl-ghead:hover{opacity:1}',
      '.kbl-ghead .kbl-unread{color:#e25d7a;font-weight:bold}',
      '.kbl-hidden{display:none!important}',
      '#kbl-previews{position:fixed;right:16px;bottom:16px;z-index:99999;display:flex;flex-direction:column;gap:8px;align-items:flex-end;font:13px/1.35 sans-serif}',
      '.kbl-card{background:#2b2d31;color:#eee;border:1px solid #555;border-radius:8px;padding:8px;width:240px;box-shadow:0 4px 14px rgba(0,0,0,.4)}',
      '.kbl-card img{display:block;max-width:224px;max-height:160px;margin:0 auto 6px;border-radius:4px;cursor:zoom-in;background:#111}',
      '.kbl-card .kbl-name{word-break:break-all;margin-bottom:6px}',
      '.kbl-card .kbl-row{display:flex;gap:6px;align-items:center}',
      '.kbl-card button{flex:1;border:0;border-radius:4px;padding:5px 0;cursor:pointer;font-weight:bold}',
      '.kbl-keep{background:#3c8d5a;color:#fff}',
      '.kbl-drop{background:#8d3c3c;color:#fff}',
      '.kbl-time{font-size:11px;color:#aaa;min-width:38px;text-align:right}',
      '.kbl-more{background:#2b2d31;color:#ccc;border-radius:6px;padding:4px 8px}',
      '#kbl-zoom{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;cursor:zoom-out}',
      '#kbl-zoom img{max-width:95vw;max-height:95vh}',
      '#kbl-sent{position:fixed;left:50%;transform:translateX(-50%);bottom:70px;z-index:99998;width:min(460px,94vw);max-height:60vh;overflow:auto;background:#2b2d31;color:#eee;border:1px solid #555;border-radius:10px;padding:10px;box-shadow:0 6px 20px rgba(0,0,0,.5);font:13px/1.35 sans-serif}',
      '.kbl-sent-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}',
      '.kbl-sent-x{cursor:pointer;font-size:20px;line-height:1;padding:0 4px}',
      '.kbl-sent-pick{width:100%;border:0;border-radius:6px;padding:8px;background:#3c8d5a;color:#fff;font-weight:bold;cursor:pointer}',
      '.kbl-sent-hint{color:#aaa;font-size:11px;margin:6px 0}',
      '.kbl-sent-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:6px}',
      '.kbl-sent-cell{position:relative}',
      '.kbl-sent-cell img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:6px;cursor:pointer;background:#111;display:block}',
      '.kbl-sent-cell img:hover{outline:2px solid #e25d7a}',
      '.kbl-sent-gone{opacity:.35}',
      '.kbl-sent-del{position:absolute;top:2px;right:4px;cursor:pointer;color:#fff;text-shadow:0 0 3px #000;font-size:16px}',
    ].join('\n');
    (document.head || document.documentElement).appendChild(s);
  }

  function ensureBox() {
    if (box && box.parentNode) return;
    box = el('div');
    box.id = 'kbl-previews';
    counter = el('div', 'kbl-more');
    counter.style.display = 'none';
    box.appendChild(counter);
    document.body.appendChild(box);
  }

  function updateCounter() {
    if (!counter) return;
    counter.textContent = `+${waiting.length} immagini in attesa`;
    counter.style.display = waiting.length ? '' : 'none';
  }

  function showPreview(f, nick) {
    if (typeof document === 'undefined' || !document.body) return;
    injectStyle();
    ensureBox();
    if (cards.length >= MAX_CARDS) {
      waiting.push({ f, nick });
      updateCounter();
      return;
    }
    const card = el('div', 'kbl-card');
    const img = el('img');
    img.src = f.url;
    img.alt = f.name;
    img.onclick = () => zoom(img.src);
    img.onerror = async () => {
      if (img.dataset && img.dataset.kblRetry) return;
      if (img.dataset) img.dataset.kblRetry = '1';
      const r = await bg({ type: 'image-data', url: f.url }, 20000);
      if (r && r.ok) img.src = r.data;
    };
    const name = el('div', 'kbl-name', `${nick}: ${f.name}`);
    const row = el('div', 'kbl-row');
    const keep = el('button', 'kbl-keep', 'Ingrandisci');
    const drop = el('button', 'kbl-drop', 'Scarta');
    const time = el('span', 'kbl-time');
    row.appendChild(keep);
    row.appendChild(drop);
    row.appendChild(time);
    card.appendChild(img);
    card.appendChild(name);
    card.appendChild(row);
    box.insertBefore(card, counter);

    const item = { f, nick, card, timer: null, deadline: Date.now() + settings.previewMinutes * 60000 };
    cards.push(item);
    const tick = () => {
      const left = Math.max(0, item.deadline - Date.now());
      time.textContent = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}`;
      if (left <= 0) close(item, 'scartato', 'tempo scaduto');
    };
    item.timer = setInterval(tick, 1000);
    tick();
    keep.onclick = async () => {
      keep.disabled = true;
      drop.disabled = true;
      close(item, 'vista');
      BK.viewer(f.url, f.name);
    };
    drop.onclick = () => { close(item, 'scartato', 'scartato da te'); BK.discardUrl(f.url, nick); };
  }

  function close(item, status, detail) {
    clearInterval(item.timer);
    const i = cards.indexOf(item);
    if (i < 0) return;
    cards.splice(i, 1);
    if (item.card.parentNode) item.card.parentNode.removeChild(item.card);
    if (status) logFile({ nick: item.nick, name: item.f.name, url: item.f.url, ext: item.f.ext, status, detail });
    if (waiting.length) {
      const next = waiting.shift();
      updateCounter();
      showPreview(next.f, next.nick);
    }
  }

  function closeNick(nick) { // la chat è aperta: la foto si vede li'
    const same = (x) => x.nick.toLowerCase() === nick.toLowerCase();
    for (let i = waiting.length - 1; i >= 0; i--) if (same(waiting[i])) waiting.splice(i, 1);
    updateCounter();
    cards.filter(same).forEach((c) => close(c, 'vista'));
  }

  function closeCard(urls) {
    for (let i = waiting.length - 1; i >= 0; i--) if (urls.includes(waiting[i].f.url)) waiting.splice(i, 1);
    updateCounter();
    cards.filter((c) => urls.includes(c.f.url)).forEach((c) => close(c, 'scartato', 'scartato da te'));
  }

  function zoom(url) {
    const z = el('div');
    z.id = 'kbl-zoom';
    const img = el('img');
    img.src = url;
    z.appendChild(img);
    z.onclick = () => z.parentNode && z.parentNode.removeChild(z);
    document.body.appendChild(z);
  }

  // ================================================================ molestie
  function transcriptOf(n, nick, info, mode) {
    let buf = null;
    try {
      const active = kiwi.state.getActiveBuffer();
      if (active && String(active.name).toLowerCase() === nick.toLowerCase()) buf = active;
      if (!buf) buf = kiwi.state.getBufferByName(n.id, nick);
    } catch (e) {
      buf = null;
    }
    // unisco i messaggi tenuti da Kiwi e la mia copia, senza doppioni, in ordine di tempo
    const seen = new Set();
    const msgs = [];
    const add = (m) => {
      if (!m || typeof m.message !== 'string' || !HIDE_TYPES.has(m.type || 'privmsg')) return;
      const k = `${Number(m.time) || 0}|${m.nick}|${m.message}`;
      if (seen.has(k)) return;
      seen.add(k);
      msgs.push({ time: Number(m.time) || 0, nick: m.nick, message: m.message, type: m.type });
    };
    bufferMessages(buf).forEach(add);
    (privLog.get(nick.toLowerCase()) || []).forEach(add);
    msgs.sort((a, b) => a.time - b.time);
    const exp = mode === 'export';
    const lines = [
      exp ? 'CONVERSAZIONE PRIVATA - SimosNap (Better Kiwi)' : 'SEGNALAZIONE DI MOLESTIA - SimosNap (Better Kiwi)',
      '=============================================',
      `${exp ? 'Conversazione con' : 'Utente segnalato'}: ${nick}`,
      `Ident: ${info.ident || '?'}`,
      `Host (identificativo SimosNap): ${info.host || '?'}`,
      `Mask: ${nick}!${info.ident || '*'}@${info.host || '*'}`,
      `${exp ? 'Esportata da' : 'Segnalato da'}: ${curNick || '?'}`,
      `${exp ? 'Data e ora dell\'esportazione' : 'Data e ora del blocco'}: ${fmtDate(Date.now())}`,
      `Messaggi nella conversazione: ${msgs.length}`,
      '',
      'CONVERSAZIONE',
      '-------------',
    ];
    for (const m of msgs) {
      if (!m || typeof m.message !== 'string') continue;
      const who = m.nick && m.nick !== '*' ? m.nick : '*';
      const t = Number(m.time) ? fmtDate(Number(m.time)) : '?';
      lines.push(m.type === 'action' ? `[${t}] * ${who} ${m.message}` : `[${t}] <${who}> ${m.message}`);
    }
    return lines.join('\n');
  }

  function harassText(nick, info) {
    const d = new Date();
    const data = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    return settings.harassMessage
      .replace(/\{nick\}/g, nick)
      .replace(/\{ident\}/g, info.ident || '*')
      .replace(/\{host\}/g, info.host || '?')
      .replace(/\{data\}/g, data)
      .replace(/[\r\n]+/g, ' ')
      .slice(0, 400);
  }

  async function harass(n, nick) {
    if (!nick || nick.toLowerCase() === ownNick()) return;
    const info = (await findHost(n, nick)) || { ident: '', host: '' };
    if (!info.host) {
      say(`Non conosco l'host di ${nick}: non posso fare la segnalazione completa.`, true);
      return;
    }
    const d = new Date();
    const p = (x) => String(x).padStart(2, '0');
    const fname = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}_${nick}`;
    const text = await BK.brand.sign(n, nick, harassText(nick, info), 'Avviso inviato con');
    const who = await whoisReport(nick);
    await enqueue(`PRIVMSG ${nick} :${text}`);
    const why = await BK.warned(nick, text, n, say);
    const transcript = transcriptOf(n, nick, info) + '\n\n' + who + (why ? '\n\nAVVISO NON ARRIVATO: ' + why + '\n' : '\n\nAVVISO INVIATO il ' + fmtDate(Date.now()) + ', accettato dal server\n') + '--------------\n' + text + '\n';
    const saved = await bg({ type: 'savetext', name: fname, text: transcript }, 20000);
    if (saved && saved.ok) say(BK.savedText('Conversazione', saved), true);
    else say(`Salvataggio della conversazione non riuscito (${(saved && saved.error) || 'nessuna risposta'})`, true);
    await blockTarget(n, nick, {
      kind: 'molestia',
      reason: 'molestia segnalata',
      transcript: saved && saved.ok ? saved.name : '',
    });
  }

  // ================================================================ WHOIS / WHOWAS completi e esportazione
  const queryWait = new Map(); // nick in minuscolo -> { codes, end, lines, notFound, done }
  const QUERY_CODES = ['311', '312', '313', '317', '319', '301', '330', '338', '378', '671', '276', '320', '401', '318', '314', '406', '369'];

  function onQueryLine(l) {
    const m = /^:\S+\s+(\d{3})\s+\S+\s+(\S+)\s*(.*)$/.exec(l);
    if (!m) return;
    const w = queryWait.get(m[2].toLowerCase());
    if (!w || !w.codes.includes(m[1])) return;
    const code = m[1];
    const rest = m[3];
    const trail = rest.includes(':') ? rest.slice(rest.indexOf(':') + 1) : '';
    const p = rest.split(/\s+/);
    const nick = m[2];
    let line = '';
    if (code === '311' || code === '314') line = `${code === '314' ? 'Era' : 'Utente'}: ${nick}!${p[0]}@${p[1]}  (${trail})`;
    else if (code === '312') line = `Server: ${p[0]}${trail ? ' (' + trail + ')' : ''}`;
    else if (code === '313') line = 'Operatore della rete';
    else if (code === '317') {
      const idle = Number(p[0]) || 0;
      const signon = Number(p[1]) || 0;
      line = `Inattivo da: ${Math.floor(idle / 60)} min` + (signon ? `, connesso dal ${fmtDate(signon * 1000)}` : '');
    } else if (code === '319') line = 'Canali: ' + trail.trim();
    else if (code === '301') line = 'Assente: ' + trail;
    else if (code === '330') line = 'Account registrato: ' + p[0];
    else if (code === '671') line = 'Connessione sicura (TLS)';
    else if (code === '401') { w.notFound = true; line = 'Non in linea in questo momento'; }
    else if (code === '406') line = 'Nessuna traccia recente sul server (WHOWAS)';
    else if (code === '318' || code === '369') line = '';
    else line = trail || rest;
    if (line) w.lines.push(line);
    if (w.end.includes(code)) w.done();
  }

  function runQuery(cmd, nick, end) {
    const key = nick.toLowerCase();
    if (queryWait.has(key)) return Promise.resolve(null);
    return new Promise((resolve) => {
      const w = { codes: QUERY_CODES, end, lines: [], notFound: false, done: null };
      const timer = setTimeout(() => w.done(true), 10000);
      w.done = (timeout) => {
        clearTimeout(timer);
        queryWait.delete(key);
        resolve(Object.assign({ timeout: !!timeout }, w));
      };
      queryWait.set(key, w);
      enqueue(`${cmd} ${nick}`);
    });
  }

  async function whoisReport(nick) {
    const out = ['WHOIS ' + nick + ' (' + fmtDate(Date.now()) + ')', '------------------------------'];
    if (!/^[^\s,*?!@#:]{1,40}$/.test(nick)) return out.concat(['nick non valido']).join('\n');
    const c = client();
    if (!c || !c.connected) return out.concat(['Non disponibile: nessuna connessione al server.']).join('\n');
    const r = await runQuery('WHOIS', nick, ['318']);
    if (!r) return out.concat(['Non disponibile.']).join('\n');
    out.push(...(r.lines.length ? r.lines : [r.timeout ? 'Il server non ha risposto.' : 'Nessun dato.']));
    if (r.notFound) {
      const r2 = await runQuery('WHOWAS', nick, ['369']);
      out.push('', 'WHOWAS ' + nick, '------------------------------');
      out.push(...(r2 && r2.lines.length ? r2.lines : ['Nessun dato.']));
    }
    return out.join('\n');
  }

  async function exportChat(n, nick) {
    if (!nick) return;
    const info = (await findHost(n, nick)) || { ident: '', host: '' };
    const who = await whoisReport(nick);
    const d = new Date();
    const p = (x) => String(x).padStart(2, '0');
    const fname = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}_${nick}`;
    const text = transcriptOf(n, nick, info, 'export') + '\n\n' + who + '\n';
    const saved = await bg({ type: 'savetext', name: fname, text, folder: 'chat' }, 20000);
    if (saved && saved.ok) say(BK.savedText(`Chat con ${nick}`, saved), true);
    else say(`Esportazione non riuscita (${(saved && saved.error) || 'nessuna risposta'})`, true);
    return saved;
  }

  // ================================================================ pulsanti nella chat privata
  const hbtn = {};
  BK.page = { friendOf, autoScopeOk, isFresh, findHost, whoisReport, transcriptOf, blockTarget, closeCard, closeNick, hbtn };

  function activeQueryNick() {
    try {
      const b = kiwi.state.getActiveBuffer();
      if (b && isQuery(b)) return b.name;
    } catch (e) {
      /* ignora */
    }
    return '';
  }

  function makeHeaderButton(icon, title, onClick) {
    const a = document.createElement('a');
    a.className = 'kbl-hbtn';
    a.dataset.icon = icon;
    a.title = title;
    const i = document.createElement('i');
    i.setAttribute('aria-hidden', 'true');
    i.className = 'fa ' + icon;
    a.appendChild(i);
    a.onclick = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      const nick = activeQueryNick();
      const n = net();
      if (!nick || !n || !n.ircClient || !n.ircClient.connected) return;
      onClick(n, nick);
      setTimeout(refreshButtons, 200);
    };
    return a;
  }

  function refreshButtons() {
    const nick = activeQueryNick();
    const n = net();
    if (!nick || !n || !hbtn.friend) return;
    const isFriend = state.friends.some((f) => f.nick.toLowerCase() === nick.toLowerCase());
    const isBlocked = !!matchesBlock(n.id, nick);
    hbtn.friend.className = 'kbl-hbtn' + (isFriend ? ' kbl-on' : '');
    hbtn.friend.title = isFriend ? `Togli ${nick} dagli amici` : `Aggiungi ${nick} agli amici`;
    hbtn.block.className = 'kbl-hbtn' + (isBlocked ? ' kbl-on' : '');
    hbtn.block.title = isBlocked ? `Sblocca ${nick}` : `Blocca ${nick} per ${settings.hours.manuale || 'sempre'} ore`;
  }

  // Segna in rosso e barrate, nella lista a sinistra, le chat private di chi è bloccato.
  function labelOf(node) {
    const dn = node.getAttribute && node.getAttribute('data-name');
    if (dn) return dn;
    const lbl = node.querySelector && node.querySelector('[class*="name"]');
    const t = (lbl ? lbl.textContent : node.textContent) || '';
    return t.trim().split(/\s+/)[0] || '';
  }

  function markBlockedQueries() {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
    const n = net();
    if (!n) return;
    const blocked = new Set();
    try {
      for (const b of n.buffers || []) {
        if (isQuery(b) && matchesBlock(n.id, b.name)) blocked.add(String(b.name).toLowerCase());
      }
    } catch (e) {
      return;
    }
    // Kiwi 1.7.1: <div data-name="nick" class="kiwi-statebrowser-channel">
    const nodes = document.querySelectorAll('.kiwi-statebrowser-channel[data-name]');
    for (const node of nodes) {
      const on = blocked.has(labelOf(node).toLowerCase());
      if (node.classList) node.classList.toggle('kbl-blocked-query', on);
      if (on) node.title = 'Bloccato con Better Kiwi';
    }
  }

  // ---- lista MESSAGGI divisa in gruppi con ordine fisso
  const GROUPS = [
    { key: 'amici', label: 'Amici', base: 0 },
    { key: 'conv', label: 'In conversazione', base: 1000 },
    { key: 'nuovi', label: 'Nuovi', base: 2000 },
    { key: 'bloccati', label: 'Bloccati', base: 4000 },
    { key: 'passati', label: 'Ignorati', base: 3000 },
  ];
  const firstSeen = new Map(); // nick in minuscolo -> ordine di arrivo
  let seenCounter = 0;
  const talked = new Set(); // chat in cui hai scritto almeno una volta

  function findDesc(root, cls) {
    const stack = [root];
    while (stack.length) {
      const el = stack.shift();
      if (el !== root && typeof el.className === 'string' && el.className.split(/\s+/).includes(cls)) return el;
      for (const c of el.children || []) stack.push(c);
    }
    return null;
  }

  function hasTalked(n, name) {
    const key = name.toLowerCase();
    if (talked.has(key)) return true;
    const mine = new Set([ownNick(), wantNick().toLowerCase()].filter(Boolean));
    let buf = null;
    try {
      buf = (n.buffers || []).find((b) => String(b.name).toLowerCase() === key) || null;
    } catch (e) {
      buf = null;
    }
    const msgs = bufferMessages(buf).concat(privLog.get(key) || []);
    if (msgs.some((m) => m && HIDE_TYPES.has(m.type || 'privmsg') && mine.has(String(m.nick || '').toLowerCase()))) {
      talked.add(key);
      return true;
    }
    return false;
  }

  let collapsed = new Set();
  try {
    collapsed = new Set(JSON.parse(localStorage.getItem('kbl_collapsed') || '[]'));
  } catch (e) {
    collapsed = new Set();
  }
  const heads = {};

  function groupHead(g) {
    if (heads[g.key]) return heads[g.key];
    const h = document.createElement('div');
    h.className = 'kbl-ghead';
    const icon = document.createElement('i');
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    const count = document.createElement('span');
    count.className = 'kbl-gcount';
    h.appendChild(icon);
    h.appendChild(label);
    h.appendChild(count);
    const all = BK.groupClose(g.key);
    if (all) h.appendChild(all);
    h.onclick = (e) => {
      if (e && e.stopPropagation) e.stopPropagation();
      if (collapsed.has(g.key)) collapsed.delete(g.key);
      else collapsed.add(g.key);
      try {
        localStorage.setItem('kbl_collapsed', JSON.stringify(Array.from(collapsed)));
      } catch (err) {
        /* ignora */
      }
      groupQueries();
    };
    heads[g.key] = { el: h, icon, label, count };
    return heads[g.key];
  }

  function groupQueries() {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
    const n = net();
    const section = document.querySelectorAll('.kiwi-statebrowser-buffers[data-name="queries"]')[0];
    if (!n || !section) return;
    const box = findDesc(section, 'kiwi-statebrowser-buffers-container');
    if (!box) return;
    box.classList.add('kbl-grouped');
    const rows = [];
    for (const wrap of Array.from(box.children || [])) {
      const item = findDesc(wrap, 'kiwi-statebrowser-channel');
      const name = item && item.getAttribute('data-name');
      if (!name) continue;
      const key = name.toLowerCase();
      if (!firstSeen.has(key)) firstSeen.set(key, ++seenCounter);
      let g;
      if (matchesBlock(n.id, key)) g = GROUPS[3];
      else if (BK.passedNick(key)) g = GROUPS[4];
      else if (state.friends.some((f) => f.nick.toLowerCase() === key)) g = GROUPS[0];
      else if (hasTalked(n, key)) g = GROUPS[1];
      else g = GROUPS[2];
      const active = !!(item.classList && item.classList.contains('kiwi-statebrowser-channel-active'));
      const unread = !!findDesc(wrap, 'kiwi-statebrowser-channel-label');
      rows.push({ wrap, g, pos: firstSeen.get(key), active, unread });
    }
    rows.sort((a, b) => a.g.base + a.pos - (b.g.base + b.pos));
    let order = 0;
    for (const g of GROUPS) {
      const mine = rows.filter((r) => r.g === g);
      const head = groupHead(g);
      if (head.el.parentNode !== box) box.appendChild(head.el);
      head.el.style.display = mine.length ? '' : 'none';
      head.el.style.order = String(order++);
      const closed = collapsed.has(g.key) !== (g.key === 'passati');
      head.icon.className = 'fa ' + (closed ? 'fa-caret-right' : 'fa-caret-down');
      head.label.textContent = ' ' + g.label;
      const unread = mine.filter((r) => r.unread).length;
      head.count.textContent = ` (${mine.length})` + (closed && unread ? ` \u2022 ${unread} da leggere` : '');
      head.count.className = 'kbl-gcount' + (closed && unread ? ' kbl-unread' : '');
      for (const r of mine) {
        r.wrap.style.order = String(order++);
        r.wrap.classList.toggle('kbl-hidden', closed && !r.active);
        r.wrap.classList.toggle('kbl-gstart', false);
      }
    }
  }

  // ---- pulsante di upload delle foto (per chi non può usare il caricatore di Kiwi)
  function fileToDataUrl(file) {
    return file.arrayBuffer().then((buf) => {
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
      }
      return `data:${file.type || 'image/jpeg'};base64,${btoa(bin)}`;
    });
  }

  function insertIntoInput(text) {
    try {
      const ed =
        document.querySelector('.kiwi-ircinput-editor') ||
        document.querySelector('.kiwi-controlinput [contenteditable="true"]') ||
        document.querySelector('.kiwi-controlinput textarea, .kiwi-controlinput input[type="text"]');
      if (!ed) return false;
      ed.focus();
      if (ed.isContentEditable) {
        const ok = document.execCommand && document.execCommand('insertText', false, text);
        if (!ok) ed.textContent = (ed.textContent || '') + text;
        ed.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        ed.value = (ed.value || '') + text;
        ed.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  let uploading = false;
  async function uploadFile(file) {
    if (!file || BK.minors.refuse(kiwi.state.getActiveBuffer())) return;
    if (!/^image\//.test(file.type || '')) return say('Puoi caricare solo immagini.', true);
    if (file.size > 16 * 1024 * 1024) return say('Foto troppo grande: massimo 16 MB.', true);
    if (uploading) return;
    uploading = true;
    if (hbtn.upload) hbtn.upload.classList.add('kbl-busy');
    say(`Carico ${file.name}…`, true);
    try {
      const dataUrl = await fileToDataUrl(file);
      const r = await bg({ type: 'upload-image', dataUrl, name: file.name }, 120000);
      if (!r || !r.ok) {
        if (r && r.needKey) say('Per caricare foto serve la chiave gratuita di ImgBB: apri il pannello Better Kiwi > Impostazioni > Chiave ImgBB. Come ottenerla è spiegato in "Rifai la configurazione iniziale".', true);
        else say(`Caricamento non riuscito: ${(r && r.error) || 'nessuna risposta'}`, true);
        return;
      }
      let link;
      const left = r.expires ? r.expires - Date.now() : 0;
      const online = r.expires ? ` (online per ${left < 90 * 60000 ? 'circa ' + Math.max(1, Math.round(left / 60000)) + ' minuti' : C.fmtDuration(left)})` : '';
      if (r.reused) say('Questa foto era già su ImgBB: riuso lo stesso codice invece di caricarla di nuovo.', true);
      if (settings.uploadStyle === 'codice' && r.code) {
        link = `Foto su ibb, codice: ${r.code} - per vederla scrivi nel browser ibb.co/ seguito dal codice${online}`;
      }
      else if (settings.uploadStyle === 'completo') link = r.url;
      else link = r.url.replace(/^https?:\/\//i, '');
      if (insertIntoInput(link + ' ')) {
        say(`Foto caricata su ${r.service}: il messaggio è nel campo di scrittura, premi Invio per mandarlo.`, true);
      } else {
        say(`Foto caricata su ${r.service}. Copia e manda: ${link}`, true);
      }
      logEvent('upload', `Foto caricata su ${r.service}: ${link}`);
    } finally {
      uploading = false;
      if (hbtn.upload) hbtn.upload.classList.remove('kbl-busy');
    }
  }

  async function pickAndUpload() {
    const ready = await bg({ type: 'upload-ready' }, 5000);
    if (!ready || !ready.hasKey) {
      say('Per caricare foto serve la chiave gratuita di ImgBB: apri il pannello Better Kiwi > Impostazioni > Chiave ImgBB. Come ottenerla è spiegato in "Rifai la configurazione iniziale".', true);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    input.onchange = () => {
      const f = input.files && input.files[0];
      if (input.parentNode) input.parentNode.removeChild(input);
      uploadFile(f).catch((e) => say('Errore: ' + e.message, true));
    };
    document.body.appendChild(input);
    input.click();
  }

  // ================================================================ foto inviate con SimosNap: storico e invio rapido
  // Il plugin di SimosNap carica subito le foto incollate nel campo di scrittura (evento buffer.paste)
  // e manda "Uploaded file: <link>" con il tag +kiwiirc.com/fileuploader. Rimandare lo stesso messaggio
  // a un'altra chat è istantaneo: niente nuovo caricamento.
  const UPLOAD_PREFIX = 'Uploaded file: ';
  const FU_TAG = '+kiwiirc.com/fileuploader';

  function recordSent(ev) {
    const m = ev && ev.message;
    const b = ev && ev.buffer;
    if (!m || !b || typeof m.message !== 'string' || !m.nick) return;
    if (m.nick.toLowerCase() !== ownNick()) return;
    const u = /https:\/\/media\.simosnap\.com\/files\/\S+/i.exec(m.message);
    if (!u) return;
    const md = C.mediaUrl(u[0]);
    if (!md) return;
    let info = {};
    try {
      const t = m.tags && m.tags[FU_TAG];
      info = t ? (typeof t === 'string' ? JSON.parse(t) : t) : {};
    } catch (e) {
      info = {};
    }
    const mime = String(info.type || '');
    if (C.categoryOf(C.extOf(md.name)) !== 'immagine' && !/^image\//i.test(mime)) return;
    post({ type: 'sent-add', entry: { url: md.viewer, name: md.name, size: info.size, mime, expires: info.expires, to: String(b.name || '') } });
  }

  function expiresMs(e) {
    const x = Number(e.expires) || 0;
    if (!x) return 0;
    return x < 1e12 ? x * 1000 : x;
  }

  function canShareHere() {
    try {
      const b = kiwi.state.getActiveBuffer();
      return b && (b.isQuery() || b.isChannel()) && !BK.minors.refuse(b) ? b : null;
    } catch (e) {
      return null;
    }
  }

  function resendPhoto(e) {
    const b = canShareHere();
    if (!b || typeof b.say !== 'function') {
      say('Apri prima la chat a cui vuoi mandare la foto.', true);
      return false;
    }
    const info = { size: Number(e.size) || 0, type: e.mime || 'image/' + (C.extOf(e.name) || 'jpeg') };
    if (e.expires) info.expires = Number(e.expires);
    b.say(UPLOAD_PREFIX + e.url, { tags: { [FU_TAG]: JSON.stringify(info) } });
    say(`Foto rimandata a ${b.name}: ${e.name}`);
    return true;
  }

  // Simula l'incolla di una foto nel campo di scrittura: stesso percorso veloce del copia e incolla.
  function pasteFiles(files) {
    if (!kiwi.fileuploader) {
      say('Il caricamento di file di SimosNap non è disponibile: serve il nick registrato e identificato.', true);
      return false;
    }
    if (!canShareHere()) {
      say('Apri prima la chat a cui vuoi mandare la foto.', true);
      return false;
    }
    const list = Array.from(files || []).filter((f) => /^image\//i.test(f.type));
    if (!list.length) return false;
    const ev = {
      clipboardData: {
        files: list,
        types: ['Files'],
        items: list.map((f) => ({ kind: 'file', type: f.type, getAsFile: () => f })),
        getData: () => '',
      },
      preventDefault() {},
      stopPropagation() {},
    };
    kiwi.emit('buffer.paste', ev);
    return true;
  }

  function quickPick() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.style.display = 'none';
    input.onchange = () => {
      if (pasteFiles(input.files)) closeSentBox();
      if (input.parentNode) input.parentNode.removeChild(input);
    };
    document.body.appendChild(input);
    input.click();
  }

  let sentBox = null;
  function closeSentBox() {
    if (sentBox && sentBox.parentNode) sentBox.parentNode.removeChild(sentBox);
    sentBox = null;
  }

  async function toggleSentBox() {
    if (sentBox) return closeSentBox();
    injectStyle();
    sentBox = el('div');
    sentBox.id = 'kbl-sent';
    const head = el('div', 'kbl-sent-head');
    head.appendChild(el('b', '', 'Foto: invio rapido'));
    const x = el('a', 'kbl-sent-x', '\u00d7');
    x.title = 'Chiudi';
    x.onclick = closeSentBox;
    head.appendChild(x);
    sentBox.appendChild(head);
    const pick = el('button', 'kbl-sent-pick', 'Scegli foto dal computer');
    pick.onclick = quickPick;
    sentBox.appendChild(pick);
    sentBox.appendChild(el('div', 'kbl-sent-hint',
      'Vengono caricate come quando le incolli. Le foto già inviate restano qui sotto: un clic le rimanda alla chat aperta, senza ricaricarle.'));
    const grid = el('div', 'kbl-sent-grid');
    sentBox.appendChild(grid);
    document.body.appendChild(sentBox);
    const box0 = sentBox;
    const r = await rpc('get-sent', {}, 5000);
    if (sentBox !== box0) return;
    const now = Date.now();
    const entries = ((r && r.entries) || []).filter((e) => !expiresMs(e) || expiresMs(e) > now).reverse();
    if (!entries.length) grid.appendChild(el('div', 'kbl-sent-hint', 'Nessuna foto inviata finora.'));
    for (const e of entries) {
      const cell = el('div', 'kbl-sent-cell');
      const img = el('img');
      img.src = e.direct;
      img.alt = '';
      img.loading = 'lazy';
      img.onerror = () => {
        cell.classList.add('kbl-sent-gone');
        cell.title = e.name + ' - non più disponibile su SimosNap';
      };
      cell.title = `${e.name}\ninviata il ${fmtDate(e.at)}${e.to && e.to.length ? ' a ' + e.to.join(', ') : ''}\nClic: rimanda alla chat aperta`;
      img.onclick = () => {
        if (cell.classList.contains('kbl-sent-gone')) {
          say('Questa foto non è più disponibile su SimosNap: caricala di nuovo.', true);
          return;
        }
        resendPhoto(e);
      };
      const del = el('a', 'kbl-sent-del', '\u00d7');
      del.title = 'Togli dallo storico';
      del.onclick = () => {
        post({ type: 'sent-del', entry: { url: e.url } });
        if (cell.parentNode) cell.parentNode.removeChild(cell);
      };
      cell.appendChild(img);
      cell.appendChild(del);
      grid.appendChild(cell);
    }
  }

  function addSentButton() {
    const a = document.createElement('a');
    a.className = 'kbl-hbtn kbl-upload kbl-sentbtn';
    a.title = 'Foto: invio rapido e storico delle foto inviate';
    const i = document.createElement('i');
    i.setAttribute('aria-hidden', 'true');
    i.className = 'fa fa-picture-o';
    a.appendChild(i);
    a.onclick = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      toggleSentBox().catch((err) => console.error(TAG, err));
    };
    hbtn.sent = a;
    try {
      kiwi.addUi('input', a);
    } catch (e) {
      try {
        kiwi.addUi('header_query', a);
      } catch (e2) {
        console.warn(TAG, 'pulsante foto non aggiunto:', e2);
      }
    }
  }

  function addUploadButton() {
    const a = document.createElement('a');
    a.className = 'kbl-hbtn kbl-upload';
    a.title = 'Carica una foto su ImgBB e prepara il codice da mandare';
    const i = document.createElement('i');
    i.setAttribute('aria-hidden', 'true');
    i.className = 'fa fa-cloud-upload';
    a.appendChild(i);
    a.onclick = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      pickAndUpload();
    };
    hbtn.upload = a;
    try {
      kiwi.addUi('input', a);
    } catch (e) {
      try {
        kiwi.addUi('header_query', a);
      } catch (e2) {
        console.warn(TAG, 'pulsante di upload non aggiunto:', e2);
      }
    }
  }

  function addHeaderButtons() {
    if (typeof document === 'undefined' || typeof kiwi.addUi !== 'function') return;
    injectStyle();
    hbtn.friend = makeHeaderButton('fa-heart', 'Amico', (n, nick) => toggleFriend(n, nick));
    hbtn.harass = makeHeaderButton('fa-exclamation-triangle', 'Molestia: salva la chat, avvisa e blocca 7 giorni', (n, nick) => {
      const ok = window.confirm(
        `Segnalare ${nick} come molestia?\n\n` +
          '- la conversazione viene salvata in un file di testo\n' +
          '- riceve il messaggio di avviso\n' +
          `- viene bloccato per ${C.fmtDuration(settings.hours.molestia * H)}`
      );
      if (ok) harass(n, nick).catch((e) => say('Errore: ' + e.message, true));
    });
    hbtn.exportChat = makeHeaderButton('fa-download', 'Esporta la chat in un file di testo (con WHOIS)', (n, nick) => {
      exportChat(n, nick).catch((e) => say('Errore: ' + e.message, true));
    });
    hbtn.block = makeHeaderButton('fa-ban', 'Blocca', (n, nick) => {
      const e = matchesBlock(n.id, nick);
      if (e) {
        unblock([e]);
        say('Sbloccato: ' + (e.nicks.join(', ') || e.mask), true);
      } else {
        BK.askHow(hbtn.block, () => blockTarget(n, nick, { kind: 'manuale' }));
      }
    });
    // foto: vedi src/photos.js
    try {
      kiwi.addUi('header_query', hbtn.friend);
      kiwi.addUi('header_query', hbtn.exportChat);
      kiwi.addUi('header_query', hbtn.harass);
      kiwi.addUi('header_query', hbtn.block);
    } catch (e) {
      console.warn(TAG, 'pulsanti non aggiunti:', e);
    }
    setInterval(() => {
      refreshButtons();
      markBlockedQueries();
      groupQueries();
    }, 1000);
  }

  // ================================================================ comandi in chat
  const recent = new Map();

  function command(name, fn) {
    kiwi.on('input.command.' + name, (ev) => {
      ev.handled = true; // Kiwi non manda il comando sconosciuto al server
      const key = String(ev.raw);
      const now = Date.now();
      if (recent.has(key) && now - recent.get(key) < 600) return; // Kiwi a volte lo emette due volte
      recent.set(key, now);
      Promise.resolve()
        .then(() => fn(String(ev.params || '').trim()))
        .catch((e) => {
          say('Errore: ' + e.message, true);
          console.error(TAG, e);
        });
    });
  }

  function connectedNet() {
    const n = net();
    if (!n || !n.ircClient || !n.ircClient.connected) {
      say('Nessuna connessione al server.', true);
      return null;
    }
    return n;
  }

  async function cmdBlocca(params) {
    const parts = params.split(/\s+/).filter(Boolean);
    if (!parts.length) {
      say(
        'Uso: /blocca nick [48h | 7g | sempre] [ampio]   oppure   /blocca *!*@host\n' +
          `Durata di base: ${C.fmtDuration(settings.hours.manuale * H)}. Minimo 2 giorni.`,
        true
      );
      return;
    }
    const n = connectedNet();
    if (!n) return;
    const wide = parts.slice(1).some((p) => /^ampio$/i.test(p));
    let hours = null;
    for (const p of parts.slice(1)) {
      const h = parseDuration(p);
      if (h !== null) hours = h;
    }
    await blockTarget(n, parts[0], { kind: 'manuale', hours, wide });
  }

  async function cmdEsporta(params) {
    const nick = params.split(/\s+/)[0] || activeQueryNick();
    if (!nick) return say('Uso: /esporta nick  (salva la chat privata con WHOIS in un file di testo)', true);
    const n = connectedNet();
    if (!n) return;
    await exportChat(n, nick);
  }

  async function cmdMolestia(params) {
    const nick = params.split(/\s+/)[0];
    if (!nick) return say('Uso: /molestia nick  (salva la chat, manda l\'avviso e blocca 7 giorni)', true);
    const n = connectedNet();
    if (!n) return;
    await harass(n, nick);
  }

  function cmdAmico(params) {
    const nick = params.split(/\s+/)[0];
    if (!nick) {
      return say(
        state.friends.length ? 'Amici: ' + state.friends.map((f) => f.nick).join(', ') : 'La lista degli amici è vuota. Uso: /amico nick',
        true
      );
    }
    const n = net();
    if (!n) return;
    toggleFriend(n, nick);
  }

  async function cmdSblocca(params) {
    const key = params.trim();
    if (!key) return say('Uso: /sblocca nick   oppure   /sblocca mask   oppure   /sblocca numero (vedi /blocchi)', true);
    const low = key.toLowerCase();
    let matches;
    if (/^\d+$/.test(key)) {
      const e = state.entries[parseInt(key, 10) - 1];
      matches = e ? [e] : [];
    } else {
      matches = state.entries.filter(
        (e) => e.mask.toLowerCase() === low || e.nicks.some((x) => x.toLowerCase() === low)
      );
    }
    if (!matches.length) return say('Nessun blocco trovato per: ' + key, true);
    unblock(matches);
    say('Rimosso: ' + matches.map((e) => e.mask).join(', '), true);
  }

  function cmdBlocchi() {
    if (!state.entries.length) return say('Lista blocchi vuota. Usa /blocca nick o il pulsante nella chat privata.', true);
    const now = Date.now();
    const lines = state.entries.map((e, i) => {
      const left = e.expires ? C.fmtDuration(e.expires - now) : 'per sempre';
      const srv = onServer.has(e.mask.toLowerCase()) ? 'server' : 'browser';
      return `${i + 1}) ${e.nicks.join(', ') || '(solo mask)'}  ${e.mask}  [${C.KIND_LABEL[e.kind]}, resta ${left}, ${srv}]`;
    });
    say(
      `Blocchi (${state.entries.length}, sul server ${onServer.size} di ${silenceLimit()}):\n${lines.join('\n')}\n` +
        'Il pannello completo si apre dal pulsante Better Kiwi sopra la lista dei canali.',
      true
    );
  }

  function cmdMioNick(params) {
    const v = params.trim();
    if (!v) {
      return say(state.myNick ? 'Nick da recuperare: ' + state.myNick : 'Nessun nick impostato. Uso: /mionick tuonick (oppure /mionick off)', true);
    }
    if (/^off$/i.test(v)) {
      state.myNick = '';
      save();
      return say('Recupero automatico del nick disattivato.', true);
    }
    state.myNick = v.split(/\s+/)[0];
    save();
    say('Nick da recuperare dopo ogni riconnessione: ' + state.myNick + '. La password si inserisce nel pannello.', true);
  }

  function cmdRecuperaNick() {
    const n = connectedNet();
    if (!n) return;
    return recover(n, true);
  }

  // ================================================================ comandi dal pannello
  function onPanelAction(action, args) {
    const n = net();
    if (action === 'recover') {
      if (n && n.ircClient && n.ircClient.connected) recover(n, true);
    } else if (action === 'resend-silence') {
      onServer.clear();
      applySilenceAll(true);
    } else if (action === 'block' && args.nick) {
      if (n && n.ircClient && n.ircClient.connected) {
        const kind = C.KINDS.includes(args.kind) ? args.kind : 'manuale';
        const hours = args.hours === undefined ? null : Number(args.hours);
        blockTarget(n, String(args.nick), { kind, hours, wide: !!args.wide });
      }
    } else if (action === 'status') {
      publishStatus();
    } else if (action === 'friend-info' && args.nick) {
      return friendInfo(String(args.nick));
    } else if (action === 'open-query' && args.nick) {
      return { ok: openQuery(String(args.nick)) };
    }
    return { ok: true };
  }

  // ================================================================ amici: dove sono, chat privata
  // WHOIS: 311 = in linea, 319 = canali visibili, 301 = assente, 318 = fine, 401 = non in linea.
  const whoisWait = new Map(); // nick in minuscolo -> { data, done }

  function onWhoisLine(l) {
    const m = /^:\S+\s+(311|319|301|318|401)\s+\S+\s+(\S+)\s*(.*)$/.exec(l);
    if (!m) return;
    const w = whoisWait.get(m[2].toLowerCase());
    if (!w) return;
    const rest = m[3].replace(/^[^:]*:/, '');
    if (m[1] === '311') w.data.online = true;
    else if (m[1] === '319') {
      w.data.online = true;
      for (const ch of rest.split(/\s+/)) {
        const name = ch.replace(/^[~&@%+!]+/, '');
        if (name && /^[#&]/.test(name) && !w.data.channels.includes(name)) w.data.channels.push(name);
      }
    } else if (m[1] === '301') w.data.away = rest.slice(0, 200);
    else if (m[1] === '401') { w.data.online = false; w.done(); }
    else if (m[1] === '318') w.done();
  }

  function bufferHasUser(b, key) {
    const u = b && b.users;
    if (!u) return false;
    if (typeof u.has === 'function') return u.has(key) || u.has(key.toUpperCase());
    if (u[key]) return true;
    return Object.keys(u).some((k) => k.toLowerCase() === key || String((u[k] && u[k].nick) || '').toLowerCase() === key);
  }

  function sharedChannels(n, key) {
    try {
      return (n.buffers || [])
        .filter((b) => b && typeof b.isChannel === 'function' && b.isChannel() && b.joined && bufferHasUser(b, key))
        .map((b) => b.name);
    } catch (e) {
      return [];
    }
  }

  function friendInfo(nick) {
    const n = net();
    if (!n || !n.ircClient || !n.ircClient.connected) return Promise.resolve({ ok: false, error: 'Kiwi non è connesso al server.' });
    if (!/^[^\s,*?!@#]{1,40}$/.test(nick)) return Promise.resolve({ ok: false, error: 'Nick non valido.' });
    const key = nick.toLowerCase();
    const prev = whoisWait.get(key);
    if (prev) return prev.promise;
    const data = { online: null, channels: [], away: '' };
    let done;
    const promise = new Promise((resolve) => {
      const timer = setTimeout(() => done(), 10000);
      done = () => {
        clearTimeout(timer);
        whoisWait.delete(key);
        const common = sharedChannels(n, key);
        for (const ch of common) if (!data.channels.some((c) => c.toLowerCase() === ch.toLowerCase())) data.channels.push(ch);
        if (common.length) data.online = true;
        resolve({ ok: true, nick, online: data.online, channels: data.channels, common, away: data.away });
      };
    });
    whoisWait.set(key, { data, done: () => done(), promise });
    enqueue('WHOIS ' + nick);
    return promise;
  }

  function openQuery(nick) {
    const n = net();
    if (!n || !/^[^\s,*?!@#]{1,40}$/.test(nick)) return false;
    try {
      let b = kiwi.state.getBufferByName(n.id, nick);
      if (!b && typeof kiwi.state.addBuffer === 'function') b = kiwi.state.addBuffer(n.id, nick);
      if (!b) return false;
      if (typeof kiwi.state.setActiveBuffer === 'function') kiwi.state.setActiveBuffer(n.id, b.name);
      return true;
    } catch (e) {
      return false;
    }
  }

  // ================================================================ avvio
  function tick() {
    const n = net();
    if (n && n.ircClient) hookClient(n);
  }

  function start() {
    command('blocca', cmdBlocca);
    command('sblocca', cmdSblocca);
    command('blocchi', cmdBlocchi);
    command('molestia', cmdMolestia);
    command('esporta', cmdEsporta);
    command('amico', cmdAmico);
    command('mionick', cmdMioNick);
    command('recuperanick', cmdRecuperaNick);
    kiwi.on('message.prepare', onMessagePrepare);
    kiwi.on('message.new', onMessageNew);
    addHeaderButtons();
    purgeExpired();
    setInterval(tick, 250);
    setInterval(purgeExpired, 60000);
    tick();
    publishStatus();
    log('attivo. Comandi: /blocca /sblocca /blocchi /molestia /esporta /amico /mionick /recuperanick');
  }

  const bootTimer = setInterval(() => {
    if (!loaded || !window.kiwi || !window.kiwi.state || typeof window.kiwi.on !== 'function') return;
    clearInterval(bootTimer);
    start();
  }, 300);

  window.kblDebug = () => JSON.parse(JSON.stringify({ state, settings, onServer: Array.from(onServer), curNick, holding }));
})();
