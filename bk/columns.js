// Better Kiwi web - larghezza delle colonne al computer: si trascina il bordo, doppio clic per tornare
// alla misura di partenza. Le misure restano in questo browser.
/* global kiwi, BK */
kiwi.plugin('better-columns', (kiwi) => {
  'use strict';
  const KEY = 'larghezze_v1';
  const root = document.documentElement;
  // lato = bordo su cui sta la maniglia
  const COLS = {
    pannello: { side: 'right', min: 300, max: 640, label: 'Larghezza del pannello' },
    chat: { side: 'right', min: 170, max: 460, label: 'Larghezza della lista delle chat' },
    nomi: { side: 'left', min: 150, max: 460, label: 'Larghezza della lista dei nomi' },
    scheda: { side: 'left', min: 260, max: 720, label: 'Larghezza della scheda' },
  };
  const saved = Object.assign({}, BK.read(KEY));
  // ogni colonna lascia sempre spazio ai messaggi
  const fit = (name, w) => Math.round(Math.max(COLS[name].min, Math.min(COLS[name].max, window.innerWidth * 0.45, w)));
  function apply(name) {
    const w = Number(saved[name]);
    root.classList.toggle('bk-w-' + name, !!w);
    if (w) root.style.setProperty('--bk-' + name, fit(name, w) + 'px');
    else root.style.removeProperty('--bk-' + name);
  }
  // la misura, per chi usa un lettore di schermo
  const tell = (h, box, name) => Object.entries({ min: COLS[name].min, max: COLS[name].max, now: box.offsetWidth }).forEach(([k, v]) => h.setAttribute('aria-value' + k, v));
  const applyAll = () => Object.keys(COLS).forEach(apply);
  // Kiwi misura lo spazio solo quando cambia la finestra
  const done = () => { BK.write(KEY, saved); window.dispatchEvent(new Event('resize')); };

  function handle(box, nameOf, side) {
    if (!box || box.querySelector(':scope > .bk-drag')) return;
    const h = document.createElement('div');
    h.className = 'bk-drag ' + side;
    h.tabIndex = 0;
    h.title = 'Trascina per allargare o stringere. Doppio clic: misura di partenza';
    h.setAttribute('role', 'separator');
    h.setAttribute('aria-orientation', 'vertical');
    h.setAttribute('aria-label', COLS[nameOf()].label);
    const grow = side === 'right' ? 1 : -1;
    let from = null;
    h.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      from = { x: e.clientX, w: box.offsetWidth, name: nameOf(), moved: false };
      h.setPointerCapture(e.pointerId); // cosi' il pannello, che e' una cornice, non si prende il mouse
      h.classList.add('on');
      document.body.classList.add('bk-dragging');
    });
    h.addEventListener('pointermove', (e) => {
      if (!from || (!from.moved && Math.abs(e.clientX - from.x) < 3)) return;
      from.moved = true;
      saved[from.name] = fit(from.name, from.w + (e.clientX - from.x) * grow);
      apply(from.name);
    });
    const end = () => {
      if (!from) return;
      const { moved } = from;
      from = null;
      h.classList.remove('on');
      document.body.classList.remove('bk-dragging');
      if (moved) done();
    };
    h.addEventListener('pointerup', end);
    h.addEventListener('pointercancel', end);
    h.addEventListener('lostpointercapture', end);
    h.addEventListener('click', (e) => e.stopPropagation());
    h.addEventListener('dblclick', () => {
      delete saved[nameOf()];
      apply(nameOf());
      done();
    });
    h.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -20, ArrowRight: 20 }[e.key];
      if (!step) return;
      e.preventDefault();
      e.stopPropagation();
      saved[nameOf()] = fit(nameOf(), box.offsetWidth + step * grow);
      apply(nameOf());
      tell(h, box, nameOf());
      done();
    });
    h.addEventListener('focus', () => tell(h, box, nameOf()));
    tell(h, box, nameOf());
    box.appendChild(h);
  }

  function place() {
    if (window.innerWidth <= 769) return;
    handle(document.getElementById('bk-panel'), () => 'pannello', 'right');
    handle(document.querySelector('.kiwi-statebrowser'), () => 'chat', 'right');
    const side = document.querySelector('.kiwi-sidebar');
    if (side) {
      const name = () => (side.classList.contains('kiwi-sidebar-section-nicklist') ? 'nomi' : 'scheda');
      handle(side, name, 'left');
      const h = side.querySelector(':scope > .bk-drag');
      h.setAttribute('aria-label', COLS[name()].label);
    }
  }
  applyAll();
  window.addEventListener('resize', applyAll);
  setInterval(place, 700);
});
