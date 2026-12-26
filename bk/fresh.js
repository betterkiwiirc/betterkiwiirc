// Better Kiwi web - la chat resta aperta per giorni: se intanto esce una versione nuova lo dice in basso al centro e
// propone di ricaricare. Prima chi non ricaricava restava con i difetti gia' corretti senza saperlo.
/* global kiwi, BK */
kiwi.plugin('better-kiwi-novita', (kiwi) => {
  'use strict';
  const mine = (kiwi.state.settings.betterKiwi || {}).version;
  const EVERY = 10 * 60000;
  const LATER = 3 * 3600000; // dopo "×"
  let last = Date.now();
  let quiet = 0;
  let bar = null;
  function show() {
    if (bar) return;
    bar = document.createElement('div');
    bar.id = 'bk-new';
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>C\'è una versione nuova di Better Kiwi. Il rientro è automatico.</span><button type="button" class="go">Ricarica</button><button type="button" class="no" title="Più tardi" aria-label="Più tardi">×</button>';
    bar.querySelector('.go').onclick = () => location.reload();
    bar.querySelector('.no').onclick = () => { bar.remove(); bar = null; quiet = Date.now() + LATER; };
    document.body.appendChild(bar);
  }
  async function look() {
    if (!mine || bar || Date.now() < quiet) return;
    last = Date.now();
    try {
      const r = await fetch('static/config.json?t=' + Date.now(), { cache: 'no-store', credentials: 'omit' });
      const now = r.ok && ((await r.json()).betterKiwi || {}).version;
      if (now && now !== mine) show();
    } catch (e) { /* senza rete si riprova dopo */ }
  }
  BK.lookVersion = look;
  const due = () => { if (!document.hidden && Date.now() - last > EVERY) look(); };
  setInterval(due, 60000);
  document.addEventListener('visibilitychange', due);
});
