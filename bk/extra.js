// Better Kiwi web - funzioni del Kiwi ufficiale rifatte qui: aspetto e carattere, faccine,
// colori, note audio, registrazione del nick, elenco canali.
/* global kiwi, BK, KBLC, BKOnce, MediaRecorder */
kiwi.plugin('better-kiwi-extra', (kiwi) => {
  'use strict';
  const Vue = kiwi.Vue;
  const state = kiwi.state;
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const toast = (...a) => BK.toast(...a);
  const network = () => state.networks[0];
  const editor = () => document.querySelector('.kiwi-ircinput-editor');

  // ================================================================ aspetto
  const FONTS = [
    ['', 'Predefinito', ''],
    ['system', 'Del dispositivo', 'system-ui, sans-serif'],
    ['inter', 'Inter', '"BK Inter", sans-serif'],
    ['atkinson', 'Atkinson (molto leggibile)', '"BK Atkinson", sans-serif'],
    ['comic', 'Comic Relief', '"BK Comic", sans-serif'],
    ['mono', 'IBM Plex Mono', '"BK Mono", monospace'],
  ];
  const MIN = 80;
  const MAX = 160;
  const look = Vue.observable(Object.assign({ size: 100, font: '' }, BK.read('ui_v1')));
  const css = el('style');
  document.head.appendChild(css);
  function applyLook() {
    look.size = Math.min(MAX, Math.max(MIN, Number(look.size) || 100));
    const f = (FONTS.find((x) => x[0] === look.font) || FONTS[0])[2];
    css.textContent = `.kiwi-messagelist-body, .kiwi-ircinput-editor, .kiwi-controlinput-input { ${f ? `font-family: ${f} !important;` : ''} }
      .kiwi-messagelist-body, .kiwi-messagelist-nick, .kiwi-ircinput-editor { font-size: ${look.size}% !important; line-height: 1.5; }`;
  }
  function setLook(o) {
    const list = document.querySelector('.kiwi-messagelist');
    const low = list && list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    Object.assign(look, o);
    applyLook();
    BK.write('ui_v1', { size: look.size, font: look.font });
    if (low) requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
  }
  applyLook();
  const sizeButtons = `
    <span class="bk-size" role="group" aria-label="Dimensione del testo">
      <button type="button" title="Testo più piccolo" aria-label="Testo più piccolo" :disabled="look.size <= ${MIN}" @click="bump(-10)">A<small>−</small></button>
      <button type="button" title="Torna alla dimensione normale" @click="set({ size: 100 })">{{ look.size }}%</button>
      <button type="button" title="Testo più grande" aria-label="Testo più grande" :disabled="look.size >= ${MAX}" @click="bump(10)">A<small>+</small></button>
    </span>`;
  const lookMixin = {
    data: () => ({ look, fonts: FONTS }),
    methods: {
      set: setLook,
      bump(n) { setLook({ size: look.size + n }); },
    },
  };

  // barra in fondo alla lista dei canali, come nel Kiwi ufficiale: ingranaggio (di Kiwi), carattere, dimensione
  kiwi.addUi('browser', {
    mixins: [lookMixin],
    template: `<div class="bk-bar">
      <select aria-label="Carattere dei messaggi" title="Carattere dei messaggi" :value="look.font" @change="set({ font: $event.target.value })">
        <option v-for="f in fonts" :key="f[0]" :value="f[0]">{{ f[0] ? f[1] : 'Carattere' }}</option></select>${sizeButtons}</div>`,
  });

  const bind = (name) => ({ get() { return !!state.setting(name); }, set(v) { state.setting(name, v); } });
  kiwi.addTab('settings', 'Aspetto', {
    mixins: [lookMixin],
    template: `<div class="kiwi-appsettings-block bk-look">
      <h3>Aspetto della chat</h3>
      <div class="kiwi-appsettings-section">
        <label><span>Carattere dei messaggi</span>
          <select :value="look.font" @change="set({ font: $event.target.value })"><option v-for="f in fonts" :key="f[0]" :value="f[0]">{{ f[1] }}</option></select></label>
        <div class="bk-line"><span>Dimensione del testo</span>${sizeButtons}</div>
        <p class="bk-sample"><span class="kiwi-messagelist-body">Così si leggeranno i messaggi della chat 🙂</span></p>
        <label class="u-checkbox-wrapper"><span>Mostra le foto profilo nella lista delle persone</span><input v-model="avatars" type="checkbox"></label>
        <label class="u-checkbox-wrapper"><span>Mostra ingressi e uscite nel canale</span><input v-model="joins" type="checkbox"></label>
        <label class="u-checkbox-wrapper"><span>Mostra messaggi tecnici del server</span><input v-model="raw" type="checkbox"></label>
        ${BK.home ? `<p class="bk-mine"><button type="button" @click="avatar">La tua foto profilo</button></p>
        <p class="bk-note">Per caricarla serve un nick registrato.</p>` : ''}
        <p class="bk-note">Il tema si sceglie nella scheda Generali: Bolle Notte è quello di partenza, Bolle è chiaro. Le versioni "sfumate" non hanno i disegni sullo sfondo.</p>
      </div></div>`,
    methods: { avatar: () => BK.openAvatar() },
    computed: { avatars: bind('buffers.nicklist_avatars'), joins: bind('buffers.show_joinparts'), raw: bind('buffers.show_raw') },
  });

  // ================================================================ riquadri sopra il campo di scrittura
  let pop = null; // { name, node, close }
  function closePop() {
    if (!pop) return;
    const p = pop;
    pop = null;
    p.node.remove();
    if (p.close) p.close();
  }
  function openPop(name, title, wide) {
    closePop();
    BK.closePhotos();
    const node = el('div', 'bk-pop' + (wide ? ' bk-wide' : ''));
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-label', title);
    const head = el('header');
    const x = el('button', 'bk-x', '\u00d7');
    x.type = 'button';
    x.setAttribute('aria-label', 'Chiudi');
    x.onclick = closePop;
    head.append(el('b', '', title), x);
    node.appendChild(head);
    document.body.appendChild(node);
    pop = { name, node, close: null };
    return pop;
  }
  BK.closePop = closePop;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop) closePop(); });
  document.addEventListener('mousedown', (e) => {
    if (pop && !pop.sticky && !pop.node.contains(e.target) && !e.target.closest('.kiwi-controlinput')) closePop();
  });
  let inputVm = null; // il campo di scrittura di Kiwi
  function tool(icon, title, onClick) {
    kiwi.addUi('input', {
      props: ['pluginProps'],
      template: `<div role="button" tabindex="0" title="${title}" aria-label="${title}" @mousedown.prevent @click.stop.prevent="run" @keydown.enter.prevent="run"><i class="fa ${icon}" aria-hidden="true"></i></div>`,
      methods: { run() { inputVm = this.pluginProps.controlinput; BK.minors.guard(() => onClick(inputVm.$refs.input)); } },
    });
  }

  // ================================================================ colori e stile del testo
  const COLOURS = ['Bianco', 'Nero', 'Blu', 'Verde', 'Rosso', 'Marrone', 'Viola', 'Arancione', 'Giallo', 'Verde chiaro', 'Turchese', 'Azzurro', 'Celeste', 'Rosa', 'Grigio', 'Grigio chiaro'];
  const HEX = ['#ffffff', '#000000', '#0000ff', '#009300', '#ff0000', '#7f0000', '#9c009c', '#fc7f00', '#d8d800', '#00d000', '#009393', '#00c8c8', '#3b82f6', '#ff00ff', '#7f7f7f', '#d2d2d2'];
  tool('fa-font', 'Colori e stile del testo', (input) => {
    if (pop && pop.name === 'stile') return closePop();
    const p = openPop('stile', 'Colori e stile');
    const row = el('div', 'bk-styles');
    for (const [label, tag, fn] of [['Grassetto', 'b', 'toggleBold'], ['Corsivo', 'i', 'toggleItalic'], ['Sottolineato', 'u', 'toggleUnderline']]) {
      const b = el('button');
      b.type = 'button';
      b.appendChild(el(tag, '', label));
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => { input.focus(); input[fn](); };
      row.appendChild(b);
    }
    const grid = el('div', 'bk-colours');
    COLOURS.forEach((name, i) => {
      const b = el('button');
      b.type = 'button';
      b.title = name;
      b.setAttribute('aria-label', name);
      b.style.background = HEX[i];
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => { input.focus(); input.setColour(String(i).padStart(2, '0'), HEX[i]); closePop(); };
      grid.appendChild(b);
    });
    const none = el('button', 'bk-plain', 'Togli colori e stile');
    none.type = 'button';
    none.onmousedown = (e) => e.preventDefault();
    none.onclick = () => { input.focus(); input.resetStyles(); closePop(); };
    p.node.append(row, grid, none, el('p', 'bk-hint', 'Vale per quello che scrivi da ora, o per il testo selezionato.'));
    return undefined;
  });

  // ================================================================ faccine (emoji-picker-element, dati in italiano)
  let emojiLib = null;
  const here = new URL('bk/emoji/', document.baseURI).href;
  tool('fa-smile-o', 'Faccine', async (input) => {
    if (pop && pop.name === 'emoji') return closePop();
    const p = openPop('emoji', 'Faccine', true);
    const wait = el('p', 'bk-hint', 'Carico le faccine\u2026');
    p.node.appendChild(wait);
    try {
      if (!emojiLib) emojiLib = Promise.all([import(here + 'picker.js'), import(here + 'i18n-it.js')]);
      const [lib, it] = await emojiLib;
      if (pop !== p) return undefined;
      const Picker = lib.default;
      const picker = new Picker({ locale: 'it', dataSource: here + 'it.json', i18n: it.default });
      picker.className = 'dark';
      picker.addEventListener('emoji-click', (e) => { if (e.detail.unicode) input.insertText(e.detail.unicode); });
      wait.replaceWith(picker);
    } catch (e) {
      emojiLib = null;
      wait.textContent = 'Faccine non disponibili: controlla la connessione e riprova.';
    }
    return undefined;
  });

  // ================================================================ note audio (vedi media.js)
  const LIMIT = 120;
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  tool('fa-microphone', 'Nota audio', async () => {
    if (pop && pop.name === 'audio') return pop.busy ? undefined : closePop();
    const buffer = BK.target('la nota audio');
    if (!buffer) return undefined;
    if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined') return toast('Questo browser non permette di registrare.');
    const p = openPop('audio', 'Nota audio per ' + buffer.name);
    p.sticky = true;
    const info = el('p', 'bk-hint', 'Permetti l\'uso del microfono\u2026');
    info.setAttribute('role', 'status');
    p.node.appendChild(info);
    let stream = null;
    let rec = null;
    let timer = null;
    let url = '';
    const off = () => { clearInterval(timer); if (stream) stream.getTracks().forEach((t) => t.stop()); };
    p.close = () => { off(); if (rec && rec.state !== 'inactive') rec.stop(); if (url) URL.revokeObjectURL(url); };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      info.textContent = e.name === 'NotFoundError' ? 'Non trovo nessun microfono.' : 'Il microfono è bloccato: permettilo dalle impostazioni del sito, accanto all\'indirizzo.';
      return undefined;
    }
    if (pop !== p) return off();
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const parts = [];
    rec = new MediaRecorder(stream, Object.assign({ audioBitsPerSecond: 32000 }, type ? { mimeType: type } : {}));
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    const began = Date.now();
    let secs = 0;
    const stop = el('button', 'bk-main', 'Ferma');
    stop.type = 'button';
    stop.onclick = () => { if (rec.state !== 'inactive') rec.stop(); };
    const show = () => {
      secs = (Date.now() - began) / 1000;
      info.textContent = `\u25cf Registro\u2026 ${mmss(secs)} di ${mmss(LIMIT)}`;
      if (secs >= LIMIT) stop.click();
    };
    rec.onstop = async () => {
      off();
      if (pop !== p) return;
      stop.remove();
      const blob = new Blob(parts, { type: rec.mimeType || type || 'audio/webm' });
      if (!blob.size) { info.textContent = 'Non ho registrato nulla: riprova.'; return; }
      // il file del microfono non dice quanto dura: l'MP3 si', e la barra del tempo funziona
      info.textContent = 'Preparo l\'ascolto\u2026';
      const mp3 = await BK.toMp3(blob).catch(() => blob);
      if (pop !== p) return;
      url = URL.createObjectURL(mp3);
      const a = el('audio');
      a.controls = true;
      a.src = url;
      info.textContent = 'Riascoltala, poi mandala o chiudi per buttarla.';
      const send = el('button', 'bk-main', 'Manda a ' + buffer.name);
      send.type = 'button';
      send.onclick = async () => {
        if (p.busy || !(await BK.agree())) return;
        p.busy = true;
        send.disabled = true;
        const life = BK.life('audio', buffer);
        send.textContent = 'Carico\u2026';
        try {
          let sent = true;
          if (life === 'h' && BK.simos.on()) { // nome che il Kiwi ufficiale riconosce come nota vocale
            BK.simos.say(buffer, await BK.simos.upload(blob, `audio-${Date.now()}.${/mp4/.test(blob.type) ? 'mp4' : 'webm'}`));
          } else {
            const ext = /mpeg/.test(mp3.type) ? 'mp3' : /mp4/.test(mp3.type) ? 'm4a' : /ogg/.test(mp3.type) ? 'ogg' : 'webm';
            const onProgress = (n) => { send.textContent = 'Carico\u2026 ' + n + '%'; };
            let up = null;
            if (life !== 'h') up = await BK.host.once(mp3, { kind: 'audio', life, onProgress });
            else up = await BK.host.once(mp3, { kind: 'audio', life, hours: 2, onProgress }).catch(() => null);
            if (!up) up = await BK.host.upload(mp3, { ext, hours: 2, onProgress });
            sent = BK.deliver(buffer, up.url, `Nota audio${life === 'h' ? '' : ' ' + BKOnce.LIFE[life].audio} (${mmss(secs)}): `, 'la nota audio');
          }
          if (sent) toast('Nota audio mandata a ' + buffer.name + '.');
          p.busy = false;
          if (pop === p) closePop();
        } catch (e) {
          p.busy = false;
          send.disabled = false;
          send.textContent = 'Riprova';
          info.textContent = 'Nota non mandata: ' + e.message + '. La registrazione è ancora qui.';
        }
      };
      p.node.append(a, BK.lifePicker('audio', buffer), BK.lifeWhere('audio'), BK.lifeWarn(), send);
    };
    p.node.appendChild(stop);
    rec.start(1000);
    show();
    timer = setInterval(show, 250);
    return undefined;
  });

  // ================================================================ video brevi, PDF e TXT
  // Niente altri file: chi riceve non deve trovarsi davanti programmi o archivi. Conta il contenuto, non solo il nome.
  const MB = 1e6;
  const VIDEO = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };
  const LONGEST = 60; // secondi
  const lasts = (file) => new Promise((ok) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    const end = (n) => { clearTimeout(t); URL.revokeObjectURL(url); ok(n); };
    const t = setTimeout(() => end(0), 4000); // formato che questo browser non legge: vale il peso
    v.preload = 'metadata';
    v.onloadedmetadata = () => end(Number.isFinite(v.duration) ? v.duration : 0);
    v.onerror = () => end(0);
    v.src = url;
  });
  async function refusal(file, ext) {
    const ONLY = 'Da qui si mandano solo video brevi, PDF e TXT.';
    if (!VIDEO[ext] && ext !== 'pdf' && ext !== 'txt') return ONLY;
    if (!file.size) return 'Il file è vuoto.';
    const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    const text = String.fromCharCode(...head.slice(0, 1024));
    if (VIDEO[ext]) {
      if (ext === 'webm' ? !text.startsWith('\x1aE\xdf\xa3') : text.slice(4, 8) !== 'ftyp') return 'Questo file non è davvero un video. ' + ONLY;
      if (file.size > 20 * MB) return 'Il video è troppo pesante: il massimo è 20 MB. Accorcialo o abbassa la qualità.';
      if (await lasts(file) > LONGEST + 1) return 'Il video è troppo lungo: il massimo è un minuto.';
      return '';
    }
    if (ext === 'pdf' ? !text.includes('%PDF-') : head.includes(0)) return 'Questo file non è davvero un ' + ext.toUpperCase() + '. ' + ONLY;
    return file.size > 5 * MB ? 'Il documento è troppo pesante: il massimo è 5 MB.' : '';
  }
  const askFile = (file) => BK.minors.guard(() => prepareFile(file));
  async function prepareFile(file) {
    const buffer = BK.target('il file');
    if (!buffer) return;
    const ext = ((/\.([a-z0-9]{1,8})$/i.exec(file.name) || [])[1] || '').toLowerCase();
    const no = await refusal(file, ext).catch(() => 'Non riesco a leggere il file.');
    if (no) { toast(no); return; }
    const p = openPop('file', (VIDEO[ext] ? 'Manda il video a ' : 'Manda il documento a ') + buffer.name);
    p.sticky = true;
    const size = file.size > 1e6 ? (file.size / 1e6).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(file.size / 1000)) + ' KB';
    const send = el('button', 'bk-main', 'Manda');
    send.type = 'button';
    const info = el('p', 'bk-hint', 'Documenti e video possono contenere dati nascosti, come nome dell\'autore o luogo.');
    info.setAttribute('role', 'status');
    send.onclick = async () => {
      if (!(await BK.agree())) return;
      send.disabled = true;
      p.busy = true;
      try {
        const hours = Number(BK.life('file'));
        const onProgress = (n) => { send.textContent = 'Carico\u2026 ' + n + '%'; };
        const typed = new Blob([file], { type: VIDEO[ext] || (ext === 'pdf' ? 'application/pdf' : 'text/plain') }); // il browser a volte non sa dirlo
        const up = await BK.host.once(typed, { kind: VIDEO[ext] ? 'video' : 'file', life: 'h', hours, onProgress })
          .catch(() => BK.host.upload(typed, { ext, hours, onProgress })); // sito dei file cifrati fermo
        const name = file.name.replace(/[\x00-\x1f()]/g, ' ').replace(/^(.{50}).*(\.[^.]{1,8})$/, '$1$2').slice(0, 70);
        if (BK.deliver(buffer, up.url, `File ${name} (${size}): `, 'il file')) toast('File mandato a ' + buffer.name + '.');
        if (pop === p) closePop();
      } catch (e) {
        send.disabled = false;
        send.textContent = 'Riprova';
        info.textContent = 'File non mandato: ' + e.message + '.';
      }
      p.busy = false;
    };
    p.node.append(el('p', 'bk-file', file.name + ' · ' + size), BK.lifePicker('file'), BK.lifeWhere('file'), BK.lifeWarn(), send, info);
  }
  BK.askFile = askFile;
  function choose(accept) {
    const i = el('input');
    i.type = 'file';
    i.accept = accept;
    i.style.display = 'none';
    i.onchange = () => {
      const f = i.files[0];
      i.remove();
      if (f) askFile(f);
    };
    document.body.appendChild(i);
    i.click();
  }
  tool('fa-film', 'Manda un video breve', () => {
    if (pop && pop.name === 'filmato') return closePop();
    const buffer = BK.target('il video');
    if (!buffer) return undefined;
    const p = openPop('filmato', 'Manda un video a ' + buffer.name);
    const go = el('button', 'bk-main', 'Scegli un video');
    const doc = el('button', 'bk-link', 'Oppure un documento PDF o TXT');
    go.type = doc.type = 'button';
    go.onclick = () => choose('video/*');
    doc.onclick = () => choose('.pdf,.txt,application/pdf,text/plain');
    p.node.append(go, el('p', 'bk-hint', 'Video brevi: fino a un minuto e 20 MB.'), doc);
    return undefined;
  });

  // ================================================================ videochiamata e altre app
  function linkForm(placeholder, button, parse, before, what) {
    const buffer = state.getActiveBuffer();
    const form = el('form', 'bk-key');
    const input = el('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.autocapitalize = 'off';
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
    form.append(input, el('button', 'bk-main', button));
    form.onsubmit = (e) => {
      e.preventDefault();
      const r = parse(input.value.trim());
      if (r.error) return toast(r.error);
      try { if (!BK.deliver(buffer, r.url, before, what)) return closePop(); } catch (x) { return toast('Invito non mandato: ' + x.message + '.'); }
      toast('Invito mandato a ' + buffer.name + '.');
      return closePop();
    };
    return form;
  }
  const asUrl = (v) => { try { const u = new URL(/^https?:/i.test(v) ? v : 'https://' + v); u.protocol = 'https:'; return u; } catch (e) { return null; } };
  const button = (cls, text, run) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = run; return b; };
  function privateChat(what, why) {
    const buffer = BK.target(what);
    if (buffer && !buffer.isQuery()) { toast(why); return null; }
    return buffer;
  }

  tool('fa-video-camera', 'Videochiamata', () => {
    if (pop && pop.name === 'video') return closePop();
    const buffer = privateChat('l\'invito', 'Per una videochiamata apri prima la chat privata con la persona.');
    if (!buffer) return undefined;
    const p = openPop('video', 'Videochiamata con ' + buffer.name);
    p.sticky = true;
    const start = button('bk-main', 'Crea la stanza e manda l\'invito', () => {
      const room = 'bk-' + Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(36).padStart(2, '0')).join('');
      // p2p spento: audio e video passano dal server e non da una persona all'altra
      const url = `https://meet.ffmuc.net/${room}#config.p2p.enabled=false`;
      if (buffer.getNetwork().state !== 'connected') { toast('Invito non mandato: non sei in linea, riprova appena torna la connessione.'); return; }
      window.open(url + '&userInfo.displayName=' + encodeURIComponent(JSON.stringify(network().nick)), '_blank', 'noopener');
      BK.deliver(buffer, url, 'Ti invito a una videochiamata: ', 'l\'invito');
      closePop();
    });
    const simos = BK.home;
    const site = (label) => button('bk-main', label, () => window.open('https://sylaps.com/', '_blank', 'noopener'));
    // SimosNap ha bloccato Sylaps e puo' bannare chi lo nomina: li' il client apre il sito ma non manda niente (deciso da Zafirho)
    const steps = simos ? [
      button('bk-main', 'Avvia la videochiamata', () => { closePop(); BK.vroom.open(buffer, true); }),
      el('p', 'bk-hint', 'È quella di SimosNap: si apre qui e l\'invito parte quando entri. Vale anche con chi usa il Kiwi di SimosNap. La telecamera parte spenta.'),
    ] : [
      site('1. Apri Sylaps e crea la stanza'),
      linkForm('2. Incolla qui il link della stanza', '3. Manda l\'invito', (v) => {
        const u = asUrl(v);
        return u && /(^|\.)sylaps\.com$/i.test(u.hostname) && u.pathname.length > 1 ? { url: u.href } : { error: 'Incolla il link della stanza, quello che inizia con sylaps.com/.' };
      }, 'Ti invito a una videochiamata: ', 'l\'invito'),
    ];
    const jitsi = el('details', 'bk-more');
    start.className = 'bk-plain';
    jitsi.append(el('summary', '', 'Preferisco Jitsi: un clic solo'), start, el('p', 'bk-hint', 'Si apre in una nuova scheda, senza registrazione, su un server gratuito.'));
    const other = el('details', 'bk-more');
    const visit = site('Apri Sylaps e crea la stanza');
    visit.className = 'bk-plain';
    other.append(el('summary', '', 'Preferisco Sylaps'), visit, el('p', 'bk-hint', 'SimosNap ha bloccato quel sito per ricatti segnalati: il link viene respinto e si rischia un ban. Se vuoi, incolla in chat solo il nome della stanza, a tuo rischio e mai come primo messaggio.'));
    p.node.append(...steps, ...(simos ? [other] : []), jitsi);
    return undefined;
  });

  tool('fa-telegram', 'Continua su Telegram o Teams', () => {
    if (pop && pop.name === 'altrove') return closePop();
    const buffer = privateChat('l\'invito', 'Apri prima la chat privata con la persona.');
    if (!buffer) return undefined;
    const p = openPop('altrove', 'Continua altrove con ' + buffer.name);
    p.sticky = true;
    const teams = el('details', 'bk-more');
    teams.append(el('summary', '', 'Preferisco Teams'), linkForm('Incolla il link di Teams', 'Manda il link', (v) => {
      const u = asUrl(v);
      return u && /^teams\.(live|microsoft)\.com$/i.test(u.hostname) && u.pathname.length > 1 ? { url: u.href } : { error: 'Incolla il link creato da Teams.' };
    }, 'Continuiamo su Teams: ', 'l\'invito'));
    p.node.append(linkForm('Il tuo nome utente Telegram', 'Manda il contatto Telegram', (v) => {
      const name = (/^(?:(?:https?:\/\/)?t\.me\/|@)?(\+[\w-]{10,}|[a-z]\w{3,31})\/?$/i.exec(v) || [])[1];
      return name ? { url: 'https://t.me/' + name } : { error: 'Scrivi il nome utente Telegram, per esempio @nome, o un link t.me.' };
    }, 'Continuiamo su Telegram: ', 'l\'invito'), el('p', 'bk-hint', 'Fuori da qui l\'altra persona vede il profilo che usi su quell\'app.'), teams);
    return undefined;
  });

  // ================================================================ registrazione e accesso con NickServ
  const nick = Vue.observable({ known: BK.isKnown(), since: Date.now(), name: '' });
  BK.onKnown = (v) => { nick.known = v; if (BK.panelKnown) BK.panelKnown(); };
  const strip = (s) => String(s || '').replace(/\x03(\d{1,2}(,\d{1,2})?)?|[\x02\x0f\x11\x16\x1d\x1e\x1f]/g, '').replace(/<[^>]*>/g, '');
  let onServ = null;
  kiwi.on('irc.notice', (ev) => {
    if (onServ && /^nickserv$/i.test(ev.nick || '')) onServ(strip(ev.message));
  });
  kiwi.on('irc.nick', () => { nick.since = Date.now(); });
  kiwi.on('irc.connected', () => { nick.since = Date.now(); });
  function serv(text) {
    const n = network();
    if (!n || n.state !== 'connected') return false;
    n.ircClient.raw('PRIVMSG', 'NickServ', text);
    return true;
  }
  const Account = {
    template: `<div class="bk-modal" @mousedown.self="close"><div class="bk-card" role="dialog" aria-label="Nick registrato">
      <header><h1>{{ step === 'done' ? 'Fatto' : 'Nick ' + name }}</h1><button type="button" class="bk-x" aria-label="Chiudi" @click="close">×</button></header>
      <div v-if="step === 'login' || step === 'new'" class="bk-tabs">
        <button type="button" :class="{ on: step === 'new' }" @click="step = 'new'; reply = ''">Registralo</button>
        <button type="button" :class="{ on: step === 'login' }" @click="step = 'login'; reply = ''">È già mio</button></div>
      <p v-if="reply" class="bk-info" role="status">NickServ: {{ reply }}</p>
      <form v-if="step === 'new'" @submit.prevent="register">
        <p>Registrare <b>{{ name }}</b> è facoltativo. Ti serve per:</p>
        <ul class="bk-list"><li>essere l'unica persona che può usarlo;</li><li>ritrovarlo dopo una disconnessione;</li><li>scrivere a chi accetta messaggi solo da nick registrati.</li></ul>
        <p>Non serve per foto, audio, file e videochiamate, né per amici e bloccati: quelle liste restano in questo browser, e in incognito spariscono quando chiudi la finestra.</p>
        <p>Vuoi un altro nick? Cambialo prima, toccandolo accanto al campo di scrittura.</p>
        <label>Email <span>ci arriva il codice di conferma</span><input v-model.trim="mail" type="email" autocomplete="email" required></label>
        <label>Password<input v-model="pass" type="password" autocomplete="new-password" minlength="5" required></label>
        <label>Ripeti la password<input v-model="again" type="password" autocomplete="new-password" required></label>
        <p v-if="bad" class="bk-bad">{{ bad }}</p>
        <p v-if="left > 0">Prima di registrarlo, il server vuole il nick in uso da un minuto.</p>
        <button class="bk-go" :disabled="!!bad || !mail || !pass || !again || left > 0 || busy">{{ left > 0 ? 'Registra tra ' + left + ' s' : busy ? 'Aspetto NickServ…' : 'Registra' }}</button>
      </form>
      <form v-if="step === 'login'" @submit.prevent="identify">
        <label>Password del nick<input v-model="pass" type="password" autocomplete="current-password" required></label>
        <button class="bk-go" :disabled="!pass || busy">{{ busy ? 'Aspetto NickServ…' : 'Accedi' }}</button>
        <button type="button" class="bk-second" @click="step = 'group'; reply = ''">Ho già un account con un altro nick</button>
      </form>
      <form v-if="step === 'group'" @submit.prevent="join">
        <p>Puoi aggiungere <b>{{ name }}</b> all'account che hai già: varrà la stessa password.</p>
        <label>Nome dell'account<input v-model.trim="owner" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
        <label>Password dell'account<input v-model="pass" type="password" autocomplete="current-password" required></label>
        <button class="bk-go" :disabled="!owner || !pass || (owner + pass).includes(' ') || busy">{{ busy ? 'Aspetto NickServ…' : 'Aggiungi il nick' }}</button>
        <button type="button" class="bk-second" @click="step = 'login'; reply = ''">Torna indietro</button>
      </form>
      <form v-if="step === 'code'" @submit.prevent="confirm">
        <p>Se ti è arrivata un'email dal server, copia qui il codice che contiene. Guarda anche nello spam.</p>
        <label>Codice di conferma<input v-model.trim="code" autocomplete="one-time-code" autocapitalize="off" required></label>
        <button class="bk-go" :disabled="!code || busy">Conferma</button>
      </form>
      <div v-if="step === 'done'"><p>Il nick <b>{{ name }}</b> è riconosciuto.{{ later }}</p>
        <p v-if="home">{{ fresh ? 'Tra 24 ore potrai mettere anche una foto profilo: la trovi' : 'Puoi mettere anche una foto profilo: la trovi' }} nel pannello Better Kiwi, in Impostazioni, sotto nick e password.</p>
        <button type="button" class="bk-go" @click="close">Torna alla chat</button></div>
    </div></div>`,
    data: () => ({ step: 'new', mail: '', pass: '', again: '', code: '', owner: '', reply: '', busy: false, name: network().nick, now: Date.now(), nick, keep: BK.keepsData(), home: BK.home, fresh: false }),
    computed: {
      later() { return this.keep ? '' : ' Dalla prossima volta scrivi la password nella schermata d\'ingresso.'; },
      left() { return Math.max(0, Math.ceil(62 - (this.now - nick.since) / 1000)); },
      bad() {
        if (/\s/.test(this.pass)) return 'La password non può contenere spazi.';
        if (this.pass && this.pass.length < 5) return 'La password deve avere almeno 5 caratteri.';
        if (this.pass && this.pass.toLowerCase() === this.name.toLowerCase()) return 'La password non può essere uguale al nick.';
        if (this.again && this.again !== this.pass) return 'Le due password sono diverse.';
        return '';
      },
    },
    watch: { 'nick.known'(v) { if (v && ['login', 'group'].includes(this.step)) this.finish(); } },
    mounted() {
      this.t = setInterval(() => { this.now = Date.now(); this.name = network() ? network().nick : this.name; }, 500);
      onServ = (m) => this.heard(m);
      this.$nextTick(() => { const i = this.$el.querySelector('input'); if (i) i.focus(); });
    },
    beforeDestroy() { clearInterval(this.t); clearTimeout(this.w); onServ = null; },
    methods: {
      close() { closeAccount(); },
      ask(text) {
        this.reply = '';
        if (!serv(text)) { this.reply = 'non sei in linea, riprova tra poco.'; return; }
        this.busy = true;
        clearTimeout(this.w);
        this.w = setTimeout(() => { if (this.busy) { this.busy = false; this.reply = 'nessuna risposta, riprova tra poco.'; } }, 20000);
      },
      register() { if (!this.bad && this.left <= 0) { this.doing = 'register'; this.ask('REGISTER ' + this.pass + ' ' + this.mail); } },
      identify() { this.doing = 'identify'; this.ask('IDENTIFY ' + this.pass); },
      join() { this.doing = 'identify'; this.ask('GROUP ' + this.owner + ' ' + this.pass); },
      confirm() { this.doing = 'confirm'; this.ask('CONFIRM ' + this.code); },
      finish() { // le conferme possono arrivare due volte (riga del server e NickServ): la seconda non deve salvare una password vuota
        if (this.step === 'done') return;
        this.busy = false;
        this.step = 'done';
        this.fresh = this.doing !== 'identify'; // appena registrato: SimosNap accetta la foto dopo 24 ore
        this.reply = '';
        BK.savePassword(this.name, this.pass);
        if (BK.onAccount) BK.onAccount(this.name, this.pass); // il pannello, se e' aperto
        this.pass = this.again = this.code = '';
      },
      heard(m) {
        if (!this.doing) return;
        this.busy = false;
        this.reply = m;
        if (this.doing === 'identify' && /password accettata|sei già identificato|fai (?:ora |adesso )?parte del gruppo|now in the group of|you are now (identified|recognized)/i.test(m)) this.finish();
        else if (this.doing === 'confirm' && /è stato confermato|has been confirmed/i.test(m)) this.finish();
        else if (this.doing === 'register') {
          if (/password più sicura|non è un indirizzo|limite di|60 secondi|già registrato|already registered|non valid|not a valid|non può essere|cannot be|sintassi|syntax|disabilitat|attendi|wait/i.test(m)) return;
          if (/registrat|registered|confirm|conferma|codice|passcode|email|e-mail/i.test(m)) this.step = 'code';
        }
      },
    },
  };
  // uscire dall'account senza lasciare la chat, come nel Kiwi di SimosNap
  BK.leaveAccount = () => {
    if (!window.confirm('Uscire dall\'account?\n\nResti in chat, ma il nick non risulta più riconosciuto. Se la password è salvata, al prossimo ingresso lo sarà di nuovo.')) return;
    if (serv('LOGOUT')) toast('Uscita dall\'account chiesta a NickServ.'); else toast('Non sei in linea: riprova appena torna la connessione.');
  };
  let account = null;
  function closeAccount() {
    if (!account) return;
    const v = account;
    account = null;
    v.$el.remove();
    v.$destroy();
  }
  function openAccount() {
    const n = network();
    if (account || !n) return;
    if (n.state !== 'connected') { toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    closePop();
    account = new (Vue.extend(Account))();
    account.$mount();
    document.body.appendChild(account.$el);
  }
  BK.openAccount = openAccount;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAccount(); });

  // ================================================================ testata: nick, elenco canali
  const Who = {
    data: () => ({ nick }),
    template: '<div v-if="!nick.known" class="bk-head"><a title="Registra il nick o accedi" @click="go"><i class="fa fa-sign-in" aria-hidden="true"></i> <span>Registra nick</span></a></div>',
    methods: { go: openAccount },
  };
  kiwi.addUi('header_channel', Who);
  // nelle chat private da telefono lo spazio serve al resto: per registrarsi c'e' il menu a sinistra
  kiwi.addUi('header_query', Object.assign({}, Who, { template: Who.template.replace('"bk-head"', '"bk-head query"') }));
  kiwi.addUi('header_channel', {
    template: '<div class="bk-head"><a role="button" tabindex="0" title="Tutti i canali" aria-label="Tutti i canali" @click="go" @keydown.enter.prevent="go" @keydown.space.prevent="go"><i class="fa fa-list" aria-hidden="true"></i></a></div>',
    methods: {
      go() {
        const n = network();
        if (!n || n.state !== 'connected') return;
        if (!n.channel_list.length && n.channel_list_state !== 'updating') {
          n.channel_list_state = 'updating';
          n.ircClient.raw('LIST');
        }
        n.showServerBuffer('channels');
      },
    },
  });

  // la propria scheda: dal proprio avatar o nick in alto a sinistra, da qualunque conversazione
  function openMe() {
    const n = network();
    const me = n && (state.getUser(n.id, n.nick) || state.addUser(n.id, { nick: n.nick }));
    if (!me) return;
    const b = state.getActiveBuffer();
    if (state.ui.is_narrow) state.$emit('statebrowser.hide');
    else if (document.querySelector('.kiwi-userbox .bk-motto-go')) { // gia' aperta: il secondo tocco la chiude
      const other = b && b.isQuery() && state.getUser(n.id, b.name);
      if (other) state.$emit('userbox.show', other, { buffer: b });
      else if (b && b.isChannel()) state.$emit('sidebar.show');
      else state.$emit('userbox.hide');
      return;
    }
    state.$emit('userbox.show', me, { buffer: b });
  }
  BK.openMe = openMe;
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('.kiwi-statebrowser-usermenu')) openMe();
  });
  // riga in alto a sinistra: il proprio nick al posto del nome della rete
  kiwi.addUi('browser', {
    data: () => ({ nick, home: BK.home }),
    computed: {
      me() { const n = network(); return n ? n.nick : ''; },
      on() { const n = network(); return !!n && n.state === 'connected'; },
    },
    template: '<div class="bk-me"><b role="button" tabindex="0" title="Apri il tuo profilo" @click="mine" @keydown.enter="mine"><span>{{ me }}</span> <i class="fa fa-pencil" aria-hidden="true"></i></b><small>{{ on ? "Connesso" : "Non in linea" }}<template v-if="on"> · <a v-if="nick.known && home" @click="photo">foto profilo</a><a v-else-if="!nick.known" @click="go">registra il nick</a></template></small></div>',
    methods: { go: openAccount, photo: () => BK.openAvatar(), mine: openMe },
  });
});
