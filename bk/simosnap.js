// Better Kiwi web - caricamento ufficiale di SimosNap (media.simosnap.com) per chi e' registrato.
// Il server dei file accetta solo le pagine nel suo elenco (CorsOrigins). Il client lo chiede ogni tanto:
// appena SimosNap aggiunge il nostro indirizzo, foto e note audio passano da qui senza aggiornamenti.
// Protocollo: tus 1.0.0 + EXTJWT, come il plugin fileuploader di KiwiIRC. Mai provato sul server vero.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-simosnap', (kiwi) => {
  'use strict';
  const conf = kiwi.state.settings.betterKiwi || {};
  const SERVER = (conf.files || 'https://media.simosnap.com').replace(/\/$/, '');
  const LIMITS = { image: 8e6, audio: 12e6 };
  let allowed = false;
  let checked = 0;

  async function check() {
    if (!BK.home || Date.now() - checked < 15 * 60000) return;
    checked = Date.now();
    try {
      await fetch(SERVER + '/better-kiwiirc/permesso', { credentials: 'omit', cache: 'no-store' });
      allowed = true; // la risposta e' leggibile: il nostro indirizzo e' nell'elenco
    } catch (e) {
      allowed = false;
    }
  }
  const network = () => kiwi.state.networks[0];
  const jwt = () => { const n = network(); return !!n && n.ircClient.network.options.EXTJWT === '1'; };
  const on = () => allowed && BK.isKnown() && !!network() && network().state === 'connected';

  function token() {
    return new Promise((resolve, reject) => {
      const n = network();
      let full = '';
      const timer = setTimeout(() => { kiwi.off('irc.raw.EXTJWT', got); reject(new Error('SimosNap non conferma il nick')); }, 10000);
      function got(cmd, ev, net) {
        if (net !== n) return;
        ev.handled = true;
        full += ev.params[ev.params.length - 1];
        if (ev.params.length === 4) return; // continua nel messaggio dopo
        clearTimeout(timer);
        kiwi.off('irc.raw.EXTJWT', got);
        resolve(full);
      }
      kiwi.on('irc.raw.EXTJWT', got);
      n.ircClient.raw('EXTJWT', '*');
    });
  }
  BK.simosnapToken = token;
  const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

  async function upload(blob, name) {
    const type = (blob.type || 'application/octet-stream').split(';')[0];
    const max = LIMITS[type.split('/')[0]];
    if (max && blob.size > max) throw new Error('il file supera il limite di SimosNap');
    const meta = { name, filename: name, type, filetype: type };
    if (jwt()) meta.extjwt = await token();
    const head = { 'Tus-Resumable': '1.0.0' };
    const r = await fetch(SERVER + '/', {
      method: 'POST',
      credentials: 'omit',
      headers: Object.assign({ 'Upload-Length': String(blob.size), 'Upload-Metadata': Object.keys(meta).map((k) => k + ' ' + b64(meta[k])).join(',') }, head),
    });
    if (r.status === 401) throw new Error('SimosNap chiede un nick registrato');
    const place = r.headers.get('Location');
    if (r.status !== 201 || !place) throw new Error('SimosNap ha risposto ' + r.status);
    const at = new URL(place, SERVER + '/').href;
    const w = await fetch(at, { method: 'PATCH', credentials: 'omit', headers: Object.assign({ 'Upload-Offset': '0', 'Content-Type': 'application/offset+octet-stream' }, head), body: blob });
    if (w.status !== 204) throw new Error('caricamento interrotto (' + w.status + ')');
    const id = at.replace(/\/$/, '').split('/').pop();
    return { url: `${SERVER}/files/${id}/${encodeURIComponent(name)}`, info: { size: blob.size, type, expires: Math.floor(Date.now() / 1000) + 7 * 86400 } };
  }
  function say(buffer, res) {
    if (buffer.getNetwork().state !== 'connected') throw new Error('non sei in linea, riprova appena torna la connessione');
    buffer.say('Uploaded file: ' + res.url, { tags: { '+kiwiirc.com/fileuploader': JSON.stringify(res.info) } });
  }
  BK.simos = { on, upload, say, check };
  kiwi.on('irc.raw.900', check);
  setInterval(() => { if (BK.isKnown()) check(); }, 60000);
});
