// Better Kiwi web - salvataggio automatico delle foto ricevute in privato. Solo da computer e spento di partenza:
// si accende dal pannello (Impostazioni, "File ricevuti in privato"). Quali foto valgono lo decide media.js.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-salva', (kiwi) => {
  'use strict';
  const KEY = 'autosave_v1'; // { on }
  // un portatile con lo schermo a tocco e' comunque un computer: qui conta il tipo di dispositivo, non il dito
  const phone = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

  // La cartella scelta e' un oggetto del browser: si conserva solo in IndexedDB
  const db = new Promise((ok, no) => {
    const r = indexedDB.open('bk-files', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('dir');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const box = async (mode, run) => {
    const store = (await db).transaction('dir', mode).objectStore('dir');
    return new Promise((ok, no) => { const r = run(store); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  };
  let dir = null;
  const ready = phone ? Promise.resolve() : box('readonly', (s) => s.get('photos')).then((d) => { dir = d || null; auto.folder = dir ? dir.name : ''; }, () => {});

  const auto = kiwi.Vue.observable({ on: !phone && !!(BK.read(KEY) || {}).on, folder: '' });
  auto.able = !phone;
  auto.picks = typeof window.showDirectoryPicker === 'function';
  BK.auto = auto;
  auto.set = (on) => { auto.on = !!on; BK.write(KEY, { on: auto.on }); };
  auto.pick = async () => {
    let d;
    try { d = await window.showDirectoryPicker({ id: 'better-kiwiirc', mode: 'readwrite', startIn: 'pictures' }); } catch (e) {
      if (e.name !== 'AbortError') BK.toast('Questa cartella non si può usare: scegline un\'altra.');
      return;
    }
    dir = d;
    auto.folder = d.name;
    await box('readwrite', (s) => s.put(d, 'photos')).catch(() => BK.toast('La cartella vale solo fino alla chiusura della pagina.'));
  };
  auto.forget = async () => { dir = null; auto.folder = ''; await box('readwrite', (s) => s.delete('photos')).catch(() => {}); };

  // Dopo aver riaperto la pagina il browser vuole di nuovo il permesso, e lo chiede solo a seguito di un clic
  let asking = null;
  const click = () => new Promise((ok) => { document.addEventListener('click', ok, { once: true, capture: true }); });
  async function allowed() {
    const how = { mode: 'readwrite' };
    if (await dir.queryPermission(how) === 'granted') return true;
    if (!asking) {
      BK.toast(`Per salvare le foto nella cartella "${dir.name}" il browser chiederà il permesso al prossimo clic.`);
      asking = click().then(() => dir && dir.requestPermission(how)).then((r) => r === 'granted', () => false);
      asking.then(() => { asking = null; });
    }
    return asking;
  }
  async function freeName(name) {
    const [, base, ext] = /^(.*?)(\.\w+)?$/.exec(name);
    for (let i = 1; ; i++) {
      const n = i === 1 ? name : `${base} (${i})${ext || ''}`;
      try { await dir.getFileHandle(n); } catch (e) {
        if (e.name === 'NotFoundError') return n;
        throw e;
      }
    }
  }
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    BK.clickLink(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  // una alla volta: due foto con lo stesso nome non devono scriversi sopra
  let queue = ready;
  auto.save = (blob, name) => {
    const job = queue.then(async () => {
      if (!dir || !(await allowed())) { download(blob, name); return; }
      try {
        const w = await (await dir.getFileHandle(await freeName(name), { create: true })).createWritable();
        await w.write(blob);
        await w.close();
      } catch (e) {
        BK.toast(`La cartella "${auto.folder}" non si può usare: la foto va nei download.`);
        download(blob, name);
      }
    });
    queue = job.catch(() => {});
    return job;
  };
  // media.simosnap.com: la pagina non puo' leggerla, l'addon si'
  let told = false;
  auto.foreign = async (url, name) => {
    if (await BK.addonSave(url, name) || told) return;
    told = true;
    BK.toast('Questa foto non è stata salvata: quelle caricate su SimosNap si salvano solo a mano, dalla pagina della foto.');
  };
  auto.failed = (why) => BK.toast('Foto non salvata: ' + why + '.');
});
