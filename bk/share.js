// Better Kiwi web - "Condividi Better Kiwi con gli amici": riquadro coi social, voce nel menu ⋮ (find.js) e invito dopo l'ingresso.
// Chiesto da Zafirho (26/12/2026). E' per chi sta fuori dalla chat: l'"Invita" della scheda utente (userbox.js) resta a parte.
// Sono semplici link: nessuno script dei social, e nel testo non c'e' mai il nick.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-condividi', (kiwi) => {
  'use strict';
  const { state, Vue } = kiwi;
  const LINK = 'https://betterkiwi.it/';
  const TITLE = 'Better Kiwi, la chat anonima che ti tutela';
  const TEXT = 'Ti consiglio Better Kiwi: una chat gratuita e anonima per conoscere gente nuova. Scegli un nick ed entri, senza registrarti.';
  const u = encodeURIComponent;
  const WAYS = [
    { name: 'WhatsApp', icon: 'fa-whatsapp', colour: '#1f8a4c', url: 'https://wa.me/?text=' + u(TEXT + ' ' + LINK) },
    { name: 'Telegram', icon: 'fa-telegram', colour: '#1c7fb8', url: 'https://t.me/share/url?url=' + u(LINK) + '&text=' + u(TEXT) },
    { name: 'Facebook', icon: 'fa-facebook', colour: '#1866d6', url: 'https://www.facebook.com/sharer/sharer.php?u=' + u(LINK) },
    { name: 'X', icon: '', colour: '#000', url: 'https://x.com/intent/post?text=' + u(TEXT) + '&url=' + u(LINK) },
    { name: 'E-mail', icon: 'fa-envelope', colour: '#8a5a12', url: 'mailto:?subject=' + u(TITLE) + '&body=' + u(TEXT + '\n\n' + LINK) },
  ];

  // ================================================================ quando proporlo: chi chiude o condivide non lo rivede per un po'
  const KEY = 'condividi_v1'; // non prima di questa data
  const DAY = 864e5;
  const hint = Vue.observable({ on: !(Number(BK.read(KEY)) > Date.now()), inside: false });
  const later = (days) => { hint.on = false; BK.write(KEY, Date.now() + days * DAY); };

  const Box = {
    data: () => ({ WAYS, LINK, done: false, more: !!navigator.share }),
    template: `<div class="bk-share">
      <p>Scegli dove mandarlo: prima di pubblicare puoi cambiare il testo. Il tuo nick non compare.</p>
      <div class="bk-share-ways"><a v-for="w in WAYS" :key="w.name" :href="w.url" target="_blank" rel="noopener noreferrer" @click="used"><i class="fa" :class="w.icon" :style="{ background: w.colour }" aria-hidden="true">{{ w.icon ? '' : 'X' }}</i>{{ w.name }}</a>
        <button v-if="more" type="button" @click="other"><i class="fa fa-share-alt" aria-hidden="true"></i>Altre app</button>
        <a v-else href="https://www.threads.net/intent/post?text=${u(TEXT + ' ' + LINK)}" target="_blank" rel="noopener noreferrer" @click="used"><i class="fa fa-at" aria-hidden="true"></i>Threads</a></div>
      <div class="bk-share-link"><input ref="link" :value="LINK" readonly aria-label="Link di Better Kiwi" @focus="$event.target.select()"><button type="button" class="bk-go" @click="copy">{{ done ? 'Copiato' : 'Copia il link' }}</button></div>
      <div class="bk-share-qr"><img src="bk/icons/qr.svg" width="112" height="112" alt="Codice QR che apre betterkiwi.it"><span><b>Siete vicini?</b>Fai inquadrare il codice con la fotocamera del telefono: si apre la pagina di ingresso.</span></div></div>`,
    methods: {
      used() { later(90); },
      other() { navigator.share({ title: TITLE, text: TEXT, url: LINK }).then(() => later(90), () => { /* chiusa senza scegliere */ }); },
      async copy() {
        try { await navigator.clipboard.writeText(LINK); } catch (e) {
          this.$refs.link.focus();
          this.$refs.link.select();
          if (!document.execCommand('copy')) { BK.toast('Il browser non permette di copiare da qui: tieni premuto sul link e scegli Copia.'); return; }
        }
        this.done = true;
        later(90);
      },
    },
  };
  let open = null;
  BK.share = () => {
    if (open) return;
    const box = new (Vue.extend(Box))().$mount();
    open = BK.dialog('Condividi Better Kiwi con gli amici', () => { open = null; box.$destroy(); });
    open.card.append(box.$el);
  };

  // ================================================================ invito dopo l'ingresso
  // Al computer: riquadro in fondo alla colonna delle chat, dove di solito e' vuoto. Al telefono la colonna e' chiusa:
  // una riga nel canale, che scorre via coi messaggi. Mai sopra la chat.
  kiwi.addUi('browser', {
    data: () => ({ hint }),
    template: `<div v-if="hint.on && hint.inside" class="bk-share-card"><button type="button" class="bk-share-go" @click="go"><i class="fa fa-share-alt" aria-hidden="true"></i><span>Condividi Better Kiwi con gli amici</span></button><button type="button" class="bk-x" title="Chiudi" aria-label="Chiudi l'invito a condividere" @click="shut">×</button></div>`,
    methods: { go() { BK.share(); }, shut() { later(30); } },
  });
  let told = false;
  kiwi.on('irc.join', (ev, n) => {
    if (hint.inside || !n || ev.nick !== n.nick) return;
    hint.inside = true;
    setTimeout(() => {
      const b = state.getActiveBuffer();
      if (told || !hint.on || !state.ui.is_narrow || !b || !b.isChannel() || !b.joined) return;
      told = true;
      BK.note(b, 'Ti trovi bene qui? Fai conoscere Better Kiwi ai tuoi amici.', [{ label: 'Condividi', run: () => BK.share() }]);
      BK.write(KEY, Date.now() + 30 * DAY); // una riga al mese; nel menu a sinistra resta fino alla prossima apertura
    }, 90000);
  });
});
