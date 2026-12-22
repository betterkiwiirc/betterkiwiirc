// Better KiwiIrc web - funzioni del Kiwi ufficiale rifatte qui: aspetto e carattere, faccine,
// colori, note audio, registrazione del nick, elenco canali.
/* global kiwi, BK, KBLC, MediaRecorder */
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
  const toast = (t, stay) => BK.toast(t, stay);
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
        <label class="u-checkbox-wrapper"><span>Mostra avatar nella lista utenti</span><input v-model="avatars" type="checkbox"></label>
        <label class="u-checkbox-wrapper"><span>Mostra ingressi e uscite nel canale</span><input v-model="joins" type="checkbox"></label>
        <label class="u-checkbox-wrapper"><span>Mostra messaggi tecnici del server</span><input v-model="raw" type="checkbox"></label>
        <p class="bk-note">Il tema (chiaro, scuro, Telegram, Discord…) si sceglie nella scheda Generali.</p>
      </div></div>`,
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
      methods: { run() { inputVm = this.pluginProps.controlinput; onClick(inputVm.$refs.input); } },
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

  // ================================================================ note audio (ospitate da Filebin, 6 giorni)
  const LIMIT = 120;
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  async function uploadAudio(blob, seconds) {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    const ext = /mp4/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm';
    const name = `nota-audio-${Math.max(1, Math.floor(seconds))}s.${ext}`;
    // senza tipo: cosi' il browser non chiede un permesso che Filebin non prevede
    const r = await fetch(`https://filebin.net/${id}/${name}`, { method: 'POST', body: new Blob([blob]), credentials: 'omit' });
    if (!r.ok) throw new Error('il sito che ospita l\'audio ha risposto ' + r.status);
    return `https://filebin.net/${id}/${name}`;
  }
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
    rec.onstop = () => {
      off();
      if (pop !== p) return;
      stop.remove();
      const blob = new Blob(parts, { type: rec.mimeType || type || 'audio/webm' });
      if (!blob.size) { info.textContent = 'Non ho registrato nulla: riprova.'; return; }
      url = URL.createObjectURL(blob);
      const a = el('audio');
      a.controls = true;
      a.src = url;
      info.textContent = 'Riascoltala, poi mandala o chiudi per buttarla.';
      const send = el('button', 'bk-main', 'Manda a ' + buffer.name);
      send.type = 'button';
      send.onclick = async () => {
        if (p.busy) return;
        p.busy = true;
        send.disabled = true;
        send.textContent = 'Carico\u2026';
        try {
          let sent = true;
          if (BK.simos.on()) { // nome che il Kiwi ufficiale riconosce come nota vocale
            BK.simos.say(buffer, await BK.simos.upload(blob, `audio-${Date.now()}.${/mp4/.test(blob.type) ? 'mp4' : 'webm'}`));
          } else sent = BK.deliver(buffer, await uploadAudio(blob, secs), `Nota audio (${mmss(secs)}): `, 'la nota audio');
          if (sent) toast('Nota audio mandata a ' + buffer.name + '.');
          p.busy = false;
          if (pop === p) closePop();
        } catch (e) {
          p.busy = false;
          send.disabled = false;
          send.textContent = 'Riprova';
          info.textContent = 'Nota non mandata: ' + (e instanceof TypeError ? 'filebin.net non raggiungibile' : e.message) + '. La registrazione è ancora qui.';
        }
      };
      p.node.append(a, send, el('p', 'bk-hint', BK.simos.on() ? 'Viene caricata su SimosNap.' : 'Viene caricata su filebin.net, dove si cancella dopo circa 6 giorni. Può ascoltarla chiunque abbia il link.'));
    };
    p.node.appendChild(stop);
    rec.start(1000);
    show();
    timer = setInterval(show, 250);
    return undefined;
  });

  // ================================================================ videochiamata con Sylaps
  tool('fa-video-camera', 'Videochiamata', () => {
    if (pop && pop.name === 'video') return closePop();
    const buffer = BK.target('l\'invito');
    if (!buffer) return undefined;
    if (!buffer.isQuery()) return toast('Per una videochiamata apri prima la chat privata con la persona.');
    const p = openPop('video', 'Videochiamata con ' + buffer.name);
    p.sticky = true;
    const go = el('button', 'bk-main', '1. Apri Sylaps e crea la stanza');
    go.type = 'button';
    go.onclick = () => { window.open('https://sylaps.com/', '_blank', 'noopener'); input.focus(); };
    const form = el('form', 'bk-key');
    const input = el('input');
    input.type = 'text';
    input.inputMode = 'url';
    input.autocomplete = 'off';
    input.placeholder = '2. Incolla qui il link della stanza';
    input.setAttribute('aria-label', 'Link della stanza Sylaps');
    input.style.marginTop = '10px';
    const send = el('button', 'bk-main', '3. Manda l\'invito a ' + buffer.name);
    form.append(input, send);
    form.onsubmit = (e) => {
      e.preventDefault();
      let u = null;
      try { u = new URL(/^https?:/i.test(input.value.trim()) ? input.value.trim() : 'https://' + input.value.trim()); } catch (x) { u = null; }
      if (!u || !/(^|\.)sylaps\.com$/i.test(u.hostname) || u.href.length < 22) return toast('Incolla il link della stanza, quello che inizia con sylaps.com/.');
      u.protocol = 'https:';
      BK.deliver(buffer, u.href, 'Ti invito a una videochiamata: ', 'l\'invito');
      toast('Invito mandato a ' + buffer.name + '.');
      return closePop();
    };
    p.node.append(go, form, el('p', 'bk-hint', 'In videochiamata il collegamento è diretto: l\'altra persona può risalire al tuo indirizzo IP. Usala solo con chi conosci.'));
    return undefined;
  });

  // Chi non e' registrato manda i link senza https:// (altrimenti vengono respinti): qui restano cliccabili.
  const BARE = /(^|[\s(])((?:filebin\.net|(?:www\.)?sylaps\.com|(?:i\.)?ibb\.co)\/[^\s<>"')]+)/i;
  kiwi.on('message.blocks', (ev) => {
    for (let i = 0; i < ev.blocks.length; i++) {
      const b = ev.blocks[i];
      const m = (b.type && b.type !== 'text') || typeof b.content !== 'string' ? null : BARE.exec(b.content);
      if (!m) continue;
      const at = m.index + m[1].length;
      const part = (content, extra) => Object.assign({}, b, { content, containsContent: !!content }, extra);
      ev.blocks.splice(i, 1, part(b.content.slice(0, at)), part(m[2], { type: 'url', meta: { url: 'https://' + m[2] } }), part(b.content.slice(at + m[2].length)));
      i += 1;
    }
  });

  // ================================================================ registrazione e accesso con NickServ
  const nick = Vue.observable({ known: BK.isKnown(), since: Date.now(), name: '' });
  BK.onKnown = (v) => { nick.known = v; };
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
        <p>Registrando <b>{{ name }}</b> nessun altro potrà usarlo. Per cambiarlo, prima di registrarlo tocca il nick accanto al campo di scrittura.</p>
        <label>Email <span>ci arriva il codice di conferma</span><input v-model.trim="mail" type="email" autocomplete="email" required></label>
        <label>Password<input v-model="pass" type="password" autocomplete="new-password" minlength="5" required></label>
        <label>Ripeti la password<input v-model="again" type="password" autocomplete="new-password" required></label>
        <p v-if="bad" class="bk-bad">{{ bad }}</p>
        <button class="bk-go" :disabled="!!bad || !mail || !pass || !again || left > 0 || busy">{{ left > 0 ? 'Aspetta ' + left + ' s: SimosNap vuole il nick in uso da un minuto' : busy ? 'Aspetto NickServ…' : 'Registra' }}</button>
      </form>
      <form v-if="step === 'login'" @submit.prevent="identify">
        <label>Password del nick<input v-model="pass" type="password" autocomplete="current-password" required></label>
        <button class="bk-go" :disabled="!pass || busy">{{ busy ? 'Aspetto NickServ…' : 'Accedi' }}</button>
      </form>
      <form v-if="step === 'code'" @submit.prevent="confirm">
        <p>Se ti è arrivata un'email da SimosNap, copia qui il codice che contiene. Guarda anche nello spam.</p>
        <label>Codice di conferma<input v-model.trim="code" autocomplete="one-time-code" autocapitalize="off" required></label>
        <button class="bk-go" :disabled="!code || busy">Conferma</button>
      </form>
      <div v-if="step === 'done'"><p>Il nick <b>{{ name }}</b> è riconosciuto.{{ later }}</p>
        <button type="button" class="bk-go" @click="close">Torna alla chat</button></div>
    </div></div>`,
    data: () => ({ step: 'new', mail: '', pass: '', again: '', code: '', reply: '', busy: false, name: network().nick, now: Date.now(), nick, keep: BK.keepsData() }),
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
    watch: { 'nick.known'(v) { if (v && this.step === 'login') this.finish(); } },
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
      confirm() { this.doing = 'confirm'; this.ask('CONFIRM ' + this.code); },
      finish() {
        this.busy = false;
        this.step = 'done';
        this.reply = '';
        BK.savePassword(this.name, this.pass);
        this.pass = this.again = this.code = '';
      },
      heard(m) {
        if (!this.doing) return;
        this.busy = false;
        this.reply = m;
        if (this.doing === 'identify' && /password accettata|sei già identificato|you are now (identified|recognized)/i.test(m)) this.finish();
        else if (this.doing === 'confirm' && /è stato confermato|has been confirmed/i.test(m)) this.finish();
        else if (this.doing === 'register') {
          if (/password più sicura|non è un indirizzo|limite di|60 secondi|già registrato|already registered|non valid|not a valid|non può essere|cannot be|sintassi|syntax|disabilitat|attendi|wait/i.test(m)) return;
          if (/registrat|registered|confirm|conferma|codice|passcode|email|e-mail/i.test(m)) this.step = 'code';
        }
      },
    },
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
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAccount(); });

  // ================================================================ testata: nick, elenco canali
  const Who = {
    data: () => ({ nick }),
    template: '<div v-if="!nick.known" class="bk-head"><a title="Registra il nick o accedi" @click="go"><i class="fa fa-sign-in" aria-hidden="true"></i> <span>Registra nick</span></a></div>',
    methods: { go: openAccount },
  };
  kiwi.addUi('header_channel', Who);
  kiwi.addUi('header_query', Who);
  kiwi.addUi('header_channel', {
    template: '<div class="bk-head"><a title="Tutti i canali" aria-label="Tutti i canali" @click="go"><i class="fa fa-list" aria-hidden="true"></i></a></div>',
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

  // riga in alto a sinistra: il proprio nick al posto del nome della rete
  kiwi.addUi('browser', {
    data: () => ({ nick }),
    computed: {
      me() { const n = network(); return n ? n.nick : ''; },
      on() { const n = network(); return !!n && n.state === 'connected'; },
    },
    template: '<div class="bk-me"><b>{{ me }}</b><small>{{ on ? "Connesso" : "Non in linea" }}<template v-if="on"> · <span v-if="nick.known">riconosciuto</span><a v-else @click="go">registra il nick</a></template></small></div>',
    methods: { go: openAccount },
  });
});
