(function (browser) {
// Better Kiwi (SimosNap) - pannello laterale.
(() => {
  'use strict';
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const C = globalThis.KBLC;
  const K = C.KEYS;
  const H = C.H;
  const KIWI_URL = 'https://kiwiirc.simosnap.com/*';

  let state = C.sanitizeState(null);
  let settings = C.sanitizeSettings(null);
  let hasPassword = false;
  let hasImgbbKey = false;
  let status = null;
  let files = [];
  let uploads = [];
  let events = [];
  let kiwiOpen = false;
  let current = 'stato';
  let settingsDirty = false;
  let search = '';
  let fileFilter = 'tutti';

  // ------------------------------------------------------------ utilita'
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'checked' || k === 'value' || k === 'disabled' || k === 'selected') e[k] = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      e.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    }
    return e;
  }

  function fmtTime(t) {
    if (!t) return '?';
    const d = new Date(t);
    const p = (x) => String(x).padStart(2, '0');
    const today = new Date();
    const same = d.toDateString() === today.toDateString();
    return (same ? '' : `${p(d.getDate())}/${p(d.getMonth() + 1)} `) + `${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function left(e) {
    if (!e.expires) return 'per sempre';
    const ms = e.expires - Date.now();
    if (ms <= 0) return 'in scadenza';
    const hours = Math.floor(ms / H);
    if (hours >= 48) return `${Math.round(hours / 24)} giorni`;
    if (hours >= 1) return `${hours} ore`;
    return `${Math.max(1, Math.round(ms / 60000))} minuti`;
  }

  // Pagina per le donazioni: vuota = nessun link nel pannello.
  const DONATE_URL = '';
  let VERSION = '';
  try {
    VERSION = api.runtime.getManifest().version;
  } catch (e) {
    /* ignora */
  }

  let toastTimer = null;
  function toast(text, bad) {
    const t = document.getElementById('toast');
    t.textContent = text;
    t.className = bad ? 'bad' : '';
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 3000);
  }

  async function kiwiTabs() {
    try {
      return await api.tabs.query({ url: KIWI_URL });
    } catch (e) {
      return [];
    }
  }

  async function pageAction(action, args) {
    const tabs = await kiwiTabs();
    if (!tabs.length) {
      toast('Entra prima in chat.', true);
      return false;
    }
    let ok = false;
    for (const t of tabs) {
      try {
        await api.tabs.sendMessage(t.id, { type: 'page-action', action, args: args || {} });
        ok = true;
      } catch (e) {
        /* scheda senza estensione attiva */
      }
    }
    if (!ok) toast('Better Kiwi non risponde: ricarica la pagina.', true);
    return ok;
  }

  // Azione che aspetta una risposta dalla pagina di Kiwi (prima scheda che risponde).
  async function pageRequest(action, args) {
    const tabs = await kiwiTabs();
    if (!tabs.length) return { ok: false, error: 'Entra prima in chat.' };
    for (const t of tabs) {
      try {
        const r = await api.tabs.sendMessage(t.id, { type: 'page-action', action, args: args || {}, wantReply: true });
        if (r) return Object.assign({ tabId: t.id, windowId: t.windowId }, r);
      } catch (e) {
        /* scheda senza estensione attiva */
      }
    }
    return { ok: false, error: 'Better Kiwi non risponde: ricarica la pagina.' };
  }

  // Sezioni apribili e richiudibili; lo stato resta salvato nel pannello.
  const FOLD_KEY = 'kbl_panel_closed';
  let closedFolds;
  try {
    closedFolds = new Set(JSON.parse(localStorage.getItem(FOLD_KEY) || '[]'));
  } catch (e) {
    closedFolds = new Set();
  }
  function foldSection(key, title, ...content) {
    const body = h('div', { class: 'fold-body' }, ...content);
    const arrow = h('span', { class: 'fold-arrow' });
    const head = h('h2', { class: 'fold', role: 'button', tabindex: '0' }, arrow, h('span', { text: title }));
    const apply = () => {
      const closed = closedFolds.has(key);
      body.hidden = closed;
      arrow.textContent = closed ? '\u25b8 ' : '\u25be ';
      head.setAttribute('aria-expanded', closed ? 'false' : 'true');
    };
    const toggle = () => {
      if (closedFolds.has(key)) closedFolds.delete(key);
      else closedFolds.add(key);
      try {
        localStorage.setItem(FOLD_KEY, JSON.stringify([...closedFolds]));
      } catch (e) {
        /* ignora */
      }
      apply();
    };
    head.addEventListener('click', toggle);
    head.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        toggle();
      }
    });
    apply();
    return h('div', { class: 'fold-wrap' }, head, body);
  }

  // Amici: dove si trovano (WHOIS) e apertura della chat privata.
  const friendStatus = new Map(); // nick in minuscolo -> testo da mostrare
  async function friendClick(nick) {
    const key = nick.toLowerCase();
    friendStatus.set(key, { text: 'Cerco ' + nick + '...', cls: '' });
    if (current === 'amici') renderAmici();
    const r = await pageRequest('friend-info', { nick });
    let text;
    let cls = '';
    if (!r.ok) {
      text = r.error || 'Non riesco a saperlo adesso.';
      cls = 'bad';
    } else if (r.online === false) {
      text = 'Non in linea in questo momento.';
      cls = 'bad';
    } else if (r.online === null) {
      text = 'Il server non ha risposto: riprova tra poco.';
      cls = 'warn';
    } else {
      const common = new Set((r.common || []).map((c) => c.toLowerCase()));
      const chans = (r.channels || []).map((c) => (common.has(c.toLowerCase()) ? c + ' (anche tu)' : c));
      text = chans.length ? 'In linea, nei canali: ' + chans.join(', ') : 'In linea, ma in nessun canale visibile.';
      if (r.away) text += ' - Assente: ' + r.away;
      cls = 'ok';
      const q = await pageRequest('open-query', { nick });
      if (q.ok && q.tabId !== undefined) {
        try {
          await api.tabs.update(q.tabId, { active: true });
          if (api.windows && q.windowId !== undefined) await api.windows.update(q.windowId, { focused: true });
        } catch (e) {
          /* ignora */
        }
        text += '. Chat privata aperta in Kiwi.';
      }
    }
    friendStatus.set(key, { text, cls, at: Date.now() });
    if (current === 'amici') renderAmici();
  }

  // Pulsanti con i tipi di file suggeriti: un tocco aggiunge o toglie il tipo dal campo.
  function suggestExts(input, onChange) {
    const box = h('div', { class: 'chips' });
    const current = () => input.value.split(/[\s,;]+/).map((x) => x.replace(/^\./, '').toLowerCase()).filter(Boolean);
    const paint = () => {
      const cur = current();
      for (const b of box.children) b.classList.toggle('on', cur.includes(b.dataset.ext));
    };
    for (const ext of C.SUGGESTED_EXTS) {
      const b = h('button', { type: 'button', class: 'chip', text: ext, title: 'Aggiungi o togli .' + ext });
      b.dataset.ext = ext;
      b.addEventListener('click', () => {
        const cur = current();
        const next = cur.includes(ext) ? cur.filter((x) => x !== ext) : cur.concat(ext);
        input.value = next.join(', ');
        paint();
        onChange();
      });
      box.appendChild(b);
    }
    input.addEventListener('input', paint);
    paint();
    return box;
  }

  async function saveSecret(patch) {
    const r = await api.storage.local.get(K.SECRET);
    const cur = r[K.SECRET] && typeof r[K.SECRET] === 'object' ? r[K.SECRET] : {};
    const next = Object.assign({}, cur, patch);
    for (const k of Object.keys(next)) if (!next[k]) delete next[k];
    await api.storage.local.set({ [K.SECRET]: next });
    hasPassword = !!next.password;
    hasImgbbKey = !!next.imgbbKey;
  }

  async function saveState(mutator) {
    const r = await api.storage.local.get(K.STATE);
    const s = C.sanitizeState(r[K.STATE] || state);
    mutator(s);
    state = C.sanitizeState(s);
    await api.storage.local.set({ [K.STATE]: state });
  }

  function hoursOptions(selected) {
    const opts = [
      [48, '2 giorni'],
      [72, '3 giorni'],
      [168, '7 giorni'],
      [336, '14 giorni'],
      [720, '30 giorni'],
      [0, 'Per sempre'],
    ];
    if (!opts.some((o) => o[0] === selected)) opts.unshift([selected, `${selected} ore`]);
    return opts.map(([v, t]) => h('option', { value: String(v), selected: v === selected, text: t }));
  }

  // ------------------------------------------------------------ caricamento
  async function loadAll() {
    const r = await api.storage.local.get([K.STATE, K.STATE_V1, K.SETTINGS, K.SECRET, K.STATUS, K.FILES, K.EVENTS, K.UPLOADS]);
    uploads = Array.isArray(r[K.UPLOADS]) ? r[K.UPLOADS] : [];
    state = r[K.STATE] ? C.sanitizeState(r[K.STATE]) : C.migrateV1(r[K.STATE_V1]) || C.sanitizeState(null);
    settings = C.sanitizeSettings(r[K.SETTINGS]);
    hasPassword = !!(r[K.SECRET] && r[K.SECRET].password);
    hasImgbbKey = !!(r[K.SECRET] && r[K.SECRET].imgbbKey);
    status = r[K.STATUS] || null;
    files = Array.isArray(r[K.FILES]) ? r[K.FILES] : [];
    events = Array.isArray(r[K.EVENTS]) ? r[K.EVENTS] : [];
    kiwiOpen = (await kiwiTabs()).length > 0;
  }

  // ------------------------------------------------------------ scheda Stato
  function renderStato() {
    const root = document.getElementById('tab-stato');
    root.textContent = '';
    if (!state.myNick) {
      root.appendChild(
        h('div', { class: 'banner' }, 'Stai usando un nick non registrato: va bene così. Se ne hai uno registrato, ',
          h('a', { href: '#', onclick: (e) => { e.preventDefault(); show('impostazioni'); }, text: 'impostalo qui' }),
          ' per il recupero automatico dopo le disconnessioni.')
      );
    }
    const st = status || {};
    const connected = kiwiOpen && st.connected;
    const nickOk = st.nick && state.myNick && st.nick.toLowerCase() === state.myNick.toLowerCase();
    const onServer = Array.isArray(st.onServer) ? st.onServer.length : 0;

    root.appendChild(h('h2', { text: 'Connessione' }));
    root.appendChild(
      h('div', { class: 'card kv' },
        h('span', { class: 'k', text: 'Chat' }),
        h('span', {}, h('span', { class: 'badge ' + (connected ? 'ok' : kiwiOpen ? 'warn' : 'bad'), text: connected ? 'Connessione attiva' : kiwiOpen ? 'Senza connessione' : 'Kiwi non aperto' })),
        h('span', { class: 'k', text: 'Nick attuale' }),
        h('span', {}, st.nick || '-', ' ', state.myNick && st.nick ? h('span', { class: 'badge ' + (nickOk ? 'ok' : 'warn'), text: nickOk ? 'giusto' : 'sostitutivo' }) : null),
        h('span', { class: 'k', text: 'Nick registrato' }),
        h('span', { text: state.myNick || 'non impostato' }),
        h('span', { class: 'k', text: 'Password NickServ' }),
        h('span', {}, h('span', { class: 'badge ' + (hasPassword ? 'ok' : 'warn'), text: hasPassword ? 'salvata' : 'non salvata' })),
        h('span', { class: 'k', text: 'Blocchi sul server' }),
        h('span', { text: `${onServer} di ${st.limit || 32} (in lista ${state.entries.length})` }),
        st.recovering ? h('span', { class: 'k', text: 'In corso' }) : null,
        st.recovering ? h('span', { text: 'recupero del nick' + (st.heldJoins ? `, ${st.heldJoins} canali in attesa` : '') }) : null
      )
    );
    root.appendChild(
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', text: 'Recupera nick ora', disabled: !connected || !state.myNick, onclick: () => pageAction('recover').then((ok) => ok && toast('Recupero avviato: guarda la chat.')) }),
        h('button', { class: 'btn', text: 'Rimanda i blocchi al server', disabled: !connected, onclick: () => pageAction('resend-silence').then((ok) => ok && toast('Blocchi rimandati.')) })
      )
    );

    // registro delle cadute
    const now = Date.now();
    const day = events.filter((e) => e.kind === 'caduta' && now - e.time < 24 * H);
    const week = events.filter((e) => e.kind === 'caduta' && now - e.time < 7 * 24 * H);
    const downs = events.filter((e) => e.kind === 'connessione' && e.ms > 0).map((e) => e.ms);
    const avg = downs.length ? Math.round(downs.reduce((a, b) => a + b, 0) / downs.length / 1000) : 0;
    root.appendChild(h('h2', { text: 'Cadute di connessione' }));
    root.appendChild(
      h('div', { class: 'stats' },
        h('div', { class: 'stat' }, h('b', { text: String(day.length) }), h('span', { text: 'ultime 24 ore' })),
        h('div', { class: 'stat' }, h('b', { text: String(week.length) }), h('span', { text: 'ultimi 7 giorni' })),
        h('div', { class: 'stat' }, h('b', { text: avg ? avg + ' s' : '-' }), h('span', { text: 'durata media' }))
      )
    );
    root.appendChild(h('h2', { text: 'Ultimi eventi' }));
    const list = events.slice(-60).reverse();
    const box = h('div', { class: 'card' });
    if (!list.length) box.appendChild(h('div', { class: 'empty', text: 'Nessun evento registrato.' }));
    for (const e of list) box.appendChild(h('div', { class: 'ev' }, h('span', { class: 't', text: fmtTime(e.time) }), h('span', { text: e.text })));
    root.appendChild(box);
    root.appendChild(
      h('div', { class: 'row end' },
        h('button', { class: 'btn', text: 'Svuota il registro', onclick: async () => { await api.runtime.sendMessage({ type: 'clear-log', which: 'events' }); toast('Registro svuotato.'); } })
      )
    );
    root.appendChild(
      h('div', { class: 'footer' },
        h('img', { src: '../icons/icon-32.png', alt: '', width: '16', height: '16' }),
        h('span', { text: 'Better Kiwi ' + (VERSION ? 'v' + VERSION : '') }),
        DONATE_URL ? h('a', { href: DONATE_URL, target: '_blank', rel: 'noopener', text: 'Sostieni il progetto' }) : null)
    );
  }

  // ------------------------------------------------------------ scheda Bloccati
  function renderBloccati() {
    const root = document.getElementById('tab-bloccati');
    if (root.contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON') return; // non disturbare chi scrive
    root.textContent = '';

    // aggiunta
    const target = h('input', { type: 'text', 'aria-label': 'Chi bloccare', placeholder: 'nick oppure *!*@host' });
    const dur = h('select', { 'aria-label': 'Durata del blocco' }, hoursOptions(settings.hours.manuale));
    root.appendChild(h('h2', { text: 'Blocca qualcuno' }));
    root.appendChild(
      h('div', { class: 'card' },
        target,
        h('div', { class: 'row', style: 'margin-top:6px' },
          h('span', { class: 'grow' }, dur),
          h('button', {
            class: 'btn primary', text: 'Blocca',
            onclick: async () => {
              const v = target.value.trim();
              if (!v) return;
              const hours = Number(dur.value);
              if (/[!@]/.test(v)) {
                let mask = v.includes('!') ? v : v.startsWith('@') ? '*!*' + v : '*!' + v;
                await saveState((s) => {
                  if (s.entries.some((e) => e.mask.toLowerCase() === mask.toLowerCase())) return;
                  s.entries.push({ mask, nicks: [], added: Date.now(), expires: hours ? Date.now() + hours * H : 0, kind: 'manuale', reason: '', note: '', lastHit: Date.now() });
                });
                toast('Bloccato ' + mask);
              } else if (await pageAction('block', { nick: v, hours, kind: 'manuale' })) {
                toast('Blocco inviato a Kiwi per ' + v);
              }
              target.value = '';
            },
          })
        ),
        h('div', { class: 'hint', text: 'Per un nick serve una connessione attiva a Kiwi (per conoscere il suo host). Il blocco minimo è di 2 giorni.' })
      )
    );

    // lista
    const st = status || {};
    const onServer = new Set(Array.isArray(st.onServer) ? st.onServer : []);
    const searchBox = h('input', { type: 'search', placeholder: 'Cerca nick, host o nota', value: search, oninput: (e) => { search = e.target.value; renderList(); } });
    const listBox = h('div', { style: 'margin-top:6px' });
    root.appendChild(foldSection('bloccati', `Bloccati (${state.entries.length}, sul server ${onServer.size})`, searchBox, listBox));

    function renderList() {
      listBox.textContent = '';
      const ql = search.toLowerCase();
      const items = state.entries
        .filter((e) => !ql || e.mask.toLowerCase().includes(ql) || e.nicks.some((n) => n.toLowerCase().includes(ql)) || (e.note || '').toLowerCase().includes(ql))
        .sort((a, b) => (b.added || 0) - (a.added || 0));
      if (!items.length) listBox.appendChild(h('div', { class: 'empty', text: state.entries.length ? 'Nessun risultato.' : 'Nessun blocco.' }));
      for (const e of items) listBox.appendChild(blockItem(e, onServer.has(e.mask.toLowerCase())));
    }
    renderList();

    root.appendChild(whereKept());
  }

  function whereKept() {
    return h('div', { class: 'card' },
      h('b', { text: 'Dove resta questa lista' }),
      h('p', { class: 'hint', text: 'Solo in questo browser, su questo dispositivo. Non dipende dal nick: funziona anche se non è registrato, e registrarlo non la salva altrove.' }),
      h('p', { class: 'hint', text: 'In una finestra in incognito, o se cancelli i dati del browser, la lista sparisce. Per tenerla o portarla su un altro dispositivo salva un backup.' }),
      h('button', { class: 'btn', text: 'Vai al backup', onclick: () => show('backup') }));
  }

  // ------------------------------------------------------------ scheda Amici
  function renderAmici() {
    const root = document.getElementById('tab-amici');
    if (root.contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON') return; // non disturbare chi scrive
    root.textContent = '';
    const fnick = h('input', { type: 'text', placeholder: 'nick da aggiungere', 'aria-label': 'Nick da aggiungere agli amici' });
    const friendsAdd = (
      h('div', { class: 'row' },
        h('span', { class: 'grow' }, fnick),
        h('button', {
          class: 'btn', text: 'Aggiungi',
          onclick: async () => {
            const v = fnick.value.trim();
            if (!v) return;
            await saveState((s) => {
              if (!s.friends.some((f) => f.nick.toLowerCase() === v.toLowerCase())) s.friends.push({ nick: v, host: '', added: Date.now(), note: '' });
            });
            fnick.value = '';
            parent.BK.befriended(v);
            toast(v + ' aggiunto agli amici.');
          },
        })
      )
    );
    const fbox = h('div', { style: 'margin-top:6px' });
    if (!state.friends.length) fbox.appendChild(h('div', { class: 'empty', text: 'La lista è vuota.' }));
    const isOn = (f) => parent.BK.friends.online.has(f.nick.toLowerCase());
    for (const f of state.friends.slice().sort((a, b) => isOn(b) - isOn(a) || a.nick.localeCompare(b.nick))) {
      const fs = friendStatus.get(f.nick.toLowerCase());
      fbox.appendChild(
        h('div', { class: 'item' },
          h('div', { class: 'top' },
            h('button', { class: 'nick grow linkish', title: 'Dove si trova e chat privata', text: f.nick, onclick: () => friendClick(f.nick) }),
            parent.BK.friends.ready ? h('span', { class: 'badge ' + (isOn(f) ? 'ok' : ''), text: isOn(f) ? 'in linea' : 'non in linea' }) : null,
            h('button', { class: 'btn', text: 'Togli', onclick: () => saveState((s) => { s.friends = s.friends.filter((x) => x.nick.toLowerCase() !== f.nick.toLowerCase()); }) })),
          f.host ? h('div', { class: 'mask', text: f.host }) : null,
          fs ? h('div', { class: 'meta where ' + (fs.cls || ''), text: fs.text }) : null,
          h('div', { class: 'note' }, h('input', {
            type: 'text', placeholder: 'Nota', value: f.note,
            onchange: (ev) => saveState((s) => { const x = s.friends.find((y) => y.nick.toLowerCase() === f.nick.toLowerCase()); if (x) x.note = ev.target.value; }),
          }))
        )
      );
    }
    const live = parent.BK.friends;
    root.append(h('h2', { text: live.ready ? `Amici: ${live.online.size} in linea su ${state.friends.length}` : `Amici (${state.friends.length})` }),
      h('div', { class: 'hint', style: 'margin-bottom:6px', text: 'Gli amici non vengono mai bloccati in automatico (parole, gif, file). Tocca il nick per sapere in quali canali si trova e aprire la chat privata. Per aggiungere qualcuno usa anche il cuore in alto nella chat.' }),
      friendsAdd,
      fbox,
      whereKept());
  }

  function blockItem(e, server) {
    const ext = h('select', { 'aria-label': 'Cambia durata' },
      h('option', { value: '', text: 'Cambia durata…' }),
      h('option', { value: '48', text: '2 giorni da adesso' }),
      h('option', { value: '168', text: '7 giorni da adesso' }),
      h('option', { value: '720', text: '30 giorni da adesso' }),
      h('option', { value: '0', text: 'Per sempre' })
    );
    ext.addEventListener('change', () => {
      if (ext.value === '') return;
      const hours = Number(ext.value);
      saveState((s) => {
        const x = s.entries.find((y) => y.mask === e.mask);
        if (x) x.expires = hours ? Date.now() + hours * H : 0;
      }).then(() => toast('Durata aggiornata.'));
    });
    return h('div', { class: 'item' },
      h('div', { class: 'top' },
        h('span', { class: 'nick grow', text: e.nicks.join(', ') || '(solo mask)' }),
        h('span', { class: 'badge ' + (e.kind === 'molestia' ? 'bad' : e.kind === 'manuale' ? '' : 'accent'), text: C.KIND_LABEL[e.kind] })
      ),
      h('div', { class: 'mask', text: e.mask }),
      h('div', { class: 'meta' },
        `dal ${fmtTime(e.added)} · resta ${left(e)} · `,
        h('span', { class: 'badge ' + (server ? 'ok' : ''), text: server ? 'sul server' : 'nel browser' }),
        e.reason ? ` · ${e.reason}` : '',
        e.transcript ? ` · chat salvata: ${e.transcript}` : ''
      ),
      h('div', { class: 'note' }, h('input', {
        type: 'text', placeholder: 'Nota personale', value: e.note,
        onchange: (ev) => saveState((s) => { const x = s.entries.find((y) => y.mask === e.mask); if (x) x.note = ev.target.value; }),
      })),
      h('div', { class: 'row acts' },
        h('span', { class: 'grow' }, ext),
        h('button', { class: 'btn danger', text: 'Sblocca', onclick: () => saveState((s) => { s.entries = s.entries.filter((y) => y.mask !== e.mask); }).then(() => toast('Sbloccato.')) })
      )
    );
  }

  // ------------------------------------------------------------ scheda File
  const STATUS_BADGE = {
    salvato: 'ok', ricevuto: 'ok', vista: 'ok', 'in attesa': 'warn', scartato: '', bloccato: 'bad', sospetto: 'bad',
    'non scaricato': '', errore: 'bad', saltato: '',
  };

  function renderFile() {
    const root = document.getElementById('tab-file');
    root.textContent = '';
    // foto caricate da me su ImgBB e ancora online
    const live = uploads.filter((u) => u && u.code && (!u.expires || u.expires > Date.now())).slice().reverse();
    if (live.length) {
      root.appendChild(h('h2', { text: `Foto che hai caricato (${live.length} ancora online)` }));
      const box = h('div', { class: 'card' });
      for (const u of live.slice(0, 20)) {
        const left = u.expires ? u.expires - Date.now() : 0;
        box.appendChild(h('div', { class: 'row', style: 'margin:3px 0' },
          h('img', { src: u.url, alt: '', width: '40', height: '40', style: 'object-fit:cover;border-radius:4px' }),
          h('span', { class: 'grow' }, h('code', { text: u.code }), h('div', { class: 'hint', text: u.expires ? 'online ancora ' + (left < 90 * 60000 ? Math.max(1, Math.round(left / 60000)) + ' minuti' : C.fmtDuration(left)) : 'senza scadenza' })),
          h('button', { class: 'btn', text: 'Copia', onclick: async () => {
            try {
              await navigator.clipboard.writeText(`Foto su ibb, codice: ${u.code} - per vederla scrivi nel browser ibb.co/ seguito dal codice`);
              toast('Messaggio copiato: incollalo in chat.');
            } catch (e) {
              toast('Copia non riuscita.', true);
            }
          } })));
      }
      root.appendChild(box);
      root.appendChild(h('h2', { text: 'File ricevuti' }));
    }
    const sel = h('select', { 'aria-label': 'Quali file mostrare', onchange: (e) => { fileFilter = e.target.value; renderFile(); } },
      ['tutti', 'in attesa', 'vista', 'ricevuto', 'scartato', 'bloccato', 'non scaricato', 'sospetto'].map((v) =>
        h('option', { value: v, selected: v === fileFilter, text: v === 'tutti' ? 'Tutti i file' : v.charAt(0).toUpperCase() + v.slice(1) })));
    root.appendChild(
      h('div', { class: 'row' },
        h('span', { class: 'grow' }, sel),
        h('button', { class: 'btn', text: 'Svuota', onclick: async () => { await api.runtime.sendMessage({ type: 'clear-log', which: 'files' }); toast('Registro svuotato.'); } })
      )
    );
    root.appendChild(h('div', { class: 'hint', text: 'Solo file ricevuti in privato. Le immagini non tenute vengono scartate dopo ' + settings.previewMinutes + ' minuti, ma puoi salvarle da qui.' }));
    const list = files.filter((f) => fileFilter === 'tutti' || f.status === fileFilter).slice().reverse();
    const box = h('div', { style: 'margin-top:8px' });
    if (!list.length) box.appendChild(h('div', { class: 'empty', text: 'Nessun file.' }));
    for (const f of list.slice(0, 200)) {
      const cat = C.categoryOf(f.ext);
      const canSave = f.url && f.status !== 'salvato' && f.status !== 'bloccato' && f.status !== 'sospetto' &&
        cat !== 'altro' && !settings.blockExts.includes(f.ext);
      box.appendChild(
        h('div', { class: 'item' },
          h('div', { class: 'top' },
            cat === 'immagine' && f.url && !settings.blockExts.includes(f.ext) && f.status !== 'bloccato'
              ? h('img', { class: 'thumb', src: f.url, alt: '', loading: 'lazy' }) : null,
            h('div', { class: 'grow' },
              h('div', { class: 'nick', text: f.name || '(senza nome)' }),
              h('div', { class: 'meta' }, `${fmtTime(f.time)} · da ${f.nick || '?'} · `,
                h('span', { class: 'badge ' + (STATUS_BADGE[f.status] || ''), text: f.status }),
                f.detail ? ` · ${f.detail}` : '')
            )
          ),
          canSave
            ? h('div', { class: 'row end acts' }, h('button', {
                class: 'btn primary', text: 'Salva ora',
                onclick: async () => {
                  const r = await api.runtime.sendMessage({ type: 'download', url: f.url, force: true });
                  if (r && r.ok) {
                    toast('Salvato: ' + r.name);
                    await api.runtime.sendMessage({ type: 'log-file', entry: Object.assign({}, f, { status: 'salvato', detail: 'dal pannello' }) });
                  } else toast('Non salvato: ' + ((r && r.error) || 'errore'), true);
                },
              }))
            : null
        )
      );
    }
    root.appendChild(box);
  }

  // ------------------------------------------------------------ scheda Impostazioni
  function renderImpostazioni(force) {
    const root = document.getElementById('tab-impostazioni');
    if (settingsDirty && !force) return;
    root.textContent = '';
    const s = settings;
    const f = {};
    const chk = (key, text, hint) => {
      f[key] = h('input', { type: 'checkbox', checked: !!s[key], onchange: dirty });
      return h('label', { class: 'chk' }, f[key], h('span', {}, text, hint ? h('div', { class: 'hint', text: hint }) : null));
    };
    const field = (label, input, hint) => (input.setAttribute('aria-label', label), 0) || h('div', { class: 'field' }, h('span', { class: 'lbl', text: label }), input, hint ? h('div', { class: 'hint', text: hint }) : null);
    function dirty() { settingsDirty = true; saveBtn.disabled = false; }

    f.myNick = h('input', { type: 'text', value: state.myNick, placeholder: 'il tuo nick registrato', oninput: dirty });
    f.password = h('input', { type: 'password', placeholder: hasPassword ? '(salvata: lascia vuoto per non cambiarla)' : 'password di NickServ', oninput: dirty, autocomplete: 'off' });
    const showPwd = h('input', { type: 'checkbox', onchange: () => { f.password.type = showPwd.checked ? 'text' : 'password'; } });
    f.blockExts = h('input', { type: 'text', value: s.blockExts.join(', '), oninput: dirty });
    f.scope = h('select', { onchange: dirty },
      h('option', { value: 'private', selected: s.autoBlockScope === 'private', text: 'Solo nelle chat private' }),
      h('option', { value: 'all', selected: s.autoBlockScope === 'all', text: 'Anche nei canali' }));
    f.words = h('textarea', { placeholder: 'una parola o frase per riga', oninput: dirty });
    f.words.value = s.words.join('\n');
    f.previewMinutes = h('input', { type: 'number', min: '1', max: '30', value: String(s.previewMinutes), oninput: dirty, style: 'width:70px' });
    f.hours = {};
    for (const k of C.KINDS) f.hours[k] = h('select', { onchange: dirty }, hoursOptions(s.hours[k]));
    f.harassMessage = h('textarea', { 'aria-label': 'Messaggio di avviso per molestia', oninput: dirty });
    f.harassMessage.value = s.harassMessage;
    f.blockMessages = {};
    for (const k of ['manuale', 'file', 'parola']) {
      f.blockMessages[k] = h('textarea', { oninput: dirty });
      f.blockMessages[k].value = s.blockMessages[k];
    }
    f.imgbbKey = h('input', { type: 'password', placeholder: hasImgbbKey ? '(salvata: lascia vuoto per non cambiarla)' : 'chiave API gratuita di ImgBB (facoltativa)', oninput: dirty, autocomplete: 'off' });
    f.uploadStyle = h('select', { onchange: dirty },
      h('option', { value: 'codice', selected: s.uploadStyle === 'codice', text: 'Codice con spiegazione (consigliato)' }),
      h('option', { value: 'senza-https', selected: s.uploadStyle === 'senza-https', text: 'Link senza https://' }),
      h('option', { value: 'completo', selected: s.uploadStyle === 'completo', text: 'Link completo' }));
    f.uploadHours = h('select', { onchange: dirty },
      [[1, '1 ora'], [2, '2 ore (consigliato)'], [6, '6 ore'], [24, '1 giorno'], [168, '7 giorni'], [0, 'Mai']].map(([v, t]) =>
        h('option', { value: String(v), selected: s.uploadHours === v, text: t })));
    f.sendGapMs = h('input', { type: 'number', min: '500', max: '5000', step: '100', value: String(s.sendGapMs), oninput: dirty, style: 'width:90px' });

    const saveBtn = h('button', { class: 'btn primary', text: 'Salva le impostazioni', disabled: true, onclick: save });

    async function save() {
      const next = C.sanitizeSettings({
        autoRecover: f.autoRecover.checked,
        holdJoins: f.holdJoins.checked,
        blockExts: f.blockExts.value.split(/[\s,;]+/),
        autoBlockScope: f.scope.value,
        realTypeCheck: f.realTypeCheck.checked,
        netBlock: f.netBlock.checked,
        dlVideo: f.dlVideo.checked,
        dlAudio: f.dlAudio.checked,
        imgPreview: f.imgPreview.checked,
        previewMinutes: f.previewMinutes.value,
        words: f.words.value.split('\n'),
        harassMessage: f.harassMessage.value,
        blockWarn: f.blockWarn.checked,
        blockMessages: { manuale: f.blockMessages.manuale.value, file: f.blockMessages.file.value, parola: f.blockMessages.parola.value },
        hours: Object.fromEntries(C.KINDS.map((k) => [k, Number(f.hours[k].value)])),
        chatNotices: f.chatNotices.checked,
        sendGapMs: f.sendGapMs.value,
        uploadStyle: f.uploadStyle.value,
        uploadHours: Number(f.uploadHours.value),
        setupDone: settings.setupDone,
      });
      await api.storage.local.set({ [K.SETTINGS]: next });
      const sec = {};
      if (f.password.value) sec.password = f.password.value;
      if (f.imgbbKey.value.trim()) sec.imgbbKey = f.imgbbKey.value.trim();
      if (Object.keys(sec).length) await saveSecret(sec);
      const nick = f.myNick.value.trim().split(/\s+/)[0] || '';
      if (nick !== state.myNick) await saveState((st) => { st.myNick = nick; });
      settings = next;
      if (f.password.value) hasPassword = true;
      settingsDirty = false;
      toast('Impostazioni salvate.');
      renderImpostazioni(true);
      renderStato();
    }

    const bk = parent.BK;
    const live = (on, set, text, hint) => {
      const box = h('input', { type: 'checkbox', checked: on, onchange: () => { set(box.checked); if (!settingsDirty) renderImpostazioni(true); } });
      return h('label', { class: 'chk' }, box, h('span', {}, text, h('div', { class: 'hint', text: hint })));
    };
    // solo al computer: sul telefono BK.keys non c'e'
    if (bk.keys) {
      root.appendChild(h('details', { class: 'keys', open: keysOpen, ontoggle: (e) => { keysOpen = e.target.open; } }, h('summary', { text: 'Scorciatoie da tastiera' }),
        h('dl', { class: 'card' }, ...bk.keys.flatMap(([keys, what]) => [h('dt', {}, ...keys.split(' + ').flatMap((k, i) => [i ? ' + ' : null, h('kbd', { text: k })])), h('dd', { text: what })]))));
    }
    root.appendChild(h('h2', { text: 'Chat private' }));
    root.appendChild(h('div', { class: 'card', id: 'bk-private' },
      live(bk.gate.on, bk.setGate, 'Ricevi messaggi privati solo da chi approvi', 'Chi non è in elenco manda una richiesta: accetti, rifiuti o blocchi. Passano sempre gli amici, le chat già aperte e le persone a cui scrivi tu. Vale su ogni server.'),
      bk.gate.on ? h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'Persone approvate: ' + (bk.gate.ok.length || 'nessuna') }),
        ...bk.gate.ok.map((nick) => h('div', { class: 'row' }, h('span', { text: nick }), h('button', { class: 'btn', text: 'Togli', onclick: () => { bk.disapprove(nick); if (!settingsDirty) renderImpostazioni(true); } })))) : null,
      bk.regOnly.box.able ? live(bk.regOnly.box.on, bk.regOnly.set, 'Ricevi messaggi privati solo da nick registrati', 'Lo controlla SimosNap: chi non ha registrato il nick non può scriverti e lo viene a sapere.') : null,
      live(bk.typing.on, bk.setTyping, 'Mostra "sta scrivendo…"', 'Come su WhatsApp: se lo spegni non lo mandi e non lo vedi.'),
      live(bk.befriend.box.on, bk.befriend.set, 'Avvisa chi aggiungi agli amici', 'Chi usa Better Kiwi può ricambiare con un tocco, agli altri arriva un messaggio che lo spiega. Se lo spegni non mandi questi avvisi e non li ricevi.'),
      live(bk.brand.box.on, bk.brand.set, 'Fai conoscere Better Kiwi a chi non lo usa', 'Foto, audio, video, file, videochiamate, avvisi di blocco e di amicizia portano anche l\'invito a cercare Better Kiwi Chat su Google; gli avvisi per molestia solo il nome. Al massimo ogni 4 giorni per persona, solo in privato, mai a chi lo usa già.'),
      live(bk.receipts.box.on, bk.receipts.set, 'Mostra quando apri o scarti foto, audio e file', 'Chi te li manda sa se li hai visti o scartati, e tu lo sai dei tuoi. Se lo spegni non lo mandi e non lo vedi. Una segnalazione non si dice mai. Le foto a una visualizzazione spariscono dal sito quando le apri: chi le ha mandate può capirlo anche se è spento.')));
    root.appendChild(h('h2', { text: 'Nick e password' }));
    root.appendChild(h('div', { class: 'card' },
      field('Nick registrato', f.myNick, 'Quello da recuperare dopo ogni disconnessione. In chat si vede con le maiuscole che scrivi qui.'),
      field('Password di NickServ', f.password),
      guide(),
      h('label', { class: 'chk' }, showPwd, h('span', { text: 'Mostra la password' })),
      hasPassword ? h('div', { class: 'row' }, h('button', { class: 'btn', text: 'Cancella la password salvata', onclick: async () => { await saveSecret({ password: '' }); hasPassword = false; toast('Password cancellata.'); renderImpostazioni(true); } })) : null,
      h('div', { class: 'hint', text: 'La password viene mandata solo a NickServ. Resta su questo dispositivo solo se all\'ingresso hai scelto "Ricordami", e non è cifrata: chi usa questo dispositivo potrebbe leggerla.' }),
      chk('autoRecover', 'Recupera il nick in automatico dopo ogni riconnessione'),
      chk('holdJoins', 'Rientra nei canali solo dopo aver recuperato il nick', 'Evita che i bot dei canali ti vedano cambiare nick e ti bannino.')
    ));

    root.appendChild(h('h2', { text: 'Blocco automatico' }));
    root.appendChild(h('div', { class: 'card' },
      field('Tipi di file che fanno scattare il blocco', f.blockExts, 'Estensioni separate da virgole. Vale anche per i link ad altri siti (per le gif anche le pagine /gif/ e siti come giphy, tenor, redgifs). Nessuno è attivo di base.'),
      suggestExts(f.blockExts, dirty),
      field('Dove vale', f.scope),
      chk('realTypeCheck', 'Controlla il tipo reale del file', 'Riconosce anche una gif rinominata in .png e le gif in formato webp. Se blocchi le gif, le foto caricate su SimosNap passano da cors.dev per il controllo.'),
      (chk('netBlock', ''), null),
      field('Parole vietate (blocco automatico nei privati)', f.words, 'Una per riga. Maiuscole e accenti non contano. Gli amici sono esclusi.')
    ));

    root.appendChild(h('h2', { text: 'File ricevuti in privato' }));
    root.appendChild(h('div', { class: 'card' },
      chk('imgPreview', 'Foto: anteprima in un angolo', 'Solo al computer: la vedi quando stai guardando un\'altra chat. Con la foto a una visualizzazione non compare.'),
      field('Minuti prima che l\'anteprima si chiuda', f.previewMinutes),
      (chk('dlVideo', ''), chk('dlAudio', ''), null)
    ));
    if (parent.BK.auto.able) root.appendChild(h('div', { class: 'card', id: 'bk-auto' },
      live(parent.BK.auto.on, (on) => parent.BK.auto.set(on), 'Salva da sole le foto ricevute in privato', 'Non vale per le foto a una visualizzazione, né per i canali.'),
      parent.BK.auto.on ? h('div', { class: 'field' },
        h('span', { class: 'lbl', text: 'Cartella: ' + (parent.BK.auto.folder || 'quella dei download del browser') }),
        parent.BK.auto.picks
          ? h('div', { class: 'row' },
            h('button', { class: 'btn', text: parent.BK.auto.folder ? 'Cambia cartella' : 'Scegli la cartella', onclick: async () => { await parent.BK.auto.pick(); if (!settingsDirty) renderImpostazioni(true); } }),
            parent.BK.auto.folder ? h('button', { class: 'btn', text: 'Usa i download', onclick: async () => { await parent.BK.auto.forget(); if (!settingsDirty) renderImpostazioni(true); } }) : null)
          : h('div', { class: 'hint', text: 'Questo browser non lascia scegliere la cartella a un sito: si può fare con Chrome o Edge.' }),
        h('div', { class: 'hint', text: 'La copia di una foto caricata su SimosNap passa da cors.dev, perché SimosNap non la lascia leggere ad altri siti.' })) : null));


    root.appendChild(h('h2', { text: 'Caricare foto' }));
    root.appendChild(h('div', { class: 'card' },
      field('Chiave ImgBB', f.imgbbKey, 'Facoltativa: si usa solo se gli altri siti per le foto non rispondono. Come ottenerla: rifai la configurazione iniziale qui sotto.'),
      hasImgbbKey ? h('div', { class: 'row' }, h('button', { class: 'btn', text: 'Cancella la chiave salvata', onclick: async () => { await saveSecret({ imgbbKey: '' }); toast('Chiave cancellata.'); renderImpostazioni(true); } })) : null,

      field('Le foto mandate vengono cancellate dopo', f.uploadHours, 'La cancellazione la fa Better Kiwi: se a quell\'ora è chiuso, avviene alla prossima apertura.')
    ));

    root.appendChild(h('h2', { text: 'Durata dei blocchi' }));
    root.appendChild(h('div', { class: 'card' },
      field('Blocco a mano', f.hours.manuale),
      field('Tipo di file vietato', f.hours.file),
      field('Parola vietata', f.hours.parola),
      field('Molestia', f.hours.molestia),
      h('div', { class: 'hint', text: 'Minimo 2 giorni. Alla scadenza il blocco si toglie da solo.' })
    ));

    root.appendChild(h('h2', { text: 'Messaggio di avviso per molestia' }));
    root.appendChild(h('div', { class: 'card' },
      f.harassMessage,
      h('div', { class: 'hint' }, 'Segnaposto: ', h('code', { text: '{nick}' }), ' ', h('code', { text: '{ident}' }), ' ', h('code', { text: '{host}' }), ' ', h('code', { text: '{data}' }), '. Una sola riga, massimo 400 caratteri.'),
      h('div', { class: 'row', style: 'margin-top:6px' }, h('button', { class: 'btn', text: 'Ripristina il testo di base', onclick: () => { f.harassMessage.value = C.DEFAULT_SETTINGS.harassMessage; dirty(); } }))
    ));

    root.appendChild(h('h2', { text: 'Avviso a chi viene bloccato' }));
    root.appendChild(h('div', { class: 'card' },
      chk('blockWarn', 'Manda un messaggio privato a chi viene bloccato', 'Una sola volta ogni 10 minuti per nick. Le segnalazioni di molestia usano il loro messaggio.'),
      field('Blocco a mano (pulsante, /blocca, pannello)', f.blockMessages.manuale),
      field('Blocco automatico per un file o link vietato', f.blockMessages.file),
      field('Blocco automatico per una parola vietata', f.blockMessages.parola),
      h('div', { class: 'hint' }, 'Segnaposto: ', h('code', { text: '{nick}' }), ' ', h('code', { text: '{durata}' }), ' (es. "per 2 giorni"), ', h('code', { text: '{tipo}' }), ' (es. gif), ', h('code', { text: '{motivo}' }), '. Una sola riga, massimo 400 caratteri.'),
      h('div', { class: 'row', style: 'margin-top:6px' }, h('button', { class: 'btn', text: 'Ripristina i testi di base', onclick: () => { for (const k of ['manuale', 'file', 'parola']) f.blockMessages[k].value = C.DEFAULT_SETTINGS.blockMessages[k]; dirty(); } }))
    ));

    root.appendChild(h('h2', { text: 'Altro' }));
    root.appendChild(h('div', { class: 'card' },
      chk('chatNotices', 'Mostra in chat tutti gli avvisi di Better Kiwi', 'Se disattivato, solo quelli importanti.'),
      field('Pausa tra i comandi al server (millisecondi)', f.sendGapMs, 'Più alta = meno rischio di flood. Il recupero del nick usa comunque almeno 2 secondi.')
    ));

    root.appendChild(h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn', text: 'Rifai la configurazione iniziale', onclick: () => startSetup() })));
    root.appendChild(h('div', { class: 'row end', style: 'position:sticky;bottom:0;background:var(--bg);padding:8px 0' }, saveBtn));
  }

  // ------------------------------------------------------------ scheda Backup
  function renderBackup() {
    const root = document.getElementById('tab-backup');
    root.textContent = '';
    const withPwd = h('input', { type: 'checkbox' });
    const withKey = h('input', { type: 'checkbox', checked: hasImgbbKey });
    const fileIn = h('input', { type: 'file', 'aria-label': 'File di backup', accept: '.json,application/json' });
    root.appendChild(h('h2', { text: 'Esporta' }));
    root.appendChild(h('div', { class: 'card' },
      h('div', { text: `Blocchi: ${state.entries.length} · Amici: ${state.friends.length} · Parole vietate: ${settings.words.length}` }),
      h('label', { class: 'chk' }, withPwd, h('span', { text: 'Includi la password di NickServ (sconsigliato)' })),
      h('label', { class: 'chk' }, withKey, h('span', {}, 'Includi la chiave ImgBB', h('div', { class: 'hint', text: hasImgbbKey ? 'Comoda per non doverla ricopiare; chi ha il file può usarla per caricare foto a tuo nome.' : 'Nessuna chiave salvata.' }))),
      h('div', { class: 'row' }, h('button', {
        class: 'btn primary', text: 'Esporta in un file',
        onclick: async () => {
          const data = { app: 'better-kiwiirc', version: 3, exported: Date.now(), state, settings };
          if (withPwd.checked || withKey.checked) {
            const r = await api.storage.local.get(K.SECRET);
            const sec = r[K.SECRET] || {};
            if (withPwd.checked) data.password = sec.password || '';
            if (withKey.checked) data.imgbbKey = sec.imgbbKey || '';
          }
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const d = new Date();
          const p = (x) => String(x).padStart(2, '0');
          try {
            await api.downloads.download({ url, filename: `KiwiIRC/backup/better-kiwi-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`, conflictAction: 'uniquify', saveAs: false });
            toast('Backup pronto');
          } catch (e) {
            toast('Esportazione non riuscita: ' + e.message, true);
          } finally {
            setTimeout(() => URL.revokeObjectURL(url), 60000);
          }
        },
      })),
      h('div', { class: 'hint', text: 'Utile prima di cancellare i dati del browser, o per passare lista e amici a un altro dispositivo.' })
    ));

    async function doImport(replace) {
      const file = fileIn.files && fileIn.files[0];
      if (!file) return toast('Scegli prima un file di backup.', true);
      let data;
      try {
        data = JSON.parse(await file.text());
      } catch (e) {
        return toast('Il file non è un backup valido.', true);
      }
      if (!data || !['better-kiwiirc', 'kiwi-blocklist-simosnap'].includes(data.app) || !data.state) return toast('Il file non è un backup di Better Kiwi.', true);
      const inState = C.sanitizeState(data.state);
      const msg = replace
        ? `Sostituire tutto con il backup? (${inState.entries.length} blocchi, ${inState.friends.length} amici)`
        : `Aggiungere al contenuto attuale ${inState.entries.length} blocchi e ${inState.friends.length} amici dal backup?`;
      if (!window.confirm(msg)) return;
      await saveState((s) => {
        if (replace) {
          s.entries = inState.entries;
          s.friends = inState.friends;
          s.myNick = inState.myNick || s.myNick;
        } else {
          for (const e of inState.entries) if (!s.entries.some((x) => x.mask.toLowerCase() === e.mask.toLowerCase())) s.entries.push(e);
          for (const f of inState.friends) if (!s.friends.some((x) => x.nick.toLowerCase() === f.nick.toLowerCase())) s.friends.push(f);
          if (!s.myNick) s.myNick = inState.myNick;
        }
      });
      if (replace && data.settings) await api.storage.local.set({ [K.SETTINGS]: C.sanitizeSettings(data.settings) });
      if (typeof data.password === 'string' && data.password) await saveSecret({ password: data.password });
      if (typeof data.imgbbKey === 'string' && /^[A-Za-z0-9]{8,64}$/.test(data.imgbbKey.trim())) await saveSecret({ imgbbKey: data.imgbbKey.trim() });
      toast('Backup importato.');
    }

    root.appendChild(h('h2', { text: 'Importa' }));
    root.appendChild(h('div', { class: 'card' },
      fileIn,
      h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { class: 'btn primary', text: 'Aggiungi al contenuto attuale', onclick: () => doImport(false) }),
        h('button', { class: 'btn danger', text: 'Sostituisci tutto', onclick: () => doImport(true) })
      ),
      h('div', { class: 'hint', text: '"Aggiungi" non cancella nulla. "Sostituisci" rimpiazza blocchi, amici e impostazioni.' })
    ));
  }

  // ------------------------------------------------------------ configurazione iniziale
  let setupStep = 0;
  const setupData = {};

  function startSetup() {
    setupStep = 0;
    Object.assign(setupData, {
      myNick: state.myNick,
      password: '',
      imgbbKey: '',
      blockExts: settings.blockExts.join(', '),
      words: settings.words.join('\n'),
    });
    document.body.classList.add('setup');
    show('setup');
  }

  async function finishSetup() {
    const next = C.sanitizeSettings(Object.assign({}, settings, {
      blockExts: setupData.blockExts.split(/[\s,;]+/),
      words: setupData.words.split('\n'),
      setupDone: true,
    }));
    await api.storage.local.set({ [K.SETTINGS]: next });
    settings = next;
    const sec = {};
    if (setupData.password) sec.password = setupData.password;
    if (setupData.imgbbKey.trim()) sec.imgbbKey = setupData.imgbbKey.trim();
    if (Object.keys(sec).length) await saveSecret(sec);
    const nick = (setupData.myNick || '').trim().split(/\s+/)[0] || '';
    if (nick !== state.myNick) await saveState((st) => { st.myNick = nick; });
    document.body.classList.remove('setup');
    toast('Configurazione completata.');
    show('stato');
  }

  function renderSetup() {
    const root = document.getElementById('tab-setup');
    root.textContent = '';
    const steps = 5;
    const bind = (key, el) => {
      el.value = setupData[key] || '';
      el.addEventListener('input', () => { setupData[key] = el.value; });
      return el;
    };
    const link = (url, text) => h('a', { href: url, target: '_blank', rel: 'noopener', text });
    let body;
    if (setupStep === 0) {
      body = [
        h('h1', { text: 'Ti diamo il benvenuto in Better Kiwi' }),
        h('p', { text: 'Oltre alla chat, qui trovi:' }),
        h('ol', {},
          h('li', { text: 'una lista di blocchi che non si perde a ogni disconnessione;' }),
          h('li', { text: 'il recupero automatico del tuo nick dopo una caduta, senza ban nei canali;' }),
          h('li', { text: 'il blocco automatico di chi manda gif o parole che scegli tu;' }),
          h('li', { text: 'la segnalazione delle molestie, con la chat salvata come prova;' }),
          h('li', { text: 'l\'anteprima delle foto ricevute e un pulsante per mandarne.' })),
        h('p', { text: 'Ti servono due minuti per configurarla. Puoi cambiare tutto in seguito dalla scheda Impostazioni.' }),
      ];
    } else if (setupStep === 1) {
      const pwd = bind('password', h('input', { type: 'password', autocomplete: 'off', placeholder: 'password di NickServ (facoltativa)' }));
      body = [
        h('h1', { text: 'Il tuo nick' }),
        h('p', { text: 'Quando la connessione cade, SimosNap ti ridà un nick con dei numeri in fondo. Better Kiwi recupera da solo quello registrato.' }),
        h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'Nick registrato' }), bind('myNick', h('input', { type: 'text', placeholder: 'il tuo nick' }))),
        h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'Password di NickServ' }), pwd),
        guide(),
        h('p', { class: 'hint', text: 'La password serve quando la caduta dura a lungo: NickServ chiede di identificarti prima di restituirti il nick. Viene mandata solo a NickServ e resta su questo dispositivo solo se all\'ingresso hai scelto "Ricordami". Puoi lasciarla vuota.' }),
      ];
    } else if (setupStep === 2) {
      body = [
        h('h1', { text: 'Mandare foto' }),
        h('p', { text: 'Con il pulsante Foto accanto al campo di scrittura, o incollando un\'immagine, la foto parte subito nella chat privata. Non servono né registrazione né chiavi. La foto online viene cancellata dopo 2 ore; lo storico permette di rimandarla quando vuoi.' }),
        h('p', {}, h('b', { text: 'Chiave ImgBB: facoltativa, puoi saltarla. ' }),
          'È un codice personale che il sito ImgBB ti dà gratis quando ti registri. Permette a Better Kiwi di caricare le foto sul tuo spazio ImgBB. Non è la tua password e non dà accesso al tuo account: se la perdi o vuoi revocarla, ne crei un\'altra.'),
        h('p', { text: 'Come ottenerla:' }),
        h('ol', {},
          h('li', {}, 'apri ', link('https://api.imgbb.com/', 'api.imgbb.com')),
          h('li', { text: 'accedi o registrati (gratis, basta un\'email);' }),
          h('li', { text: 'premi "Get API key" e poi copia il codice che compare;' }),
          h('li', { text: 'incollalo qui sotto.' })),
        h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'Chiave ImgBB' }), bind('imgbbKey', h('input', { type: 'password', autocomplete: 'off', placeholder: hasImgbbKey ? '(già salvata)' : 'incollala qui (facoltativa)' }))),
        h('p', { class: 'hint', text: 'Le foto si mandano anche senza: la chiave si usa solo se gli altri siti non rispondono. Chiunque abbia il link di una foto può vederla.' }),
      ];
    } else if (setupStep === 3) {
      body = [
        h('h1', { text: 'Protezioni automatiche' }),
        h('p', { text: 'Se qualcuno ti manda in privato uno di questi tipi di file, o scrive una di queste parole, il blocco scatta da solo per 2 giorni. Gli amici (il cuore nella chat privata) sono sempre esclusi.' }),
        h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'Tipi di file vietati' }), (() => { const inp = bind('blockExts', h('input', { type: 'text', placeholder: 'nessuno' })); return [inp, suggestExts(inp, () => { setupData.blockExts = inp.value; })]; })(), h('div', { class: 'hint', text: 'Separati da virgole. Nessuno è attivo di base: tocca un suggerimento per aggiungerlo.' })),
        h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'Parole vietate' }), bind('words', h('textarea', { placeholder: 'una per riga (facoltativo)' }))),
      ];
    } else {
      body = [
        h('h1', { text: 'Tutto pronto' }),
        h('p', { text: 'In ogni chat privata trovi quattro pulsanti in alto: il cuore (amico), la freccia (esporta la chat), il triangolo (molestia: salva la chat, avvisa e blocca 7 giorni) e il divieto (blocca 2 giorni).' }),
        h('p', { text: 'Questo pannello si apre dal pulsante Better Kiwi sopra la lista dei canali, o con Alt+Maiusc+K dal computer.' }),
      ];
    }
    root.appendChild(h('div', { class: 'wiz' },
      h('div', { class: 'logo' }, h('img', { src: '../icons/icon-192.png', alt: '' }), h('img', { src: '../icons/nome.svg', alt: 'Better Kiwi' })),
      h('div', { class: 'step', text: `Configurazione iniziale - passo ${setupStep + 1} di ${steps}` }),
      h('div', { class: 'dots' }, Array.from({ length: steps }, (_, i) => h('span', { class: i <= setupStep ? 'on' : '' }))),
      body,
      h('div', { class: 'nav' },
        setupStep > 0 ? h('button', { class: 'btn', text: 'Indietro', onclick: () => { setupStep--; renderSetup(); } }) : h('button', { class: 'btn', text: 'Salta', onclick: () => { setupData.password = ''; setupData.imgbbKey = ''; finishSetup(); } }),
        setupStep < steps - 1
          ? h('button', { class: 'btn primary', text: 'Avanti', onclick: () => { setupStep++; renderSetup(); } })
          : h('button', { class: 'btn primary', text: 'Fine', onclick: () => finishSetup() })
      )
    ));
  }

  // ------------------------------------------------------------ navigazione e aggiornamenti
  const renderers = {
    stato: renderStato,
    amici: renderAmici,
    bloccati: renderBloccati,
    file: renderFile,
    impostazioni: () => renderImpostazioni(false),
    backup: renderBackup,
    setup: renderSetup,
  };

  function show(tab) {
    current = tab;
    for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.tab === tab);
    for (const s of document.querySelectorAll('.tab')) s.classList.toggle('on', s.id === 'tab-' + tab);
    renderers[tab]();
  }

  for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => show(b.dataset.tab));

  api.storage.onChanged.addListener(async (changes, area) => {
    if (area && area !== 'local') return;
    if (changes[K.STATE]) state = C.sanitizeState(changes[K.STATE].newValue);
    if (changes[K.SETTINGS]) settings = C.sanitizeSettings(changes[K.SETTINGS].newValue);
    if (changes[K.SECRET]) {
      hasPassword = !!(changes[K.SECRET].newValue && changes[K.SECRET].newValue.password);
      hasImgbbKey = !!(changes[K.SECRET].newValue && changes[K.SECRET].newValue.imgbbKey);
    }
    if (changes[K.STATUS]) status = changes[K.STATUS].newValue || null;
    if (changes[K.FILES]) files = changes[K.FILES].newValue || [];
    if (changes[K.UPLOADS]) uploads = changes[K.UPLOADS].newValue || [];
    if (changes[K.EVENTS]) events = changes[K.EVENTS].newValue || [];
    kiwiOpen = (await kiwiTabs()).length > 0;
    if (current !== 'setup') renderers[current]();
  });

  // il tempo rimasto dei blocchi e lo stato di Kiwi cambiano anche senza modifiche
  setInterval(async () => {
    kiwiOpen = (await kiwiTabs()).length > 0;
    if (['stato', 'amici', 'bloccati'].includes(current)) renderers[current]();
  }, 30000);

  const stale = () => {
    let now = '';
    try { now = parent.kiwi.state.settings.betterKiwi.version; } catch (e) { return false; }
    const mark = 'bk:pannello';
    try { if (sessionStorage.getItem(mark) === 'de5abe2d') return false; } catch (e) { return false; }
    if (now === 'de5abe2d') return false;
    document.getElementById('tabs').style.display = 'none';
    document.querySelector('main').replaceChildren(h('div', { class: 'card', id: 'bk-stale' },
      h('b', { text: 'C\'è una versione nuova' }),
      h('p', { text: 'Better Kiwi è stato aggiornato mentre la chat era aperta. Ricarica per usare il pannello: il rientro è automatico e ritrovi le tue chat.' }),
      h('button', { class: 'btn primary', text: 'Ricarica ora', onclick: () => { try { sessionStorage.setItem(mark, 'de5abe2d'); } catch (e) { /* niente memoria */ } parent.location.reload(); } })));
    return true;
  };
  if (stale()) return;
  let keysOpen = false;
  const motto = (bk) => (bk.openMotto ? [h('button', { class: 'btn', text: 'Scrivi o cambia il messaggio personale', onclick: () => bk.openMotto() }),
    h('div', { class: 'hint', text: 'Poche parole su di te: le legge chiunque apra la tua scheda, anche con altri client.' })] : []);
  const guide = () => {
    const bk = parent.BK;
    if (bk.isKnown()) return h('div', { class: 'field bk-guide' }, ...motto(bk),
      h('div', { class: 'hint', text: 'Il nick che stai usando è già registrato e riconosciuto.' }),
      bk.home ? h('button', { class: 'btn primary', text: 'Metti o cambia la foto profilo', onclick: () => bk.openAvatar() }) : null,
      bk.home ? h('div', { class: 'hint', text: 'Va su SimosNap ed è pubblica: la vede chiunque sia in chat. Serve un nick registrato da almeno 24 ore.' }) : null);
    return h('div', { class: 'field bk-guide' }, ...motto(bk),
      h('button', { class: 'btn primary', text: 'Registra il nick', onclick: () => bk.openAccount() }),
      h('div', { class: 'hint', text: 'Facoltativo e gratuito: bastano un\'email, una password e il codice che ricevi. Da qui puoi anche accedere, se il nick è già tuo.' + (bk.home ? ' Con il nick registrato, dopo 24 ore puoi mettere anche una foto profilo.' : '') }));
  };
  parent.BK.panelKnown = () => { if (current === 'impostazioni') renderImpostazioni(false); };
  // a registrazione finita nick e password compaiono qui, anche nella configurazione iniziale
  parent.BK.onAccount = (nick, password) => {
    if (setupData) { setupData.myNick = nick; setupData.password = password; }
    if (current === 'setup') renderSetup(); else if (current === 'impostazioni' && !settingsDirty) renderImpostazioni(true);
  };
  loadAll().then(() => {
    if (!settings.setupDone || /[?&]setup=1/.test(location.search)) startSetup();
    else show('stato');
    const want = parent.BK.panelTab; // aperto da Amici o Bloccati nella lista delle chat
    parent.BK.showTab = (tab) => { document.body.classList.remove('setup'); show(tab); };
    parent.BK.friends.changed = () => { if (current === 'amici') renderAmici(); };
    if (want) parent.BK.showTab(want);
  });
})();

})(parent.BK.panelApi());
