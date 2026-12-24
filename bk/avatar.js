// Better Kiwi web - avatar di chi ha il nick registrato, sul servizio di SimosNap.
// Protocollo del loro plugin-avatar-upload.js: gettone EXTJWT in "authorization", PNG 200x200 nel campo "image".
/* global kiwi, BK */
kiwi.plugin('better-kiwi-avatar', (kiwi) => {
  'use strict';
  const { Vue, state } = kiwi;
  const API = (state.settings.betterKiwi || {}).avatarUpload || 'https://www.simosnap.org/upload.php';
  const SIZE = 200;
  const network = () => state.networks[0];

  const Box = {
    template: `<div class="bk-modal" @mousedown.self="close"><div class="bk-card" role="dialog" aria-label="Foto profilo">
      <header><h1>{{ done ? 'Fatto' : 'Foto profilo' }}</h1><button type="button" class="bk-x" aria-label="Chiudi" @click="close">×</button></header>
      <p v-if="error" class="bk-error" role="alert">{{ error }}</p>
      <template v-if="done"><p>La nuova foto profilo è online. Chi è già in chat potrebbe vederla dopo aver ricaricato la pagina.</p>
        <button type="button" class="bk-go" @click="close">Torna alla chat</button></template>
      <template v-else>
        <canvas v-show="img" ref="view" class="bk-ava" width="${SIZE}" height="${SIZE}" aria-label="Anteprima della foto profilo" @pointerdown="grab" @pointermove="move" @pointerup="hold = null" @pointercancel="hold = null"></canvas>
        <template v-if="img">
          <label>Ingrandisci<input v-model.number="zoom" type="range" min="1" max="4" step="0.05"></label>
          <p><small>Trascina la foto per centrarla.</small></p>
          <ul class="bk-list"><li>La foto profilo è pubblica: la vede chiunque sia in chat, anche con altri client.</li><li>Sono vietate nudità e immagini sessuali o per soli adulti: SimosNap può sospendere l'account.</li></ul>
          <label class="bk-check"><input v-model="agreed" type="checkbox"><span>La foto rispetta queste regole</span></label>
          <button type="button" class="bk-go" :disabled="!agreed || busy" @click="send">{{ busy ? 'Carico…' : 'Usa questa foto' }}</button>
        </template>
        <p v-else>Scegli una foto o un disegno. È legata al tuo nick registrato e resta su SimosNap. Serve un nick registrato da almeno 24 ore.</p>
        <button type="button" :class="img ? 'bk-second' : 'bk-go'" :disabled="busy" @click="$refs.file.click()">{{ img ? 'Cambia foto' : 'Scegli una foto' }}</button>
        <input ref="file" type="file" accept="image/*" hidden @change="load">
      </template></div></div>`,
    data: () => ({ img: null, zoom: 1, x: 0.5, y: 0.5, hold: null, agreed: false, busy: false, done: false, error: '' }),
    watch: { zoom() { this.draw(); } },
    methods: {
      close() { closeBox(); },
      load(ev) {
        const file = ev.target.files[0];
        ev.target.value = '';
        if (!file) return;
        this.error = '';
        const url = URL.createObjectURL(file);
        const i = new Image();
        i.onload = () => {
          URL.revokeObjectURL(url);
          this.img = Object.freeze({ el: i });
          Object.assign(this, { zoom: 1, x: 0.5, y: 0.5, agreed: false });
          this.$nextTick(this.draw);
        };
        i.onerror = () => { URL.revokeObjectURL(url); this.error = 'Non riesco a leggere questa immagine: prova con una foto JPG o PNG.'; };
        i.src = url;
      },
      side() { return Math.min(this.img.el.naturalWidth, this.img.el.naturalHeight) / this.zoom; },
      draw() {
        if (!this.img) return;
        const { el } = this.img;
        const s = this.side();
        const g = this.$refs.view.getContext('2d');
        g.clearRect(0, 0, SIZE, SIZE);
        g.imageSmoothingQuality = 'high';
        g.drawImage(el, (el.naturalWidth - s) * this.x, (el.naturalHeight - s) * this.y, s, s, 0, 0, SIZE, SIZE);
      },
      grab(e) {
        e.target.setPointerCapture(e.pointerId);
        this.hold = { px: e.clientX, py: e.clientY, x: this.x, y: this.y };
      },
      move(e) {
        if (!this.hold) return;
        const { el } = this.img;
        const s = this.side();
        const at = (from, d, room) => (room > 0 ? Math.max(0, Math.min(1, from - (d * s) / SIZE / room)) : 0.5);
        this.x = at(this.hold.x, e.clientX - this.hold.px, el.naturalWidth - s);
        this.y = at(this.hold.y, e.clientY - this.hold.py, el.naturalHeight - s);
        this.draw();
      },
      async send() {
        this.busy = true;
        this.error = '';
        try {
          const png = await new Promise((r) => { this.$refs.view.toBlob(r, 'image/png'); });
          const body = new FormData();
          body.append('image', png, 'avatar.png');
          const authorization = await BK.simosnapToken();
          const r = await fetch(API, { method: 'POST', headers: { authorization }, body, credentials: 'omit' })
            .catch(() => { throw new Error('SimosNap non è raggiungibile: riprova tra poco.'); });
          if (!r.ok) {
            const why = (await r.text().catch(() => '')).trim();
            throw new Error(why === 'ACCOUNT_TOO_NEW' ? 'Il tuo nick deve essere registrato da almeno 24 ore: riprova più tardi.' : 'SimosNap ha rifiutato l\'immagine (codice ' + r.status + '). Riprova o scegline un\'altra.');
          }
          const n = network();
          const me = state.getUser(n.id, n.nick);
          BK.newPhoto(n, (me && me.account) || n.nick);
          this.done = true;
        } catch (e) {
          this.error = e.message;
        }
        this.busy = false;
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
  BK.openAvatar = () => BK.minors.guard(openAvatar);
  const openAvatar = () => {
    const n = network();
    if (box || !n) return;
    if (n.state !== 'connected') { BK.toast('Non sei in linea: riprova appena torna la connessione.'); return; }
    if (BK.minors.refuse()) return;
    if (!BK.isKnown()) { BK.openAccount(); return; }
    box = new (Vue.extend(Box))();
    box.$mount();
    document.body.appendChild(box.$el);
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBox(); });
});
