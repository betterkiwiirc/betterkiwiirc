// Better Kiwi web - video ricevuti. Gli iPhone registrano in HEVC, che molti browser non leggono: in quel caso il
// video si converte qui, nel dispositivo di chi guarda (bk/lib/video.js, caricato solo se serve). Se non ci si riesce
// resta sempre un modo per scaricarlo o aprirlo altrove.
/* global kiwi, BK, KBLC, BKOnce */
kiwi.plugin('better-kiwi-video', (kiwi) => {
  'use strict';
  const { Vue } = kiwi;
  const jobs = new Map(); // indirizzo -> stato: Kiwi rifa' spesso l'elenco dei messaggi, il lavoro fatto non si perde
  const CODEC = 'Questo browser non legge il formato del video, di solito quello degli iPhone.';

  function jobOf(src) {
    if (!jobs.has(src)) jobs.set(src, Vue.observable({ step: '', src: '', pct: 0, error: '', tries: 0, blob: null, urls: [] }));
    return jobs.get(src);
  }
  const local = (j, blob) => { const u = URL.createObjectURL(blob); j.urls.push(u); return u; };
  BK.forgetVideo = (src) => {
    const j = jobs.get(src);
    if (j) j.urls.forEach((u) => URL.revokeObjectURL(u));
    jobs.delete(src);
  };

  // .mov e .mp4 sono lo stesso contenitore, ma alcuni browser rifiutano il nome "video/quicktime"
  async function named(blob) {
    const h = String.fromCharCode(...new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
    return h.slice(4, 8) === 'ftyp' ? new Blob([blob], { type: 'video/mp4' }) : blob;
  }
  async function convert(j, blob) {
    j.step = 'converto';
    j.pct = 0;
    const { convert: run } = await import(new URL('bk/lib/video.js', document.baseURI).href);
    const out = await run(blob, { onProgress: (p) => { j.pct = Math.round(p * 100); } });
    j.src = local(j, out.blob);
    j.step = 'ok';
  }

  async function start(item, j) {
    j.error = '';
    j.tries = 0;
    if (!item.read) { j.src = item.src; j.step = 'ok'; return; } // SimosNap: si puo' mostrare senza passare da nessuno
    j.step = 'carico';
    try {
      j.blob = Object.freeze(await named((await BK.loadFile(item.src)).blob));
      j.src = local(j, j.blob);
      j.step = 'ok';
      j.tries = 1;
    } catch (e) { j.step = 'ko'; j.error = BK.why(e); }
  }
  // Il browser non lo legge: prima il file vero (SimosNap non si legge da un altro sito: tramite cors.dev), poi la conversione.
  async function next(item, j) {
    if (j.step !== 'ok') return;
    j.src = '';
    const n = ++j.tries;
    try {
      if (!j.blob) {
        j.step = 'carico';
        j.pct = 0;
        j.blob = Object.freeze(await named(await BK.borrow(item.src, (p) => { j.pct = Math.round(p * 100); })));
      }
      if (n === 1) { j.src = local(j, j.blob); j.step = 'ok'; return; }
      if (n > 2) throw new Error('nemmeno la copia si legge');
      await convert(j, j.blob);
    } catch (e) {
      j.step = 'ko';
      j.error = CODEC + (j.blob ? ' Non sono riuscito nemmeno a convertirlo.' : '');
    }
  }
  async function fromDisk(j, file) {
    j.blob = Object.freeze(await named(file));
    j.src = local(j, j.blob);
    j.tries = 1;
    j.step = 'ok';
  }

  // Salva il video ricevuto; se la pagina non puo' leggerlo lo apre in un'altra scheda.
  BK.saveVideo = async (item, name) => {
    const j = jobs.get(item.src);
    const blob = (j && j.blob) || (item.read ? (await BK.loadFile(item.src)).blob : await BK.borrow(item.src).catch(() => null));
    if (blob) return BK.saveBlob(blob, name);
    window.open(item.src, '_blank', 'noopener');
    BK.toast('Si apre in un\'altra scheda: da lì premi Ctrl+S (Cmd+S su Mac) per salvarlo.');
    return true;
  };

  BK.Film = {
    props: ['item', 'name', 'own'],
    template: `<div class="bk-film">
      <video v-if="j.step === 'ok'" :key="j.src" :src="j.src" controls playsinline preload="metadata" @loadedmetadata="look" @error="bad" @play="$emit('seen')"></video>
      <p v-else-if="j.step === 'converto'" class="bk-film-note" role="status">Il browser non legge questo formato: preparo una copia che si vede. {{ j.pct }}%<progress max="100" :value="j.pct"></progress></p>
      <button v-else-if="j.step !== 'ko'" type="button" class="bk-pill" :disabled="j.step === 'carico'" @click="open"><i class="fa fa-play" aria-hidden="true"></i> {{ j.step === 'carico' ? 'Carico…' + (j.pct ? ' ' + j.pct + '%' : '') : 'Guarda il video' }}</button>
      <template v-else><p class="bk-film-note">{{ j.error }}</p>
        <div v-if="j.blob || !item.read" class="bk-film-do">
          <button v-if="j.blob" type="button" class="bk-pill" @click="save"><i class="fa fa-download" aria-hidden="true"></i> Scarica il video</button>
          <template v-else><a class="bk-pill" :href="item.src" target="_blank" rel="noopener noreferrer" @click="$emit('seen')"><i class="fa fa-external-link" aria-hidden="true"></i> Apri il video</a>
            <p class="bk-film-note">Per scaricarlo: tasto destro su "Apri il video" (sul telefono tieni premuto), poi salva il link. Si vede con VLC, oppure qui:</p>
            <button type="button" class="bk-pill" @click="$refs.file.click()"><i class="fa fa-folder-open" aria-hidden="true"></i> Scegli il video scaricato</button>
            <input ref="file" type="file" accept="video/*,.mov,.mp4,.m4v" hidden @change="disk"></template></div>
        <button v-else type="button" class="bk-pill" @click="open"><i class="fa fa-refresh" aria-hidden="true"></i> Riprova</button></template>
      <button v-if="!own && j.step !== 'ko'" type="button" class="bk-link" :disabled="saving" @click="save">{{ saving ? 'Scarico…' : 'Scarica il video' }}</button></div>`,
    data: () => ({ saving: false }),
    computed: { j() { return jobOf(this.item.src); } },
    methods: {
      open() { start(this.item, this.j); },
      bad() { next(this.item, this.j); },
      look(e) { if (!e.target.videoWidth) this.bad(); }, // Chrome senza HEVC fa partire il solo audio, senza dare errore
      disk(e) { const f = e.target.files[0]; if (f) fromDisk(this.j, f); },
      async save() { // sempre il file di partenza, anche se qui non si vede
        this.saving = true;
        try {
          await BK.saveVideo(this.item, this.name);
          this.$emit('seen');
        } catch (e) { BK.toast('Video non scaricato: ' + BK.why(e) + '.'); }
        this.saving = false;
      },
    },
  };
});
