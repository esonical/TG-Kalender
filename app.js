/* TG-Kalender – Oberfläche */
(function () {
  'use strict';
  const T = window.TG, P = window.TGPDF;
  const VERSION = '1.0.0';
  const KEY = 'tg-kalender-daten', KEY_PREV = 'tg-kalender-daten-vortag', KEY_IMPORT = 'tg-kalender-vor-import';

  let state = T.defaultState();
  const ui = { tab: 'cal', month: T.monthKey(T.todayISO()), onlyReturns: false, moving: null, sheetFn: null, absDraft: null, persisted: null };
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => T.todayISO();
  const isStandalone = () => window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

  // ---------- Symbole ----------
  const ICONS = {
    arrive: '<rect x="3" y="7.5" width="18" height="12.5" rx="2.5"/><path d="M8.5 7.5V5.5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v2M3 13h18"/>',
    return: '<path d="M3.5 11.5 12 4l8.5 7.5"/><path d="M6 10v10h12V10"/><path d="M10 20v-5h4v5"/>',
    vacation: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
    other: '<path d="M7 12h10"/>',
    chevL: '<path d="M15 5l-7 7 7 7"/>', chevR: '<path d="M9 5l7 7-7 7"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    share: '<path d="M12 3v12M7.5 7.5 12 3l4.5 4.5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
    doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
    table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M10 4v16"/>',
    plan: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4M9 15.5l2 2 4-4"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    save: '<path d="M12 3v12M7.5 10.5 12 15l4.5-4.5"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/>',
  };
  const icon = (n) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[n] + '</svg>';
  const tripIco = (t, big) => '<span class="ico ' + t.type + (t.status === 'planned' ? ' planned' : '') + (big ? ' big' : '') + '">' + icon(t.type) + '</span>';
  const absCls = (kind) => kind === 'vacation' ? 'vacation' : 'other';
  const absIco = (kind, big) => '<span class="ico ' + absCls(kind) + (big ? ' big' : '') + '">' + icon(absCls(kind)) + '</span>';
  function isoWeek(d) {
    const ms = T.parse(d); const day = T.weekday(d);
    const thu = ms + (3 - day) * 864e5; const y = new Date(thu).getUTCFullYear();
    return 1 + Math.floor((thu - Date.UTC(y, 0, 1)) / (7 * 864e5));
  }

  // ---------- Speicherung (localStorage + IndexedDB als zweite Kopie) ----------
  function idb() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('no idb'));
      const r = indexedDB.open('tg-kalender', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function idbGet(k) { const db = await idb(); return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
  async function idbPut(k, v) { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }

  async function load() {
    let ls = null, db = null;
    try { ls = localStorage.getItem(KEY); } catch (e) { /* ignore */ }
    try { db = await idbGet(KEY); } catch (e) { /* ignore */ }
    const cands = [ls, db].filter(Boolean).map(r => { try { return JSON.parse(r); } catch (e) { return null; } })
      .filter(o => o && T.validate(o).ok)
      .sort((a, b) => ((b.meta && b.meta.updatedAt) || '') > ((a.meta && a.meta.updatedAt) || '') ? 1 : -1);
    state = cands.length ? T.normalize(cands[0]) : T.defaultState();
    if (cands.length && (!ls || !db)) save(); // fehlende Kopie wiederherstellen
  }
  function save() {
    const json = JSON.stringify(state);
    try {
      if (localStorage.getItem(KEY_PREV + '-datum') !== today()) {
        const cur = localStorage.getItem(KEY);
        if (cur) { localStorage.setItem(KEY_PREV, cur); localStorage.setItem(KEY_PREV + '-datum', today()); }
      }
      localStorage.setItem(KEY, json);
    } catch (e) {
      toast('Speichern fehlgeschlagen. Bitte sofort eine Sicherung erstellen.', { error: true });
    }
    idbPut(KEY, json).catch(() => {});
  }

  function mutate(fn, opts) {
    opts = opts || {};
    const before = JSON.stringify(state);
    const r = fn(state);
    if (r && r.ok === false) { if (!r.needsForce) toast(r.error, { error: true }); return r; }
    save(); render(); refreshSheet();
    if (opts.undo) toast(opts.undo, { action: 'Rückgängig', onAction() { state = T.normalize(JSON.parse(before)); save(); render(); refreshSheet(); } });
    else if (opts.msg) toast(typeof opts.msg === 'function' ? opts.msg(r) : opts.msg);
    return r;
  }

  // ---------- Toast ----------
  let toastTimer;
  function toast(text, o) {
    o = o || {};
    const el = $('#toast');
    el.className = (o.error ? 'error' : '') + ($('#sheet').hidden ? '' : ' top');
    el.innerHTML = '<span>' + esc(text) + '</span>' + (o.action ? '<button type="button">' + esc(o.action) + '</button>' : '');
    el.hidden = false;
    if (o.action) $('button', el).onclick = () => { el.hidden = true; o.onAction(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, o.action ? 6000 : o.error ? 5000 : 2600);
  }

  // ---------- Bottom Sheet ----------
  let sheetTimer;
  function openSheet(fn) {
    ui.sheetFn = fn;
    const sh = $('#sheet'), bd = $('#backdrop');
    sh.innerHTML = '<div class="grab"></div>' + fn();
    clearTimeout(sheetTimer);
    $('#toast').classList.add('top');
    if (sh.hidden || !sh.classList.contains('show')) {
      sh.hidden = false; bd.hidden = false; sh.scrollTop = 0;
      requestAnimationFrame(() => requestAnimationFrame(() => { sh.classList.add('show'); bd.classList.add('show'); }));
    }
  }
  function refreshSheet() { if (ui.sheetFn && !$('#sheet').hidden) { const st = $('#sheet').scrollTop; $('#sheet').innerHTML = '<div class="grab"></div>' + ui.sheetFn(); $('#sheet').scrollTop = st; } }
  function closeSheet() {
    const sh = $('#sheet'), bd = $('#backdrop');
    sh.classList.remove('show'); bd.classList.remove('show'); ui.sheetFn = null; ui.moving = null;
    clearTimeout(sheetTimer);
    sheetTimer = setTimeout(() => { if (!ui.sheetFn) { sh.hidden = true; bd.hidden = true; sh.innerHTML = ''; } }, 260);
  }
  const sheetHead = (title, sub) => '<div class="sheet-head"><div><h2>' + esc(title) + '</h2>' + (sub ? '<div class="muted small">' + sub + '</div>' : '') + '</div><button class="close" data-act="closeSheet" aria-label="Schließen">' + icon('close') + '</button></div>';

  // ---------- Darstellung ----------
  function applyTheme() {
    const t = state.settings.theme;
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  }
  function render() {
    applyTheme();
    $$('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === ui.tab));
    const v = $('#view');
    v.innerHTML = ui.tab === 'cal' ? calendarView() : ui.tab === 'month' ? monthView() : settingsView();
  }
  function monthHead(sub) {
    const [y, m] = ui.month.split('-').map(Number);
    const closed = state.closedMonths[ui.month];
    return '<div class="head"><button class="title-btn" data-act="thisMonth"><h1>' + T.MONTHS[m - 1] +
      '<small>' + y + (closed ? ' · abgerechnet' : '') + (sub ? ' · ' + sub : '') + '</small></h1></button>' +
      '<div class="nav"><button class="iconbtn" data-act="prevMonth" aria-label="Vormonat">' + icon('chevL') + '</button>' +
      '<button class="iconbtn" data-act="nextMonth" aria-label="Nächster Monat">' + icon('chevR') + '</button></div></div>';
  }

  // ---------- Kalender ----------
  function banners() {
    const out = [];
    const st = state.settings;
    if (!st.home && !st.work && !state.trips.length) {
      out.push('<div class="banner info"><div class="grow"><b>Willkommen!</b>Trage zuerst Heimatort, Dienstort, Entfernung und deine Standardwoche ein.</div><button class="btn small tinted" data-act="tab" data-tab="settings">Öffnen</button></div>');
      if (!isStandalone()) out.push('<div class="banner warn"><div class="grow"><b>Zum Home-Bildschirm hinzufügen</b>In Safari: Teilen-Symbol → „Zum Home-Bildschirm“. Erst dann ist die App offline nutzbar und die Daten sind dauerhaft gespeichert.</div></div>');
    }
    if (st.inAppReminders) {
      for (const r of T.reminders(state, today())) {
        if (r.kind === 'today') out.push('<div class="banner info">' + tripIco(r.trip, true) + '<div class="grow"><b>Heute: ' + T.TRIP[r.trip.type].short + '</b>geplant – durchgeführt?</div><button class="btn small green" data-act="confirm" data-id="' + r.trip.id + '">Bestätigen</button></div>');
        if (r.kind === 'pastOpen') out.push('<div class="banner warn"><div class="grow"><b>' + r.trips.length + (r.trips.length === 1 ? ' Fahrt' : ' Fahrten') + ' noch nicht bestätigt</b>' + esc(r.trips.slice(0, 3).map(t => T.deDateShort(t.date) + ' ' + T.TRIP[t.type].short).join(', ')) + (r.trips.length > 3 ? ' …' : '') + '</div><button class="btn small tinted" data-act="gotoMonth" data-month="' + T.monthKey(r.trips[0].date) + '">Prüfen</button></div>');
        if (r.kind === 'monthEnd') out.push('<div class="banner info"><div class="grow"><b>Monatsende</b>' + T.monthLabel(r.month) + ' prüfen und abrechnen.</div><button class="btn small tinted" data-act="gotoMonth" data-month="' + r.month + '">Übersicht</button></div>');
        if (r.kind === 'closePrev') out.push('<div class="banner info"><div class="grow"><b>' + T.monthLabel(r.month) + '</b>ist noch nicht als abgerechnet markiert.</div><button class="btn small tinted" data-act="gotoMonth" data-month="' + r.month + '">Öffnen</button></div>');
      }
    }
    if (T.backupDue(state)) {
      const last = state.meta.lastBackupAt ? 'Letzte Sicherung: ' + T.deDate(T.todayISO(new Date(state.meta.lastBackupAt))) : 'Noch keine Sicherungsdatei erstellt.';
      out.push('<div class="banner warn">' + '<span class="ico big other">' + icon('save') + '</span><div class="grow"><b>Datensicherung</b>' + last + '</div><button class="btn small tinted" data-act="backup">Sichern</button></div>');
    }
    return out.slice(0, 3).join('');
  }

  function calendarView() {
    const mk = ui.month, st = state.settings;
    const start = T.monthStart(mk), dim = T.daysInMonth(mk);
    const off = T.weekday(start);
    const gStart = T.addDays(start, -off);
    const cells = Math.ceil((off + dim) / 7) * 7;
    const gEnd = T.addDays(gStart, cells - 1);
    const locs = st.showStayDays ? T.locationMap(state, gStart, gEnd) : {};
    const byDate = {};
    state.trips.forEach(t => { if (t.date >= gStart && t.date <= gEnd) (byDate[t.date] = byDate[t.date] || []).push(t); });
    const td = today();
    let html = monthHead() + banners();
    html += '<div class="weekdays">' + T.WEEKDAYS_SHORT.map(w => '<div>' + w + '</div>').join('') + '</div><div class="grid" id="grid">';
    for (let i = 0; i < cells; i++) {
      const d = T.addDays(gStart, i);
      const trips = (byDate[d] || []).sort((a, b) => a.type === b.type ? 0 : a.type === 'return' ? -1 : 1);
      const abs = T.absenceOn(state, d);
      const cls = ['day'];
      if (T.monthKey(d) !== mk) cls.push('out');
      if (T.weekday(d) >= 5) cls.push('weekend');
      if (d === td) cls.push('today');
      if (abs) cls.push(abs.kind === 'vacation' ? 'abs-vacation' : 'abs-other');
      const label = T.longDate(d) + (abs ? ', ' + T.ABSENCE[abs.kind].label : '') + trips.map(t => ', ' + T.TRIP[t.type].short + (t.status === 'planned' ? ' geplant' : ' bestätigt')).join('');
      html += '<button class="' + cls.join(' ') + '" data-act="day" data-date="' + d + '" aria-label="' + esc(label) + '">' +
        '<span class="num">' + Number(d.slice(8)) + '</span><span class="marks">' +
        trips.map(t => tripIco(t)).join('') + (abs && !trips.length ? absIco(abs.kind) : '') + '</span>' +
        (!abs && !trips.length && (locs[d] === 'work' || locs[d] === 'home') ? '<span class="stay ' + locs[d] + '"></span>' : '') +
        '</button>';
    }
    html += '</div>';
    html += '<div class="legend">' +
      '<span><span class="ico arrive">' + icon('arrive') + '</span>Anreise</span>' +
      '<span><span class="ico return">' + icon('return') + '</span>Heimfahrt</span>' +
      '<span><span class="ico vacation">' + icon('vacation') + '</span>Urlaub</span>' +
      '<span><span class="ico other">' + icon('other') + '</span>Abwesenheit</span>' +
      '<span><span class="ico planned arrive">' + icon('arrive') + '</span>gestrichelt = geplant</span></div>';
    html += '<div class="btns"><button class="btn tinted" data-act="plan">' + icon('plan') + 'Standardwoche anwenden</button></div>';
    return html;
  }

  // ---------- Tag ----------
  function dayView(d) {
    const locked = T.isLocked(state, d);
    const abs = T.absenceOn(state, d);
    const trips = T.tripsOn(state, d);
    const loc = T.locationMap(state, d, d)[d];
    const where = abs ? T.ABSENCE[abs.kind].label : loc === 'work' ? 'Am Dienstort' : loc === 'home' ? 'Am Heimatort' : loc === 'travel' ? 'Reisetag' : '';
    let h = sheetHead(T.longDate(d), 'KW ' + isoWeek(d) + (where ? ' · ' + where : ''));
    if (locked) h += '<div class="banner info"><span class="ico big other">' + icon('lock') + '</span><div class="grow"><b>Monat abgerechnet</b>Änderungen erst nach dem Wiederöffnen möglich.</div><button class="btn small tinted" data-act="reopen" data-month="' + T.monthKey(d) + '">Öffnen</button></div>';
    if (abs) {
      const n = T.eachDay(abs.start, abs.end).length;
      h += '<div class="list"><div class="row">' + absIco(abs.kind, true) + '<div class="grow"><div>' + esc(T.ABSENCE[abs.kind].label) + '</div><div class="sub">' +
        (abs.start === abs.end ? T.deDate(abs.start) : T.deDate(abs.start) + ' – ' + T.deDate(abs.end)) + ' · ' + n + (n === 1 ? ' Tag' : ' Tage') + (abs.note ? ' · ' + esc(abs.note) : '') + '</div></div>' +
        (locked ? '' : '<button class="btn small tinted" data-act="absEdit" data-id="' + abs.id + '">Ändern</button>') + '</div></div>';
    }
    if (trips.length) {
      h += '<div class="list">';
      for (const t of trips) {
        const r = T.tripRoute(state, t);
        const sub = [(r.from || r.to) ? esc(r.from || '–') + ' → ' + esc(r.to || '–') : '', t.status === 'planned' && t.source === 'auto' ? 'aus Standardwoche' : '']
          .filter(Boolean).join(' · ') + (t.note ? '<br>' + esc(t.note) : '');
        h += '<div class="row">' + tripIco(t, true) + '<div class="grow"><div>' + T.TRIP[t.type].label + '</div><div class="sub">' + sub + '</div></div>';
        if (t.status === 'planned' && d <= today() && !locked) h += '<button class="btn small green" data-act="confirm" data-id="' + t.id + '">' + icon('check') + 'Bestätigen</button>';
        else h += '<span class="pill ' + (t.status === 'confirmed' ? 'ok' : 'planned') + '">' + (t.status === 'confirmed' ? 'Bestätigt' : 'Geplant') + '</span>';
        h += '</div>';
        if (!locked) {
          if (ui.moving === t.id) {
            h += '<div class="row"><label for="move-date">Verschieben auf</label><input type="date" id="move-date" value="' + t.date + '"></div>' +
              '<div class="trip-actions"><button class="btn small primary" data-act="moveDo" data-id="' + t.id + '">Verschieben</button><button class="btn small tinted" data-act="moveCancel">Abbrechen</button></div>';
          } else {
            h += '<div class="trip-actions"><button class="btn small tinted" data-act="moveStart" data-id="' + t.id + '">Verschieben</button>' +
              '<button class="btn small tinted" data-act="note" data-id="' + t.id + '">Notiz</button>' +
              (t.status === 'confirmed' ? '<button class="btn small tinted" data-act="unconfirm" data-id="' + t.id + '">Zurücknehmen</button>' : '') +
              '<button class="btn small tinted danger" data-act="deleteTrip" data-id="' + t.id + '">Löschen</button></div>';
          }
        }
      }
      h += '</div>';
    }
    if (!locked) {
      const missing = ['arrive', 'return'].filter(ty => !trips.some(t => t.type === ty));
      if (missing.length) {
        h += '<div class="btns' + (missing.length === 2 ? ' two' : '') + '">' + missing.map(ty =>
          '<button class="btn ' + (ty === 'arrive' ? 'primary' : 'green') + '" data-act="addTrip" data-type="' + ty + '" data-date="' + d + '">' + icon(ty) + T.TRIP[ty].short + '</button>').join('') + '</div>';
        h += '<p class="muted small" style="margin:-4px 4px 14px">' + (d <= today() ? 'Neue Fahrten an diesem Tag werden direkt als durchgeführt (bestätigt) gespeichert.' : 'Fahrten in der Zukunft werden als geplant gespeichert.') + '</p>';
      }
      if (!abs) h += '<div class="btns"><button class="btn" data-act="absNew" data-date="' + d + '">' + icon('vacation') + 'Urlaub / Abwesenheit eintragen</button></div>';
    }
    return h;
  }
  function openDay(d) { ui.moving = null; openSheet(() => dayView(d)); }

  // ---------- Abwesenheit ----------
  function absenceView() {
    const a = ui.absDraft;
    let h = sheetHead(a.id ? 'Abwesenheit ändern' : 'Urlaub / Abwesenheit');
    h += '<div class="seg">' + Object.keys(T.ABSENCE).map(k => '<button class="' + (a.kind === k ? 'on' : '') + '" data-act="absKind" data-kind="' + k + '">' + T.ABSENCE[k].short + '</button>').join('') + '</div>';
    h += '<div class="list"><div class="row"><label for="abs-start">Von</label><input type="date" id="abs-start" value="' + a.start + '"></div>' +
      '<div class="row"><label for="abs-end">Bis (einschließlich)</label><input type="date" id="abs-end" value="' + a.end + '"></div>' +
      '<div class="row"><label for="abs-note">Notiz</label><input type="text" id="abs-note" placeholder="optional" value="' + esc(a.note) + '"></div></div>';
    h += '<p class="muted small" style="margin:0 4px 14px">An diesen Tagen plant die Standardwoche keine Fahrten. Bestätigte Fahrten werden nie automatisch gelöscht.</p>';
    h += '<div class="btns"><button class="btn primary" data-act="absSave">Speichern</button>' + (a.id ? '<button class="btn danger" data-act="absDelete" data-id="' + a.id + '">Abwesenheit löschen</button>' : '') + '</div>';
    return h;
  }
  function readAbsDraft() {
    const s = $('#abs-start'), e = $('#abs-end'), n = $('#abs-note');
    if (s) ui.absDraft.start = s.value; if (e) ui.absDraft.end = e.value; if (n) ui.absDraft.note = n.value;
  }
  function impactView(imp) {
    let h = sheetHead('Fahrten anpassen?', 'Für ' + T.ABSENCE[imp.absence.kind].label + ' ' + T.deDate(imp.absence.start) + ' – ' + T.deDate(imp.absence.end));
    if (imp.planned.length) {
      h += '<div class="section-title">Geplante Fahrten im Zeitraum entfernen</div><div class="list">' + imp.planned.map(t =>
        '<label class="row"><input type="checkbox" class="check imp-rm" value="' + t.id + '" checked>' + tripIco(t) + '<span class="grow">' + T.deDate(t.date) + ' · ' + T.TRIP[t.type].short + '</span></label>').join('') + '</div>';
    }
    if (imp.suggestions.length) {
      h += '<div class="section-title">Vorschlag: zusätzliche Fahrten (als geplant)</div><div class="list">' + imp.suggestions.map(sg =>
        '<label class="row"><input type="checkbox" class="check imp-add" value="' + sg.date + '|' + sg.type + '" checked>' + tripIco({ type: sg.type, status: 'planned' }) +
        '<span class="grow">' + T.WEEKDAYS_SHORT[T.weekday(sg.date)] + ', ' + T.deDate(sg.date) + ' · ' + T.TRIP[sg.type].short + '</span></label>').join('') + '</div>';
    }
    if (imp.confirmed.length) h += '<p class="muted small" style="margin:0 4px 14px">Bestätigte Fahrten bleiben unverändert: ' + imp.confirmed.map(t => T.deDateShort(t.date) + ' ' + T.TRIP[t.type].short).join(', ') + '.</p>';
    h += '<div class="btns"><button class="btn primary" data-act="impactApply">Übernehmen</button><button class="btn" data-act="closeSheet">Nichts ändern</button></div>';
    return h;
  }

  // ---------- Planen ----------
  function planView() {
    const w = state.settings.standardWeek;
    const desc = w.map((v, i) => v === 'arrive' || v === 'return' ? T.WEEKDAYS_SHORT[i] + ' ' + T.WEEK_PLAN[v] : null).filter(Boolean).join(' · ');
    const p = ui.plan;
    let h = sheetHead('Standardwoche anwenden', esc(desc || 'Keine Fahrten in der Standardwoche'));
    h += '<div class="seg"><button data-act="planRange" data-r="month">Dieser Monat</button><button data-act="planRange" data-r="3">3 Monate</button><button data-act="planRange" data-r="year">Bis Jahresende</button></div>';
    h += '<div class="list"><div class="row"><label for="plan-start">Von</label><input type="date" id="plan-start" value="' + p.start + '"></div>' +
      '<div class="row"><label for="plan-end">Bis</label><input type="date" id="plan-end" value="' + p.end + '"></div></div>';
    h += '<p class="muted small" style="margin:0 4px 14px">Erzeugt geplante Fahrten. Bereits vorhandene, gelöschte oder verschobene Fahrten sowie Urlaub und Abwesenheiten werden berücksichtigt – es entstehen keine doppelten Einträge.</p>';
    h += '<div class="btns"><button class="btn primary" data-act="planDo">Fahrten planen</button><button class="btn" data-act="tab" data-tab="settings">Standardwoche bearbeiten</button></div>';
    return h;
  }

  // ---------- Monat ----------
  function monthView() {
    const mk = ui.month;
    const sum = T.monthSummary(state, mk, { onlyReturns: ui.onlyReturns });
    const td = today();
    let h = monthHead();
    h += '<div style="margin:-6px 0 12px">' + (sum.closed ? '<span class="pill closed">Abgerechnet am ' + T.deDate(T.todayISO(new Date(sum.closed.closedAt))) + '</span>' : '<span class="pill">Offen</span>') + '</div>';
    h += '<div class="stats">' +
      '<div class="stat"><div class="k"><span class="ico arrive">' + icon('arrive') + '</span>Anreisen</div><div class="v">' + sum.arrivals + '</div></div>' +
      '<div class="stat"><div class="k"><span class="ico return">' + icon('return') + '</span>Heimfahrten</div><div class="v">' + sum.returns + '</div></div>' +
      '<div class="stat"><div class="k"><span class="ico vacation">' + icon('vacation') + '</span>Urlaubstage</div><div class="v">' + sum.vacationDays + '</div></div>' +
      '<div class="stat"><div class="k"><span class="ico other">' + icon('other') + '</span>Abwesenheit</div><div class="v">' + sum.otherAbsenceDays + '</div></div>' +
      (sum.km ? '<div class="stat wide"><div class="k">Gefahrene Strecke (bestätigt)</div><div class="v">' + T.fmtNum(sum.km) + ' km</div></div>' : '') +
      '</div>';
    if (sum.unconfirmed.length) {
      const due = sum.unconfirmed.filter(t => t.date <= td);
      h += '<div class="banner warn"><div class="grow"><b>' + sum.unconfirmed.length + ' nicht bestätigt</b>Werden in Zählung und Export nicht berücksichtigt' + (due.length < sum.unconfirmed.length ? ' (davon ' + (sum.unconfirmed.length - due.length) + ' in der Zukunft)' : '') + '.</div>' +
        (due.length && !sum.closed ? '<button class="btn small green" data-act="confirmAll">Bis heute bestätigen</button>' : '') + '</div>';
    }
    if (sum.hints.length) h += '<div class="banner warn"><div class="grow"><b>Bitte prüfen</b>' + sum.hints.map(esc).join('<br>') + '</div></div>';

    h += '<div class="seg"><button class="' + (ui.onlyReturns ? '' : 'on') + '" data-act="onlyReturns" data-v="0">Alle Fahrten</button><button class="' + (ui.onlyReturns ? 'on' : '') + '" data-act="onlyReturns" data-v="1">Nur Heimfahrten</button></div>';
    const list = ui.onlyReturns ? sum.allTrips.filter(t => t.type === 'return') : sum.allTrips;
    h += '<div class="card" style="padding:4px 12px">';
    if (!list.length) h += '<div class="empty">Keine Fahrten in diesem Monat.</div>';
    else {
      h += '<table class="trips">' + list.map(t => '<tr class="' + (t.status === 'confirmed' ? '' : 'unconf') + '" data-act="day" data-date="' + t.date + '">' +
        '<td class="date">' + T.deDateShort(t.date) + '</td><td>' + T.WEEKDAYS_SHORT[T.weekday(t.date)] + '</td><td>' + tripIco(t) + '</td><td>' + T.TRIP[t.type].short + '</td>' +
        '<td class="st"><span class="pill ' + (t.status === 'confirmed' ? 'ok' : 'planned') + '">' + (t.status === 'confirmed' ? 'Bestätigt' : 'Offen') + '</span></td></tr>').join('') + '</table>';
    }
    h += '</div>';

    if (sum.stays.length) {
      h += '<div class="section-title">Aufenthalte am Dienstort</div><div class="list">' + sum.stays.map(p =>
        '<div class="row"><div class="grow">' + T.deDate(p.arrive.date) + ' – ' + (p.ret ? T.deDate(p.ret.date) : '<span class="muted">offen</span>') + '</div>' +
        (p.crossesMonth ? '<span class="pill">Monatswechsel</span>' : '') + '</div>').join('') + '</div>';
    }
    if (sum.absences.length) {
      h += '<div class="section-title">Urlaub und Abwesenheiten</div><div class="list">' + sum.absences.map(a =>
        '<div class="row" data-act="day" data-date="' + a.from + '">' + absIco(a.absence.kind) + '<div class="grow"><div>' + T.ABSENCE[a.absence.kind].label + '</div><div class="sub">' +
        (a.from === a.to ? T.deDate(a.from) : T.deDate(a.from) + ' – ' + T.deDate(a.to)) + (a.crossesMonth ? ' (Zeitraum geht über den Monat hinaus)' : '') + '</div></div><span class="muted">' + a.days + (a.days === 1 ? ' Tag' : ' Tage') + '</span></div>').join('') + '</div>';
    }

    h += '<div class="section-title">Export' + (ui.onlyReturns ? ' (nur Heimfahrten)' : '') + '</div>';
    if (sum.unconfirmed.length) h += '<p class="muted small" style="margin:0 4px 10px">Exportiert werden nur bestätigte Fahrten. Nicht bestätigte Fahrten werden im PDF als Hinweis aufgeführt.</p>';
    h += '<div class="btns two">' +
      '<button class="btn" data-act="exportPdf">' + icon('doc') + 'PDF</button>' +
      '<button class="btn" data-act="exportCsv">' + icon('table') + 'CSV (Excel)</button>' +
      '<button class="btn" data-act="copy">' + icon('copy') + 'Kopieren</button>' +
      '<button class="btn" data-act="shareText">' + icon('share') + 'Teilen</button></div>';
    h += '<div class="btns">' + (sum.closed
      ? '<button class="btn" data-act="reopen" data-month="' + mk + '">' + icon('lock') + 'Monat wieder öffnen</button>'
      : '<button class="btn primary" data-act="closeMonth">' + icon('check') + 'Monat als abgerechnet markieren</button>') + '</div>';

    const closed = Object.keys(state.closedMonths).sort().reverse();
    h += '<div class="section-title">Archiv – abgerechnete Monate</div>';
    if (!closed.length) h += '<div class="card muted small">Noch keine Monate abgeschlossen.</div>';
    else h += '<div class="list">' + closed.map(m => {
      const c = state.closedMonths[m];
      return '<button class="row" style="width:100%;text-align:left" data-act="gotoMonth" data-month="' + m + '"><span class="ico big other">' + icon('lock') + '</span><div class="grow"><div>' + T.monthLabel(m) + '</div><div class="sub">' +
        (c.arrivals != null ? c.arrivals + (c.arrivals === 1 ? ' Anreise · ' : ' Anreisen · ') + c.returns + (c.returns === 1 ? ' Heimfahrt · ' : ' Heimfahrten · ') : '') + 'abgerechnet am ' + T.deDate(T.todayISO(new Date(c.closedAt))) + '</div></div>' + icon('chevR') + '</button>';
    }).join('') + '</div>';
    return h;
  }

  // ---------- Einstellungen ----------
  function settingsView() {
    const st = state.settings;
    const sw = (key, on) => '<label class="switch"><input type="checkbox" data-set="' + key + '"' + (on ? ' checked' : '') + '><span></span></label>';
    const weekWarn = T.checkStandardWeek(st.standardWeek);
    let h = '<div class="head"><h1>Einstellungen</h1></div>';
    h += '<div class="section-title">Persönliche Angaben</div><div class="list">' +
      '<div class="row"><label for="s-name">Name</label><input type="text" id="s-name" data-set="name" value="' + esc(st.name) + '" placeholder="Vor- und Nachname" autocomplete="name"></div>' +
      '<div class="row"><label for="s-home">Heimatort</label><input type="text" id="s-home" data-set="home" value="' + esc(st.home) + '" placeholder="Ort"></div>' +
      '<div class="row"><label for="s-work">Dienstort</label><input type="text" id="s-work" data-set="work" value="' + esc(st.work) + '" placeholder="Ort"></div>' +
      '<div class="row"><label for="s-km">Einfache Entfernung (km)</label><input type="number" id="s-km" data-set="distanceKm" inputmode="decimal" min="0" step="0.1" value="' + (st.distanceKm || '') + '" placeholder="0"></div></div>';
    h += '<p class="muted small" style="margin:-6px 4px 0">Bereits bestätigte Fahrten behalten Orte und Entfernung, die bei der Bestätigung galten.</p>';

    h += '<div class="section-title">Standardwoche</div><div class="list">' + T.WEEKDAYS.map((wd, i) =>
      '<div class="row"><label for="w-' + i + '">' + wd + '</label><select id="w-' + i + '" data-week="' + i + '">' +
      Object.keys(T.WEEK_PLAN).map(k => '<option value="' + k + '"' + (st.standardWeek[i] === k ? ' selected' : '') + '>' + T.WEEK_PLAN[k] + '</option>').join('') + '</select></div>').join('') + '</div>';
    if (weekWarn) h += '<div class="banner warn"><div class="grow small">' + esc(weekWarn) + '</div></div>';
    h += '<div class="list"><div class="row"><div class="grow"><div>Automatische Wochenplanung</div><div class="sub">Plant laufenden und nächsten Monat selbstständig vor</div></div>' + sw('autoPlan', st.autoPlan) + '</div></div>';
    h += '<div class="btns"><button class="btn tinted" data-act="plan">' + icon('plan') + 'Standardwoche auf Zeitraum anwenden</button></div>';

    h += '<div class="section-title">Darstellung</div>';
    h += '<div class="seg">' + [['system', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([k, l]) => '<button class="' + (st.theme === k ? 'on' : '') + '" data-act="theme" data-v="' + k + '">' + l + '</button>').join('') + '</div>';
    h += '<div class="list"><div class="row"><div class="grow"><div>Aufenthaltstage anzeigen</div><div class="sub">Dezenter Strich: blau = Dienstort, grün = Heimatort</div></div>' + sw('showStayDays', st.showStayDays) + '</div></div>';

    h += '<div class="section-title">Erinnerungen</div><div class="list">' +
      '<div class="row"><div class="grow"><div>Hinweise in der App</div><div class="sub">Heutige Fahrt bestätigen, offene Fahrten, Monatsende</div></div>' + sw('inAppReminders', st.inAppReminders) + '</div>' +
      '<label class="row"><span class="grow">Auch wöchentliche Erinnerung an An- und Heimfahrt</span><input type="checkbox" class="check" id="ics-weekly"></label>' +
      '<button class="row" style="width:100%;color:var(--blue)" data-act="ics">' + icon('bell') + '<span class="grow" style="text-align:left">Erinnerungen in den iOS-Kalender übernehmen</span></button></div>';
    h += '<p class="muted small" style="margin:-6px 4px 0">Erzeugt eine Kalenderdatei mit Wecker-Erinnerungen (Monatsende 18 Uhr, am 2. des Monats offene Fahrten prüfen, optional wöchentlich 20 Uhr). Funktioniert ohne Internet und ohne Server.</p>';

    const last = state.meta.lastBackupAt ? T.deDate(T.todayISO(new Date(state.meta.lastBackupAt))) : 'noch nie';
    h += '<div class="section-title">Datensicherung</div><div class="list">' +
      '<div class="row"><div class="grow">Letzte Sicherungsdatei</div><span class="muted">' + last + '</span></div>' +
      '<div class="row"><div class="grow">Gespeichert</div><span class="muted">' + state.trips.length + ' Fahrten · ' + state.absences.length + ' Abwesenheiten</span></div>' +
      '<div class="row"><div class="grow">Erinnern nach</div><select data-set="backupDays">' + [7, 14, 30].map(n => '<option value="' + n + '"' + (Number(st.backupDays) === n ? ' selected' : '') + '>' + n + ' Tagen</option>').join('') + '</select></div>' +
      '<div class="row"><div class="grow">Als App installiert</div><span class="muted">' + (isStandalone() ? 'Ja' : 'Nein – bitte zum Home-Bildschirm hinzufügen') + '</span></div>' +
      '<div class="row"><div class="grow">Dauerhafter Speicher</div><span class="muted">' + (ui.persisted === true ? 'Ja' : ui.persisted === false ? 'Nicht garantiert' : 'Unbekannt') + '</span></div></div>';
    h += '<div class="btns"><button class="btn primary" data-act="backup">' + icon('save') + 'Sicherungsdatei erstellen</button>' +
      '<button class="btn" data-act="restore">' + icon('share') + 'Sicherung wiederherstellen</button></div>';
    h += '<p class="muted small" style="margin:-4px 4px 0">Speichere die Sicherungsdatei z. B. in „Dateien“ → iCloud Drive. Die Daten liegen sonst nur auf diesem iPhone. Es werden keine Daten an Dritte übertragen.</p>';
    h += '<input type="file" id="restore-file" accept=".json,application/json" hidden>';

    h += '<div class="section-title">Weiteres</div><div class="btns">' +
      (localStorage.getItem(KEY_IMPORT) ? '<button class="btn" data-act="undoImport">Stand vor der letzten Wiederherstellung zurückholen</button>' : '') +
      '<button class="btn danger" data-act="wipe">Alle Daten löschen</button></div>';
    h += '<p class="muted small" style="margin:0 4px 20px;text-align:center">TG-Kalender ' + VERSION + ' · Persönliche Dokumentationshilfe. Keine rechtliche Bewertung der Erstattungsfähigkeit nach der Trennungsgeldverordnung.</p>';
    return h;
  }

  // ---------- Export-Helfer ----------
  async function shareOrDownload(blob, filename, title) {
    try {
      const file = new File([blob], filename, { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title }); return true; }
        catch (e) { if (e && e.name === 'AbortError') return false; }
      }
    } catch (e) { /* weiter mit Download */ }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    }
  }
  const fileBase = (mk) => 'Trennungsgeld_' + mk + (ui.onlyReturns ? '_Heimfahrten' : '');

  async function doBackup() {
    const blob = new Blob([T.serialize(state)], { type: 'application/json' });
    const ok = await shareOrDownload(blob, 'TG-Kalender-Sicherung_' + today() + '.json', 'TG-Kalender Sicherung');
    if (ok) { state.meta.lastBackupAt = new Date().toISOString(); state.meta.dirtySinceBackup = false; save(); render(); toast('Sicherungsdatei erstellt'); }
  }

  // ---------- Aktionen ----------
  const A = {
    tab(ds) { ui.tab = ds.tab; closeSheet(); render(); window.scrollTo(0, 0); },
    closeSheet() { closeSheet(); },
    prevMonth() { ui.month = T.addMonths(ui.month, -1); render(); },
    nextMonth() { ui.month = T.addMonths(ui.month, 1); render(); },
    thisMonth() { ui.month = T.monthKey(today()); render(); },
    gotoMonth(ds) { ui.month = ds.month; ui.tab = 'month'; closeSheet(); render(); window.scrollTo(0, 0); },
    day(ds) { openDay(ds.date); },
    addTrip(ds) { mutate(s => T.addTrip(s, { date: ds.date, type: ds.type }), { undo: T.TRIP[ds.type].short + ' eingetragen' }); },
    confirm(ds) { mutate(s => T.confirmTrip(s, ds.id), { msg: 'Fahrt bestätigt' }); },
    unconfirm(ds) { mutate(s => T.unconfirmTrip(s, ds.id), { undo: 'Bestätigung zurückgenommen' }); },
    deleteTrip(ds) { mutate(s => T.deleteTrip(s, ds.id), { undo: 'Fahrt gelöscht' }); },
    moveStart(ds) { ui.moving = ds.id; refreshSheet(); },
    moveCancel() { ui.moving = null; refreshSheet(); },
    moveDo(ds) {
      const v = $('#move-date').value; ui.moving = null;
      mutate(s => T.moveTrip(s, ds.id, v), { undo: 'Verschoben auf ' + (v ? T.deDate(v) : '') });
      refreshSheet();
    },
    note(ds) {
      const t = state.trips.find(x => x.id === ds.id); if (!t) return;
      const v = window.prompt('Notiz zur Fahrt (optional):', t.note || '');
      if (v !== null) mutate(s => T.updateTripNote(s, ds.id, v), { msg: 'Notiz gespeichert' });
    },
    absNew(ds) { ui.absDraft = { id: null, kind: 'vacation', start: ds.date, end: ds.date, note: '' }; openSheet(absenceView); },
    absEdit(ds) { const a = state.absences.find(x => x.id === ds.id); ui.absDraft = Object.assign({}, a); openSheet(absenceView); },
    absKind(ds) { readAbsDraft(); ui.absDraft.kind = ds.kind; refreshSheet(); },
    absSave() {
      readAbsDraft();
      const a = ui.absDraft;
      const r = mutate(s => T.addAbsence(s, a, a.id), { msg: T.ABSENCE[a.kind].label + ' gespeichert' });
      if (r && r.ok) {
        if (r.planned.length || r.suggestions.length || r.confirmed.length) { ui.impact = r; openSheet(() => impactView(ui.impact)); }
        else closeSheet();
      }
    },
    absDelete(ds) {
      if (!window.confirm('Abwesenheit löschen?')) return;
      mutate(s => T.deleteAbsence(s, ds.id), { undo: 'Abwesenheit gelöscht' }); closeSheet();
      if (state.settings.autoPlan) mutate(s => T.autoPlan(s, today()));
    },
    impactApply() {
      const rm = $$('.imp-rm:checked').map(i => i.value);
      const add = $$('.imp-add:checked').map(i => i.value.split('|'));
      mutate(s => {
        T.removeTrips(s, rm);
        add.forEach(([date, type]) => T.addTrip(s, { date, type, status: 'planned' }));
        return { ok: true };
      }, { undo: 'Fahrten angepasst' });
      closeSheet();
    },
    plan() {
      ui.plan = { start: T.monthStart(ui.month), end: T.monthEnd(ui.month) };
      openSheet(planView);
    },
    planRange(ds) {
      const base = ui.month;
      if (ds.r === 'month') ui.plan = { start: T.monthStart(base), end: T.monthEnd(base) };
      if (ds.r === '3') ui.plan = { start: T.monthStart(base), end: T.monthEnd(T.addMonths(base, 2)) };
      if (ds.r === 'year') ui.plan = { start: T.monthStart(base), end: base.slice(0, 4) + '-12-31' };
      refreshSheet();
    },
    planDo() {
      const start = $('#plan-start').value, end = $('#plan-end').value;
      const r = mutate(s => T.applyStandardWeek(s, start, end));
      if (r && r.ok) {
        closeSheet();
        const sk = r.skipped, skipped = sk.absence + sk.suppressed + sk.existing + sk.locked;
        toast(r.created.length + (r.created.length === 1 ? ' Fahrt' : ' Fahrten') + ' geplant' + (skipped ? ' · ' + skipped + ' übersprungen' : ''), r.created.length ? {
          action: 'Rückgängig', onAction() { const ids = r.created.map(t => t.id); mutate(s => { s.trips = s.trips.filter(t => !ids.includes(t.id)); return { ok: true }; }); },
        } : {});
      }
    },
    confirmAll() {
      const due = state.trips.filter(t => T.monthKey(t.date) === ui.month && t.status === 'planned' && t.date <= today()).sort((a, b) => a.date < b.date ? -1 : 1);
      if (!due.length) return;
      if (!window.confirm(due.length + ' geplante Fahrten als tatsächlich durchgeführt bestätigen?\n\n' + due.map(t => T.deDate(t.date) + ' ' + T.TRIP[t.type].short).join('\n'))) return;
      mutate(s => T.confirmAllUntil(s, ui.month, today()), { undo: due.length + ' Fahrten bestätigt' });
    },
    closeMonth() {
      let r = T.closeMonth(state, ui.month);
      if (r.needsForce) {
        if (!window.confirm(r.unconfirmed.length + ' Fahrten sind nicht bestätigt und werden nicht berücksichtigt:\n\n' + r.unconfirmed.map(t => T.deDate(t.date) + ' ' + T.TRIP[t.type].short).join('\n') + '\n\nMonat trotzdem als abgerechnet markieren?')) return;
        r = T.closeMonth(state, ui.month, true);
      }
      save(); render();
      toast(T.monthLabel(ui.month) + ' abgeschlossen', { action: 'Sicherung erstellen', onAction: doBackup });
    },
    reopen(ds) {
      if (!window.confirm(T.monthLabel(ds.month) + ' wieder öffnen, um Korrekturen vorzunehmen?')) return;
      mutate(s => T.reopenMonth(s, ds.month), { msg: 'Monat wieder geöffnet' });
    },
    onlyReturns(ds) { ui.onlyReturns = ds.v === '1'; render(); },
    exportPdf() {
      const sum = T.monthSummary(state, ui.month, { onlyReturns: ui.onlyReturns });
      const bytes = P.monthPdf(state, sum, { onlyReturns: ui.onlyReturns });
      shareOrDownload(new Blob([bytes], { type: 'application/pdf' }), fileBase(ui.month) + '.pdf', 'Trennungsgeld ' + sum.label);
    },
    exportCsv() {
      const sum = T.monthSummary(state, ui.month, { onlyReturns: ui.onlyReturns });
      shareOrDownload(new Blob([T.toCSV(state, sum)], { type: 'text/csv' }), fileBase(ui.month) + '.csv', 'Trennungsgeld ' + sum.label);
    },
    async copy() {
      const sum = T.monthSummary(state, ui.month, { onlyReturns: ui.onlyReturns });
      toast((await copyText(T.toText(state, sum))) ? 'In die Zwischenablage kopiert' : 'Kopieren nicht möglich', {});
    },
    async shareText() {
      const sum = T.monthSummary(state, ui.month, { onlyReturns: ui.onlyReturns });
      const text = T.toText(state, sum);
      if (navigator.share) { try { await navigator.share({ title: 'Trennungsgeld ' + sum.label, text }); } catch (e) { /* abgebrochen */ } }
      else if (await copyText(text)) toast('Teilen nicht verfügbar – Text wurde kopiert');
    },
    theme(ds) { mutate(s => { s.settings.theme = ds.v; return { ok: true }; }); },
    backup() { doBackup(); },
    restore() { $('#restore-file').click(); },
    undoImport() {
      if (!window.confirm('Den Stand vor der letzten Wiederherstellung zurückholen? Der aktuelle Stand wird ersetzt.')) return;
      try { state = T.normalize(JSON.parse(localStorage.getItem(KEY_IMPORT))); localStorage.removeItem(KEY_IMPORT); save(); render(); toast('Vorheriger Stand wiederhergestellt'); }
      catch (e) { toast('Nicht möglich', { error: true }); }
    },
    ics() {
      const weekly = $('#ics-weekly') && $('#ics-weekly').checked;
      shareOrDownload(new Blob([T.toICS(state, today(), { weekly })], { type: 'text/calendar' }), 'TG-Erinnerungen.ics', 'TG-Kalender Erinnerungen');
    },
    wipe() {
      if (!window.confirm('Wirklich ALLE Daten auf diesem Gerät löschen?')) return;
      if (!window.confirm('Letzte Rückfrage: Hast du eine aktuelle Sicherungsdatei? Löschen kann nicht rückgängig gemacht werden.')) return;
      try { localStorage.setItem(KEY_IMPORT, JSON.stringify(state)); } catch (e) { /* ignore */ }
      state = T.defaultState(); save(); render(); toast('Alle Daten gelöscht');
    },
  };

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && A[b.dataset.act]) { e.preventDefault(); A[b.dataset.act](b.dataset, b, e); return; }
    const tb = e.target.closest('.tabbar [data-tab]');
    if (tb) A.tab(tb.dataset);
  });
  $('#backdrop').addEventListener('click', closeSheet);

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'restore-file') return restoreFile(el);
    if (el.dataset.week != null) {
      const i = Number(el.dataset.week), v = el.value;
      mutate(s => { s.settings.standardWeek[i] = v; return { ok: true }; });
      const fut = T.futureAutoTrips(state, today());
      if (fut.length && window.confirm('Es gibt ' + fut.length + ' künftige, automatisch geplante Fahrten. An die geänderte Standardwoche anpassen?\n\nBestätigte und manuell eingetragene Fahrten bleiben unverändert.')) {
        mutate(s => T.replanFuture(s, today()), { msg: r => 'Neu geplant: ' + r.created.length + ' Fahrten' });
      }
      return;
    }
    const key = el.dataset.set; if (!key) return;
    if (key === 'autoPlan') {
      const on = el.checked;
      mutate(s => {
        s.settings.autoPlan = on;
        if (on) { s.settings.autoPlanFrom = today(); return T.autoPlan(s, today()); }
        return { ok: true };
      }, { msg: r => on ? 'Automatische Planung aktiv' + (r.created && r.created.length ? ' · ' + r.created.length + ' Fahrten geplant' : '') : 'Automatische Planung aus' });
      return;
    }
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (key === 'distanceKm') v = Math.max(0, Number(String(v).replace(',', '.')) || 0);
    if (key === 'backupDays') v = Number(v);
    if (typeof v === 'string') v = v.trim().slice(0, 120);
    mutate(s => { s.settings[key] = v; return { ok: true }; }, { msg: key === 'distanceKm' || key === 'home' || key === 'work' ? 'Gespeichert – gilt für neue und noch nicht bestätigte Fahrten' : 'Gespeichert' });
  });

  async function restoreFile(input) {
    const f = input.files && input.files[0]; input.value = '';
    if (!f) return;
    let obj;
    try { obj = JSON.parse(await f.text()); } catch (e) { toast('Die Datei ist keine gültige Sicherung.', { error: true }); return; }
    const v = T.validate(obj);
    if (!v.ok) { toast(v.errors[0], { error: true }); return; }
    const when = obj.exportedAt ? T.deDate(T.todayISO(new Date(obj.exportedAt))) : 'unbekannt';
    if (!window.confirm('Sicherung vom ' + when + ' wiederherstellen?\n\n' + v.counts.trips + ' Fahrten, ' + v.counts.absences + ' Abwesenheiten, ' + v.counts.closed + ' abgerechnete Monate.\n\nDer aktuelle Stand wird ersetzt (eine Kopie wird intern aufbewahrt).')) return;
    try { localStorage.setItem(KEY_IMPORT, JSON.stringify(state)); } catch (e) { /* ignore */ }
    state = T.normalize(obj);
    state.meta.lastBackupAt = state.meta.lastBackupAt || new Date().toISOString();
    state.meta.dirtySinceBackup = false;
    save(); render(); toast('Sicherung wiederhergestellt');
  }

  // Wischen im Kalender
  let tx = null, ty = null;
  document.addEventListener('touchstart', (e) => { if (e.target.closest('#grid')) { tx = e.touches[0].clientX; ty = e.touches[0].clientY; } else tx = null; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (tx == null) return;
    const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty; tx = null;
    if (Math.abs(dx) > 60 && Math.abs(dy) < 50) { ui.month = T.addMonths(ui.month, dx < 0 ? 1 : -1); render(); }
  }, { passive: true });

  // Beim Zurückkehren in die App (neuer Tag) automatisch planen und neu zeichnen
  let lastDay = today();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (today() !== lastDay) { lastDay = today(); if (state.settings.autoPlan) { T.autoPlan(state, today()); save(); } }
    render();
  });

  async function start() {
    await load();
    if (state.settings.autoPlan) { const r = T.autoPlan(state, today()); if (r.created && r.created.length) save(); }
    render();
    if (navigator.storage && navigator.storage.persist) {
      try { ui.persisted = (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch (e) { ui.persisted = null; }
      if (ui.tab === 'settings') render();
    }
    if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  window.__tg = { get state() { return state; }, ui, A, render }; // für Tests
  start();
})();
