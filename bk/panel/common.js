// Better KiwiIrc (SimosNap) - dati e regole comuni a pagina, ponte, background e pannello.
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
  // tipi di file proposti nelle impostazioni (nessuno e' attivo di base)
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
  // Il file vero e' https://media.simosnap.com/<codice>/<nome>.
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

  // Siti di condivisione immagini usati da chi non puo' caricare file su Kiwi.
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
