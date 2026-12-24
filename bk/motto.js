// Better Kiwi web - messaggio personale: poche parole che chiunque legge aprendo la scheda, anche da altri client.
// Sta nel nome reale di IRC, dopo eta', genere e citta': "[25/F/Roma] Better Kiwi: cerco amici".
// Il Kiwi di SimosNap mostra quella parte alla voce "Nome reale". Non segna come assenti e non scrive nei canali.
// Il nome Better Kiwi viene prima: se il server accorcia la riga, si perde solo la fine del messaggio.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-motto', (kiwi) => {
  'use strict';
  const { Vue, state } = kiwi;
  const MAX = 60;
  const SLOGAN = ' - come KiwiIRC, ma meglio'; // per chi non scrive niente (testo approvato da Zafirho): mai un indirizzo
  const network = () => state.networks[0];
  const bytes = (s) => new TextEncoder().encode(s).length;
  // via caratteri di controllo, colori e parentesi quadre (separano eta', genere e citta')
  const clean = (s) => String(s || '').replace(/\x03(\d{1,2}(,\d{1,2})?)?/g, '').replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim();
  // pubblico e fuori dal nostro controllo: niente recapiti, e niente siti, che molti canali vietano
  const LINK = /https?:|www\.|[a-z0-9-]\.(com|it|net|org|io|me|gg|tv|app|eu|info|xyz|ly|co|chat|link|to|be|de|fr|uk|ru)(?![a-z0-9])/i;
  const PHONE = /(?:\d[\s.\-/]?){7,}/;
  const MAIL = /\S@\S/;
  const bad = (s) => (LINK.test(s) || MAIL.test(s) || PHONE.test(s) ? 'Niente siti, email o numeri di telefono: questo messaggio lo legge chiunque.' : '');

  // nome reale completo; room: quanti byte accetta il server, se lo ha detto
  function realname(asl, text, room) {
    const head = (asl ? asl + ' ' : '') + 'Better Kiwi';
    let t = [...(bad(clean(text)) ? '' : clean(text))].slice(0, MAX);
    while (room && t.length && bytes(head + ': ' + t.join('')) > room) t = t.slice(0, -1);
    if (t.length) return head + ': ' + t.join('').trim();
    return room && bytes(head + SLOGAN) > room ? head : head + SLOGAN;
  }
  // il messaggio dentro il nome reale di un'altra persona
  const read = (name) => clean((/(?:^|\] )Better Kiwi: (.*)$/.exec(name || '') || [])[1]);
  BK.motto = { MAX, DEFAULT: 'Better Kiwi' + SLOGAN, clean, bad, realname, read };

  const Box = {
    template: `<div class="bk-modal" @mousedown.self="close"><form class="bk-card" role="dialog" aria-label="Messaggio personale" @submit.prevent="save">
      <header><h1>Messaggio personale</h1><button type="button" class="bk-x" aria-label="Chiudi" @click="close">×</button></header>
      <template v-if="later"><p>{{ text ? 'Salvato.' : 'Tolto.' }} Questo server lo aggiorna quando entri: gli altri vedranno la modifica dal prossimo ingresso.</p>
        <button type="button" class="bk-go" @click="again">Esci e rientra ora</button><button type="button" class="bk-second" @click="close">Più tardi</button></template>
      <template v-else>
        <label>Che cosa vuoi far sapere di te?<input ref="text" v-model="text" name="motto" :maxlength="max" autocomplete="off" placeholder="es. Cerco amici con cui parlare di musica"></label>
        <p class="bk-help" :class="{ bad: wrong }" role="status">{{ wrong || 'Lo legge chiunque apra la tua scheda, anche con altri client. Se lo lasci vuoto, al suo posto c\\u2019è "Better Kiwi - come KiwiIRC, ma meglio".' }}</p>
        <button class="bk-go" :disabled="!!wrong">{{ text.trim() || !had ? 'Salva' : 'Togli il messaggio' }}</button>
      </template></form></div>`,
    data: () => ({ text: BK.motto.get(), had: !!BK.motto.get(), later: false, max: MAX }),
    computed: { wrong() { return bad(clean(this.text)); } },
    mounted() { this.$nextTick(() => this.$refs.text.focus()); },
    methods: {
      close() { closeBox(); },
      again() { location.reload(); },
      save() {
        if (this.wrong) return;
        this.text = clean(this.text);
        if (this.text === BK.motto.get()) { closeBox(); return; }
        if (BK.motto.set(this.text)) { BK.toast(this.text ? 'Messaggio personale aggiornato.' : 'Messaggio personale tolto.'); closeBox(); } else this.later = true;
      },
    },
  };
  let box = null;
  function closeBox() {
    if (!box) return;
    box.$el.remove();
    box.$destroy();
    box = null;
  }
  BK.openMotto = () => {
    const n = network();
    if (box || !n) return;
    if (n.state !== 'connected') { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    box = new (Vue.extend(Box))();
    box.$mount();
    document.body.appendChild(box.$el);
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBox(); });
});
