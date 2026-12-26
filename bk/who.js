// Better Kiwi web - lista del canale: la provenienza accanto al nick e i filtri per genere, eta' e provenienza.
// I dati sono quelli che ognuno scrive entrando ([eta'/genere/citta'], letti dal plugin asl). La lista e' quella di
// Kiwi: build.mjs ci innesta <bk-lista> (i filtri), <bk-from> (la provenienza) e BK.who.ok (chi resta in elenco).
/* global kiwi, BK */
kiwi.plugin('better-kiwi-lista', (kiwi) => {
  'use strict';
  const { Vue, state } = kiwi;
  const ADULT = 18;
  const SEX = [['_female', 'Donna'], ['_male', 'Uomo'], ['_other', 'Altro']];
  const f = Vue.observable({ sex: [], from: '', to: '', place: '', pick: false, live: false }); // pick: provenienza scelta dall'elenco, quindi esatta
  const news = Vue.observable({ n: 0 }); // il plugin asl scrive i dati fuori da Vue: dopo di lui si avvisa la lista
  const bump = () => { news.n += 1; };
  kiwi.on('irc.wholist', bump);
  kiwi.on('irc.join', bump);
  kiwi.on('irc.setname', bump);

  // chi ha scritto, o sta scrivendo, negli ultimi minuti: il Kiwi di SimosNap li mette in un gruppo a parte
  const LIVE = 5 * 60000;
  const spoke = new Map(); // "rete/canale/nick" -> quando
  const spokeKey = (n, name, nick) => (n + '/' + name + '/' + nick).toLowerCase();
  const heard = (cmd, ev, n) => {
    const to = (ev.params || [])[0];
    if (!n || !ev.nick || !n.isChannelName(to || '') || (ev.tags && ev.tags.batch)) return; // batch: cronologia
    if (cmd === 'TAGMSG' && (ev.tags || {})['+typing'] !== 'active') return;
    const k = spokeKey(n.id, to, ev.nick);
    const fresh = !(Date.now() - spoke.get(k) < LIVE);
    spoke.set(k, Date.now());
    if (f.live && fresh) bump();
  };
  kiwi.on('irc.raw.PRIVMSG', heard);
  kiwi.on('irc.raw.TAGMSG', heard);
  setInterval(() => {
    let gone = false;
    spoke.forEach((t, k) => { if (Date.now() - t >= LIVE) { spoke.delete(k); gone = true; } });
    if (gone && f.live) bump();
  }, 15000);
  const live = (u) => { const b = state.getActiveBuffer(); return news.n >= 0 && !!b && spoke.has(spokeKey(b.networkid, b.name, u.nick)); };

  const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const asl = (u) => (news.n >= 0 && u && u.asl) || {};
  const place = (u) => { const l = String(asl(u).l || '').trim(); return /^[*\-.?/\s]*$/.test(l) ? '' : l; };
  const minor = (u) => Number(asl(u).a) > 0 && Number(asl(u).a) < ADULT;
  const on = () => !!(f.live || f.sex.length || Number(f.from) || Number(f.to) || f.place.trim());
  // Chi indica meno di 18 anni non si puo' cercare per genere, eta' o provenienza, e non ha i filtri.
  const barred = () => { const n = state.getActiveNetwork(); return !!n && BK.minors.stopped(n, n.nick) === 'io'; };
  const here = (u) => !f.place.trim() || (f.pick ? plain(place(u)) === plain(f.place) : plain(place(u)).includes(plain(f.place)));
  function fits(u) { // tutto tranne la provenienza
    if (minor(u) || (f.live && !live(u))) return false;
    const a = asl(u);
    const age = Number(a.a) || 0;
    if (f.sex.length && !f.sex.includes(a.s)) return false;
    if (Number(f.from) && !(age >= Number(f.from))) return false;
    if (Number(f.to) && !(age && age <= Number(f.to))) return false;
    return true;
  }
  const ok = (u) => !on() || barred() || (fits(u) && here(u));
  const clear = () => Object.assign(f, { sex: [], from: '', to: '', place: '', pick: false, live: false });
  BK.who = { ok, clear };

  Vue.component('bk-from', {
    props: ['user'],
    template: '<span v-if="place" class="bk-from" :title="place">{{ place }}</span>',
    computed: { place() { return place(this.user); } },
  });

  Vue.component('bk-lista', {
    props: ['nicklist'],
    template: `<div v-if="!barred" class="bk-lista" :class="{ 'bk-on': on }">
      <div class="bk-lista-top">
        <button type="button" class="bk-lista-go" :aria-expanded="String(open)" @click="open = !open"><i class="fa fa-filter" aria-hidden="true"></i> <span>{{ on ? said : 'Genere, età, provenienza' }}</span> <i class="fa" :class="open ? 'fa-angle-up' : 'fa-angle-down'" aria-hidden="true"></i></button>
        <button v-if="on" type="button" class="bk-lista-off" @click="clear">Togli</button></div>
      <div v-if="open" class="bk-lista-form">
        <button type="button" class="bk-lista-live" :aria-pressed="String(f.live)" title="Chi ha scritto, o sta scrivendo, negli ultimi 5 minuti" @click="f.live = !f.live">Attivi ora</button>
        <div class="bk-lista-sex" role="group" aria-label="Genere"><button v-for="s in SEX" :key="s[0]" type="button" :aria-pressed="String(f.sex.includes(s[0]))" @click="flip(s[0])">{{ s[1] }}</button></div>
        <div class="bk-lista-age"><label>Età da <input v-model="f.from" type="number" inputmode="numeric" min="18" max="99" placeholder="18"></label><label>a <input v-model="f.to" type="number" inputmode="numeric" min="18" max="99" placeholder="99"></label></div>
        <label class="bk-lista-place">Provenienza <input v-model="f.place" type="text" maxlength="40" autocomplete="off" placeholder="Scrivi o scegli" @input="f.pick = false"></label>
        <div v-if="places.length" class="bk-lista-places" role="group" aria-label="Provenienze presenti in canale"><button v-for="p in places" :key="p.key" type="button" :aria-pressed="String(chosen(p))" :title="p.name" @click="take(p)"><span>{{ p.name }}</span> <b>{{ p.n }}</b></button></div>
        <p v-else class="bk-lista-none">{{ f.place.trim() ? 'Nessuna provenienza corrisponde.' : 'Nessuna provenienza indicata.' }}</p></div>
      <p v-if="on" class="bk-lista-note" role="status">{{ count }}</p></div>`,
    data: () => ({ open: false, f, SEX }),
    computed: {
      barred,
      on,
      people() { return Object.values(this.nicklist.buffer.users); },
      // Le provenienze presenti, con quante persone: contano gli altri filtri; scrivendo l'elenco si accorcia.
      places() {
        if (!this.open) return [];
        const seen = new Map();
        for (const u of this.people) {
          const name = place(u);
          const key = plain(name);
          if (!key || !fits(u) || !(f.pick || here(u))) continue;
          const p = seen.get(key);
          if (!p) seen.set(key, { key, name, n: 1 });
          else { p.n += 1; if (p.name === p.name.toLowerCase()) p.name = name; } // meglio "Roma" di "roma"
        }
        return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
      },
      said() {
        const a = [Number(f.from) || 0, Number(f.to) || 0];
        const age = a[0] && a[1] ? `${a[0]}-${a[1]} anni` : a[0] ? `da ${a[0]} anni` : a[1] ? `fino a ${a[1]} anni` : '';
        return [SEX.filter((s) => f.sex.includes(s[0])).map((s) => s[1]).join(' o '), age, f.place.trim(), f.live && 'attivi ora'].filter(Boolean).join(', ');
      },
      count() {
        const all = this.people;
        const yes = all.filter(ok).length;
        const mute = all.filter((u) => (f.sex.length && !SEX.some((s) => s[0] === asl(u).s)) || ((Number(f.from) || Number(f.to)) && !Number(asl(u).a)) || (f.place.trim() && !place(u))).length;
        return `${yes || 'Nessuna'} ${yes > 1 ? 'persone' : 'persona'} su ${all.length}.` + (mute ? ` ${mute} non ${mute > 1 ? 'hanno' : 'ha'} indicato questi dati.` : '');
      },
    },
    methods: {
      clear,
      chosen: (p) => f.pick && plain(f.place) === p.key,
      take(p) { const off = this.chosen(p); Object.assign(f, { place: off ? '' : p.name, pick: !off }); },
      flip(s) { f.sex = f.sex.includes(s) ? f.sex.filter((x) => x !== s) : f.sex.concat(s); },
    },
  });
});
