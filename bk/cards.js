// Better Kiwi web - contenuti che SimosNap aggiunge alla chat: ponte con Telegram, MediaBot, radio, biografia, dati dei canali.
// Formati letti il 26/12/2026 nei componenti del loro Kiwi (plugin-fileuploader-viewer, plugin-mediabot, plugin-custom-userbox,
// plugin-channel-extra-info). Le immagini dei loro riquadri non si caricano: restano testo e pulsanti.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-riquadri', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  if (!BK.home) return;
  const low = (s) => String(s || '').toLowerCase();
  const REST = 'https://www.simosnap.org/rest/service.php/';
  const strip = (s) => BK.msg.strip(String(s || '')).replace(/\u00a0/g, ' ').trim();
  const web = (u) => { try { const x = new URL(/^https?:/i.test(u) ? u : 'https://' + u); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : ''; } catch (e) { return ''; } };
  const decode = (v) => {
    const bin = atob(String(v).replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
  };

  // ================================================================ messaggi dal ponte con Telegram: citazione come le altre
  kiwi.on('message.new', ({ message: m }) => {
    const t = m && m.tags && m.tags['+simosnap.org/telegramreply'];
    if (!t || m.type !== 'privmsg') return;
    let r;
    try { r = decode(t); } catch (e) { return; } // illeggibile: resta il testo intero
    if (!r || typeof r.text !== 'string') return;
    m.tags = Object.assign({}, m.tags, { 'bk/quote': { nick: strip(r.nick).slice(0, 40) || 'Telegram', text: strip(r.text).slice(0, 200) } });
    m.message = m.message.replace(/\s*\(re\s+@[^:]+:\s*[\s\S]*?\)\s*$/i, '') || m.message;
  });

  // ================================================================ MediaBot
  const Links = {
    props: ['icon', 'title', 'lines', 'links', 'station'],
    data: () => ({ radio }),
    template: `<div class="kiwi-messagelist-body bk-bot"><b><i class="fa" :class="icon" aria-hidden="true"></i> {{ title }}</b><span v-for="(l, i) in lines" :key="i">{{ l }}</span>
      <span v-if="links.length || station" class="bk-note-acts"><button v-if="station" type="button" @click.stop="play">Ascolta la radio</button><a v-for="l in links" :key="l[1]" :href="l[1]" target="_blank" rel="noopener noreferrer">{{ l[0] }}</a></span></div>`,
    methods: { play() { openRadio(this.station); } },
  };
  const long = (s) => { const h = Math.floor(s / 3600); const two = (x) => String(Math.floor(x)).padStart(2, '0'); return s > 0 ? (h ? h + ':' + two((s % 3600) / 60) : Math.floor(s / 60)) + ':' + two(s % 60) : ''; };
  const iso = (t) => { const x = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(t || ''); return x ? long((x[1] || 0) * 86400 + (x[2] || 0) * 3600 + (x[3] || 0) * 60 + Number(x[4] || 0)) : ''; };
  const after = (m) => strip(m.message).split(' *** ').slice(1).join(' *** ').trim();
  const cut = (v) => String(v).split(';').map(strip);
  const READ = {
    youtube(v, m) {
      const [id, time, , channel, nick] = cut(v);
      return /^[\w-]{6,20}$/.test(id) && { icon: 'fa-youtube-play', title: after(m) || 'Video di YouTube', lines: [[channel, iso(time), nick && 'condiviso da ' + nick].filter(Boolean).join(' · ')], links: [['Guarda su YouTube', 'https://www.youtube.com/watch?v=' + id]] };
    },
    mixcloud(v, m) {
      const [path, time, nick] = cut(v);
      return /^[\w%./-]+$/.test(path) && { icon: 'fa-mixcloud', title: after(m).split('[*]').map((x) => x.trim()).filter(Boolean).join(' - ') || 'Mix di Mixcloud', lines: [[long(Number(time)), nick && 'condiviso da ' + nick].filter(Boolean).join(' · ')], links: [['Ascolta su Mixcloud', 'https://www.mixcloud.com/' + path.replace(/^\//, '')]] };
    },
    news(v) {
      const [name, , title, link] = cut(v);
      return title && { icon: 'fa-newspaper-o', title: name || 'Notizie', lines: [title], links: web(link) ? [['Leggi la notizia', web(link)]] : [] };
    },
    oroscopo(v) {
      const [sign, link, text] = cut(v);
      return text && { icon: 'fa-star-o', title: 'Oroscopo: ' + sign, lines: [text], links: web(link) ? [['Leggi tutto', web(link)]] : [] };
    },
    meteo(v) {
      const [city, desc, temp, feels, from, speed, cloud, wet, page, , press, date, see] = cut(v);
      return city && { icon: 'fa-cloud', title: 'Meteo: ' + city, lines: [`${desc}, ${temp}°, percepiti ${feels}°`, `Vento ${speed} ${from}, nuvole ${cloud}%, umidità ${wet}%, pressione ${press}` + (Number(see) ? `, visibilità ${Number(see) / 1000} km` : ''), date].filter(Boolean), links: /^[\w%.,+-]+$/.test(page || '') ? [['Previsioni', 'https://media.simosnap.com/meteo/' + page]] : [] };
    },
    quote(v, m) {
      const q = JSON.parse(v);
      const said = /"([\s\S]*)"/.exec(strip(m.message));
      return { icon: 'fa-quote-left', title: strip(q.nick), lines: [said ? said[1] : strip(m.message), `Citazione ${Number(q.id)}, aggiunta da ${strip(q.quoter)}`], links: [] };
    },
    radio_station(v) { const [name] = cut(v); return name && { icon: 'fa-headphones', title: name, lines: [], links: [], station: name }; },
    radio_stream(v) { const [song, rate, name] = cut(v); return name && { icon: 'fa-headphones', title: name, lines: [[song && 'In onda: ' + song, Number(rate) && rate + ' kb/s'].filter(Boolean).join(' · ')], links: [], station: name }; },
  };
  kiwi.on('message.new', ({ message: m }) => {
    if (!m || m.type !== 'privmsg' || low(m.nick) !== 'mediabot' || !m.tags) return;
    const kind = Object.keys(READ).find((k) => m.tags['+simosnap.org/' + k]);
    if (!kind) return;
    let card = null;
    try { card = READ[kind](m.tags['+simosnap.org/' + kind], m); } catch (e) { return; } // formato cambiato: resta il messaggio di testo
    if (!card) return;
    m.bodyTemplate = Links;
    m.bodyTemplateProps = Object.assign({ station: '' }, card);
    m.hasRendered = false;
  });

  // ================================================================ radio
  const LIST = 'https://radio.simosnap.com/playlist.json';
  const RADIO = 'radio_v1'; // { name, vol }
  const saved = Object.assign({ name: '', vol: 0.8 }, BK.read(RADIO));
  const radio = Vue.observable({ open: false, small: false, all: [], name: saved.name, vol: saved.vol, on: false, say: '' });
  let sound = null;
  const one = () => radio.all.find((s) => s.name === radio.name);
  const keep = () => BK.write(RADIO, { name: radio.name, vol: radio.vol });
  async function stations() {
    if (radio.all.length) return;
    radio.say = 'Cerco le stazioni…';
    try {
      const got = await (await fetch(LIST, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })).json();
      radio.all = Object.values(got).filter((s) => s && typeof s.name === 'string' && /^https:\/\//.test(s.source || '')).map((s) => ({ name: strip(s.name), source: s.source, text: strip(s.description).slice(0, 160) }));
      radio.say = radio.all.length ? '' : 'In questo momento non ci sono stazioni.';
    } catch (e) { radio.say = 'L\'elenco delle stazioni di SimosNap non risponde: riprova tra poco.'; }
    if (!one() && radio.all.length) radio.name = radio.all[0].name;
  }
  function stop() {
    radio.on = false;
    if (!sound) return;
    sound.pause();
    sound.removeAttribute('src'); // interrompe anche lo scaricamento
    sound.load();
    sound = null;
  }
  function start() {
    const s = one();
    if (!s) return;
    stop();
    const a = new Audio(s.source);
    sound = a;
    a.volume = radio.vol;
    radio.on = true;
    radio.say = 'Mi collego…';
    a.onplaying = () => { if (sound === a) radio.say = ''; };
    const fail = () => { if (sound !== a) return; stop(); radio.say = 'Questa stazione ora non si sente: provane un\'altra.'; if (radio.small) BK.toast('La radio si è fermata: ' + s.name + ' ora non si sente.'); };
    a.onerror = fail;
    a.play().catch(fail);
    keep();
  }
  async function openRadio(name) {
    Object.assign(radio, { open: true, small: false });
    await stations();
    if (name && radio.all.some((s) => s.name === name)) { radio.name = name; start(); }
  }
  BK.radio = openRadio;
  const Radio = Vue.extend({
    data: () => ({ radio }),
    computed: { text() { const s = one(); return this.radio.say || (s && s.text) || ''; } },
    template: `<section v-if="radio.open && !radio.small" id="bk-radio" aria-label="Radio"><header><b><i class="fa fa-headphones" aria-hidden="true"></i> Radio di SimosNap</b><button type="button" class="bk-x bk-radio-less" title="Riduci a icona: la radio continua" aria-label="Riduci a icona" @click="radio.small = true">–</button><button type="button" class="bk-x" title="Spegni e chiudi" aria-label="Spegni e chiudi" @click="close">×</button></header>
      <div class="bk-radio-row"><button type="button" class="bk-radio-go" :disabled="!radio.all.length" :title="radio.on ? 'Ferma' : 'Ascolta'" :aria-label="radio.on ? 'Ferma' : 'Ascolta'" @click="flip"><i class="fa" :class="radio.on ? 'fa-stop' : 'fa-play'" aria-hidden="true"></i></button>
      <select v-model="radio.name" aria-label="Stazione" :disabled="!radio.all.length" @change="pick"><option v-for="s in radio.all" :key="s.name" :value="s.name">{{ s.name }}</option></select></div>
      <label class="bk-radio-row"><i class="fa fa-volume-up" aria-hidden="true"></i><input v-model.number="radio.vol" type="range" min="0" max="1" step="0.05" aria-label="Volume" @input="loud"></label>
      <p v-if="text" role="status">{{ text }}</p></section>`,
    methods: {
      flip() { if (radio.on) { stop(); radio.say = ''; } else start(); },
      pick() { keep(); radio.say = ''; if (radio.on) start(); },
      loud() { if (sound) sound.volume = radio.vol; keep(); },
      close() { stop(); radio.open = radio.small = false; radio.say = ''; },
    },
  });
  new Radio().$mount(document.body.appendChild(document.createElement('div')));
  // ridotta: una cuffia nella barra in alto, accanto al menu, in ogni chat
  const Tiny = {
    data: () => ({ radio }),
    template: `<div v-if="radio.open && radio.small" class="bk-head bk-radio-tiny"><a role="button" tabindex="0" :title="said" :aria-label="said" @click="grow" @keydown.enter.prevent="grow" @keydown.space.prevent="grow"><i class="fa fa-headphones" :class="{ on: radio.on }" aria-hidden="true"></i></a></div>`,
    computed: { said() { return (radio.on ? 'In ascolto: ' + radio.name : 'Radio ferma') + '. Apri la radio'; } },
    methods: { grow() { radio.small = false; } },
  };
  kiwi.addUi('header_channel', Tiny);
  kiwi.addUi('header_query', Tiny);

  // ================================================================ biografia e interessi (li scrive chi ha un nick registrato, sul sito di SimosNap)
  const asked = new Map(); // indirizzo -> Promise, per dieci minuti
  function ask(what, name) {
    const url = REST + what + '/' + encodeURIComponent(name);
    if (!asked.has(url)) {
      asked.set(url, fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
      setTimeout(() => asked.delete(url), 10 * 60000);
    }
    return asked.get(url);
  }
  Vue.component('bk-bio', {
    props: ['account', 'mine'],
    data: () => ({ bio: '', likes: [] }),
    template: `<div v-if="bio || likes.length || mine" class="bk-bio"><template v-if="bio"><b>Biografia</b><p>{{ bio }}</p></template>
      <template v-if="likes.length"><b>Interessi</b><p class="bk-likes"><span v-for="l in likes" :key="l">{{ l }}</span></p></template>
      <a v-if="mine" class="bk-link" href="https://www.simosnap.org/account#chatprofile" target="_blank" rel="noopener noreferrer">{{ bio || likes.length ? 'Cambia' : 'Scrivi' }} biografia e interessi sul sito di SimosNap</a></div>`,
    watch: { account: { immediate: true, handler: 'load' } },
    methods: {
      async load() {
        const who = this.account;
        Object.assign(this, { bio: '', likes: [] });
        if (!who) return;
        const d = await ask('userprofilepublic', who) || {};
        if (this._isDestroyed || who !== this.account) return;
        this.bio = typeof d.bio === 'string' ? d.bio.trim().slice(0, 1000) : '';
        this.likes = [...new Set((Array.isArray(d.interests) ? d.interests : []).map((x) => strip(x && x.name)).filter(Boolean))].slice(0, 40);
      },
    },
  });

  // ================================================================ dati pubblici del canale
  const SITES = [['URL', 'Sito'], ['FACEBOOK', 'Facebook'], ['TWITTER', 'Twitter'], ['YOUTUBE', 'YouTube'], ['TWITCH', 'Twitch'], ['GITHUB', 'GitHub']];
  kiwi.addUi('about_buffer', {
    data: () => ({ more: {}, base: {} }),
    template: `<dl v-if="rows.length" class="bk-facts bk-room"><template v-for="r in rows"><dt :key="r[0]">{{ r[0] }}</dt><dd :key="r[0] + 1"><a v-if="r[2]" class="bk-link" :href="r[2]" target="_blank" rel="noopener noreferrer">{{ r[1] }}</a><template v-else>{{ r[1] }}</template></dd></template></dl>
      <p v-else class="bk-room">Di questo canale non ci sono altre informazioni.</p>`,
    computed: {
      name() { const b = state.getActiveBuffer(); return b && b.isChannel() ? b.name : ''; },
      rows() {
        const { more, base } = this;
        const out = [];
        if (base.chan_founder) out.push(['Fondato da', strip(base.chan_founder)]);
        if (more.CATEGORIA) out.push(['Categoria', strip(more.CATEGORIA)]);
        const day = base.users_max_time && new Date(base.users_max_time.replace(' ', 'T'));
        if (base.users_max) out.push(['Più affollato', base.users_max + ' persone' + (day && !Number.isNaN(day.getTime()) ? ', il ' + day.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) : '')]);
        for (const [k, label] of SITES) { const u = more[k] && web(strip(more[k])); if (u) out.push([label, new URL(u).hostname.replace(/^www\./, '') + new URL(u).pathname.replace(/\/$/, ''), u]); }
        return out;
      },
    },
    watch: {
      name: {
        immediate: true,
        async handler(name) {
          Object.assign(this, { more: {}, base: {} });
          if (!name) return;
          const [more, base] = await Promise.all([ask('cmisc', name), ask('fullchannels', name)]);
          if (!this._isDestroyed && name === this.name) Object.assign(this, { more: more || {}, base: base || {} });
        },
      },
    },
  }, { title: 'Informazioni' });
});
