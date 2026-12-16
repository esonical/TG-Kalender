/*
 * TG-Kalender – Fachlogik (ohne Oberfläche).
 * Reine Funktionen auf einem einfachen Zustandsobjekt. Läuft im Browser (window.TG)
 * und in Node (require), damit sie automatisiert getestet werden kann.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TG = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const APP_ID = 'tg-kalender';
  const SCHEMA = 1;

  const TRIP = {
    arrive: { label: 'Anreise zum Dienstort', short: 'Anreise' },
    return: { label: 'Heimfahrt zum Heimatort', short: 'Heimfahrt' },
  };
  const ABSENCE = {
    vacation: { label: 'Erholungsurlaub', short: 'Urlaub' },
    sick: { label: 'Krankheit', short: 'Krank' },
    business: { label: 'Dienstreise', short: 'Dienstreise' },
    other: { label: 'Sonstige Abwesenheit', short: 'Sonstiges' },
  };
  const WEEK_PLAN = {
    arrive: 'Anreise',
    work: 'Am Dienstort',
    return: 'Heimfahrt',
    home: 'Zuhause',
  };
  const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
  const WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August',
    'September', 'Oktober', 'November', 'Dezember'];

  // ---------- Datum (immer 'YYYY-MM-DD', gerechnet in UTC, damit Sommerzeit egal ist) ----------
  const DAY = 864e5;
  function parse(d) { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd); }
  function fmt(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function addDays(d, n) { return fmt(parse(d) + n * DAY); }
  function weekday(d) { return (new Date(parse(d)).getUTCDay() + 6) % 7; } // 0 = Montag
  function monthKey(d) { return d.slice(0, 7); }
  function daysInMonth(mk) { const [y, m] = mk.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function monthStart(mk) { return mk + '-01'; }
  function monthEnd(mk) { return mk + '-' + String(daysInMonth(mk)).padStart(2, '0'); }
  function addMonths(mk, n) {
    let [y, m] = mk.split('-').map(Number);
    m += n; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; }
    return y + '-' + String(m).padStart(2, '0');
  }
  function eachDay(start, end) { const out = []; for (let d = start; d <= end; d = addDays(d, 1)) out.push(d); return out; }
  function deDate(d) { const [y, m, dd] = d.split('-'); return dd + '.' + m + '.' + y; }
  function deDateShort(d) { const [, m, dd] = d.split('-'); return dd + '.' + m + '.'; }
  function monthLabel(mk) { const [y, m] = mk.split('-').map(Number); return MONTHS[m - 1] + ' ' + y; }
  function longDate(d) { const [y, m, dd] = d.split('-').map(Number); return WEEKDAYS[weekday(d)] + ', ' + dd + '. ' + MONTHS[m - 1] + ' ' + y; }
  function todayISO(now) {
    now = now || new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  }
  function isValidDate(d) { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && fmt(parse(d)) === d; }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  // ---------- Zustand ----------
  function defaultState() {
    return {
      app: APP_ID,
      schema: SCHEMA,
      settings: {
        name: '', home: '', work: '', distanceKm: 0,
        standardWeek: ['arrive', 'work', 'work', 'work', 'return', 'home', 'home'],
        autoPlan: false, autoPlanFrom: null,
        showStayDays: true, theme: 'system', inAppReminders: true, backupDays: 14,
      },
      trips: [],      // {id,date,type,status,source,km,from,to,note,confirmedAt}
      absences: [],   // {id,start,end,kind,note}
      suppressed: [], // 'YYYY-MM-DD|type' – gelöschte/verschobene Planfahrten, die nicht wiederkommen sollen
      closedMonths: {}, // 'YYYY-MM': {closedAt}
      meta: { createdAt: new Date().toISOString(), updatedAt: null, lastBackupAt: null, dirtySinceBackup: false },
    };
  }

  function err(msg) { return { ok: false, error: msg }; }
  const isLocked = (s, d) => !!s.closedMonths[monthKey(d)];
  const lockMsg = (d) => monthLabel(monthKey(d)) + ' ist abgerechnet. Bitte den Monat zuerst wieder öffnen.';
  const absenceOn = (s, d) => s.absences.find(a => a.start <= d && d <= a.end) || null;
  const tripsOn = (s, d) => s.trips.filter(t => t.date === d).sort(tripOrder);
  // Am selben Tag: Heimfahrt vor Anreise (Freitag heim, Sonntag/Montag hin ist die übliche Reihenfolge – bei zwei Fahrten
  // am selben Tag ist die Reihenfolge anhand der vorherigen Fahrt bestimmt, siehe orderedTrips)
  function tripOrder(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || '') < (b.createdAt || '') ? -1 : 1; }
  function sortedTrips(s, filter) { return s.trips.filter(filter || (() => true)).slice().sort(tripOrder); }
  const sKey = (d, type) => d + '|' + type;

  function touch(s) { s.meta.updatedAt = new Date().toISOString(); s.meta.dirtySinceBackup = true; }

  function tripKm(s, t) { return t.status === 'confirmed' && t.km != null ? t.km : Number(s.settings.distanceKm) || 0; }
  function tripRoute(s, t) {
    if (t.status === 'confirmed' && t.from != null) return { from: t.from, to: t.to };
    const h = s.settings.home, w = s.settings.work;
    return t.type === 'arrive' ? { from: h, to: w } : { from: w, to: h };
  }

  // ---------- Fahrten ----------
  function addTrip(s, { date, type, status, note, today }) {
    if (!isValidDate(date)) return err('Ungültiges Datum.');
    if (!TRIP[type]) return err('Unbekannte Fahrtart.');
    if (isLocked(s, date)) return err(lockMsg(date));
    if (s.trips.some(t => t.date === date && t.type === type)) return err('Am ' + deDate(date) + ' ist bereits eine ' + TRIP[type].short + ' eingetragen.');
    today = today || todayISO();
    const st = status || (date <= today ? 'confirmed' : 'planned');
    const t = { id: uid(), date, type, status: 'planned', source: 'manual', km: null, from: null, to: null, note: note || '', createdAt: new Date().toISOString() };
    s.trips.push(t);
    if (st === 'confirmed') snapshotConfirm(s, t);
    touch(s);
    return { ok: true, trip: t };
  }

  function snapshotConfirm(s, t) {
    const r = tripRoute(s, Object.assign({}, t, { status: 'planned' }));
    t.status = 'confirmed';
    t.km = Number(s.settings.distanceKm) || 0;
    t.from = r.from; t.to = r.to;
    t.confirmedAt = new Date().toISOString();
  }

  function confirmTrip(s, id, today) {
    const t = s.trips.find(x => x.id === id); if (!t) return err('Fahrt nicht gefunden.');
    if (isLocked(s, t.date)) return err(lockMsg(t.date));
    if (t.date > (today || todayISO())) return err('Fahrten in der Zukunft können noch nicht bestätigt werden.');
    if (t.status !== 'confirmed') { snapshotConfirm(s, t); touch(s); }
    return { ok: true, trip: t };
  }

  function unconfirmTrip(s, id) {
    const t = s.trips.find(x => x.id === id); if (!t) return err('Fahrt nicht gefunden.');
    if (isLocked(s, t.date)) return err(lockMsg(t.date));
    t.status = 'planned'; t.km = null; t.from = null; t.to = null; t.confirmedAt = null;
    touch(s);
    return { ok: true, trip: t };
  }

  function confirmAllUntil(s, mk, today) {
    today = today || todayISO();
    if (s.closedMonths[mk]) return err(lockMsg(monthStart(mk)));
    const list = s.trips.filter(t => monthKey(t.date) === mk && t.status === 'planned' && t.date <= today);
    list.forEach(t => snapshotConfirm(s, t));
    if (list.length) touch(s);
    return { ok: true, count: list.length };
  }

  function deleteTrip(s, id) {
    const t = s.trips.find(x => x.id === id); if (!t) return err('Fahrt nicht gefunden.');
    if (isLocked(s, t.date)) return err(lockMsg(t.date));
    s.trips = s.trips.filter(x => x.id !== id);
    // Merken, damit die Standardwoche diese Fahrt nicht wieder anlegt
    if (!s.suppressed.includes(sKey(t.date, t.type))) s.suppressed.push(sKey(t.date, t.type));
    touch(s);
    return { ok: true, trip: t };
  }

  function moveTrip(s, id, newDate, today) {
    const t = s.trips.find(x => x.id === id); if (!t) return err('Fahrt nicht gefunden.');
    if (!isValidDate(newDate)) return err('Ungültiges Datum.');
    if (newDate === t.date) return { ok: true, trip: t };
    if (isLocked(s, t.date)) return err(lockMsg(t.date));
    if (isLocked(s, newDate)) return err(lockMsg(newDate));
    if (s.trips.some(x => x.date === newDate && x.type === t.type)) return err('Am ' + deDate(newDate) + ' ist bereits eine ' + TRIP[t.type].short + ' eingetragen.');
    if (!s.suppressed.includes(sKey(t.date, t.type))) s.suppressed.push(sKey(t.date, t.type));
    s.suppressed = s.suppressed.filter(k => k !== sKey(newDate, t.type));
    t.date = newDate; t.source = 'manual';
    if (t.status === 'confirmed' && newDate > (today || todayISO())) { t.status = 'planned'; t.km = null; t.from = null; t.to = null; t.confirmedAt = null; }
    touch(s);
    return { ok: true, trip: t };
  }

  function updateTripNote(s, id, note) {
    const t = s.trips.find(x => x.id === id); if (!t) return err('Fahrt nicht gefunden.');
    if (isLocked(s, t.date)) return err(lockMsg(t.date));
    t.note = String(note || '').slice(0, 200); touch(s);
    return { ok: true, trip: t };
  }

  // ---------- Standardwoche ----------
  function applyStandardWeek(s, start, end) {
    const res = { ok: true, created: [], skipped: { absence: 0, suppressed: 0, existing: 0, locked: 0 } };
    if (!isValidDate(start) || !isValidDate(end) || end < start) return err('Ungültiger Zeitraum.');
    if (parse(end) - parse(start) > 731 * DAY) return err('Zeitraum bitte auf höchstens zwei Jahre begrenzen.');
    for (const d of eachDay(start, end)) {
      const type = s.settings.standardWeek[weekday(d)];
      if (type !== 'arrive' && type !== 'return') continue;
      if (isLocked(s, d)) { res.skipped.locked++; continue; }
      if (s.trips.some(t => t.date === d && t.type === type)) { res.skipped.existing++; continue; }
      if (s.suppressed.includes(sKey(d, type))) { res.skipped.suppressed++; continue; }
      if (absenceOn(s, d)) { res.skipped.absence++; continue; }
      const t = { id: uid(), date: d, type, status: 'planned', source: 'auto', km: null, from: null, to: null, note: '', createdAt: new Date().toISOString() };
      s.trips.push(t); res.created.push(t);
    }
    if (res.created.length) touch(s);
    return res;
  }

  // Automatische Planung: laufender und nächster Monat (ab Aktivierungsdatum)
  function autoPlan(s, today) {
    if (!s.settings.autoPlan) return { ok: true, created: [] };
    today = today || todayISO();
    const mk = monthKey(today);
    let start = monthStart(mk);
    if (s.settings.autoPlanFrom && s.settings.autoPlanFrom > start) start = s.settings.autoPlanFrom;
    return applyStandardWeek(s, start, monthEnd(addMonths(mk, 1)));
  }

  // Nach Änderung der Standardwoche: künftige, automatisch geplante und unbestätigte Fahrten neu planen
  function futureAutoTrips(s, today) {
    today = today || todayISO();
    return s.trips.filter(t => t.source === 'auto' && t.status === 'planned' && t.date > today && !isLocked(s, t.date));
  }
  function replanFuture(s, today) {
    today = today || todayISO();
    const fut = futureAutoTrips(s, today);
    if (!fut.length) return { ok: true, removed: 0, created: [] };
    const maxD = fut.reduce((m, t) => t.date > m ? t.date : m, fut[0].date);
    s.trips = s.trips.filter(t => !fut.includes(t));
    const r = applyStandardWeek(s, addDays(today, 1), maxD);
    touch(s);
    return { ok: true, removed: fut.length, created: r.created || [] };
  }

  function checkStandardWeek(week) {
    // Prüft, ob An- und Heimfahrten über die Woche (zyklisch) abwechseln.
    const seq = week.map((v, i) => ({ v, i })).filter(x => x.v === 'arrive' || x.v === 'return');
    if (!seq.length) return 'Die Standardwoche enthält keine Fahrten.';
    for (let i = 0; i < seq.length; i++) {
      const a = seq[i], b = seq[(i + 1) % seq.length];
      if (seq.length > 1 && a.v === b.v) return 'Zwei ' + (a.v === 'arrive' ? 'Anreisen' : 'Heimfahrten') + ' folgen ohne Gegenfahrt aufeinander (' + WEEKDAYS[a.i] + ', ' + WEEKDAYS[b.i] + ').';
    }
    if (seq.length === 1) return 'Die Standardwoche enthält nur eine ' + (seq[0].v === 'arrive' ? 'Anreise' : 'Heimfahrt') + '.';
    return null;
  }

  // ---------- Abwesenheiten ----------
  function addAbsence(s, { start, end, kind, note }, replaceId) {
    if (!isValidDate(start) || !isValidDate(end)) return err('Bitte Start- und Enddatum wählen.');
    if (end < start) return err('Das Enddatum liegt vor dem Startdatum.');
    if (!ABSENCE[kind]) return err('Unbekannte Art der Abwesenheit.');
    if (parse(end) - parse(start) > 366 * DAY) return err('Zeitraum bitte auf höchstens ein Jahr begrenzen.');
    const old = replaceId ? s.absences.find(a => a.id === replaceId) : null;
    const days = eachDay(start, end);
    const lockedDay = days.find(d => isLocked(s, d)) || (old && eachDay(old.start, old.end).find(d => isLocked(s, d)));
    if (lockedDay) return err(lockMsg(lockedDay));
    const clash = s.absences.find(a => a.id !== replaceId && a.start <= end && start <= a.end);
    if (clash) return err('Überschneidet sich mit ' + ABSENCE[clash.kind].label + ' ' + deDate(clash.start) + '–' + deDate(clash.end) + '.');
    let a;
    if (old) { Object.assign(old, { start, end, kind, note: note || '' }); a = old; }
    else { a = { id: uid(), start, end, kind, note: note || '' }; s.absences.push(a); }
    touch(s);
    return Object.assign({ ok: true, absence: a }, absenceImpact(s, a));
  }

  // Welche Fahrten sind betroffen, und welche Fahrten werden vermutlich zusätzlich gebraucht?
  function absenceImpact(s, a) {
    const inside = sortedTrips(s, t => t.date >= a.start && t.date <= a.end);
    const planned = inside.filter(t => t.status === 'planned');
    const confirmed = inside.filter(t => t.status === 'confirmed');
    const suggestions = [];
    const before = sortedTrips(s, t => t.date < a.start).pop();
    const dayBefore = addDays(a.start, -1);
    // Vor der Abwesenheit am Dienstort -> Heimfahrt am Vortag vorschlagen
    if (before && before.type === 'arrive' && before.date <= dayBefore &&
        !s.trips.some(t => t.date === dayBefore && t.type === 'return') && !absenceOn(s, dayBefore) && !isLocked(s, dayBefore)) {
      suggestions.push({ date: dayBefore, type: 'return' });
    }
    // Nach der Abwesenheit geht der Plan am Dienstort weiter -> Anreise am Folgetag vorschlagen
    const after = sortedTrips(s, t => t.date > a.end && !(t.status === 'planned' && t.date >= a.start && t.date <= a.end)).shift();
    const dayAfter = addDays(a.end, 1);
    if (after && after.type === 'return' && after.date > dayAfter &&
        !s.trips.some(t => t.date === dayAfter && t.type === 'arrive') && !absenceOn(s, dayAfter) && !isLocked(s, dayAfter)) {
      suggestions.push({ date: dayAfter, type: 'arrive' });
    }
    return { planned, confirmed, suggestions };
  }

  function removeTrips(s, ids) {
    // Entfernt nur geplante Fahrten; ohne Sperrvermerk, damit sie nach Löschen der Abwesenheit wieder geplant werden können
    const before = s.trips.length;
    s.trips = s.trips.filter(t => !(ids.includes(t.id) && t.status === 'planned' && !isLocked(s, t.date)));
    if (s.trips.length !== before) touch(s);
    return { ok: true, count: before - s.trips.length };
  }

  function deleteAbsence(s, id) {
    const a = s.absences.find(x => x.id === id); if (!a) return err('Eintrag nicht gefunden.');
    const lockedDay = eachDay(a.start, a.end).find(d => isLocked(s, d));
    if (lockedDay) return err(lockMsg(lockedDay));
    s.absences = s.absences.filter(x => x.id !== id); touch(s);
    return { ok: true, absence: a };
  }

  // ---------- Aufenthaltsort pro Tag (nur zur Anzeige) ----------
  function locationMap(s, start, end) {
    const trips = sortedTrips(s);
    const map = {};
    let idx = 0, loc = null;
    while (idx < trips.length && trips[idx].date < start) { loc = trips[idx].type === 'arrive' ? 'work' : 'home'; idx++; }
    for (const d of eachDay(start, end)) {
      let travel = false;
      while (idx < trips.length && trips[idx].date === d) { loc = trips[idx].type === 'arrive' ? 'work' : 'home'; idx++; travel = true; }
      map[d] = travel ? 'travel' : loc;
    }
    return map;
  }

  // ---------- Monatsübersicht ----------
  function monthSummary(s, mk, opts) {
    opts = opts || {};
    const start = monthStart(mk), end = monthEnd(mk);
    const all = sortedTrips(s, t => t.date >= start && t.date <= end);
    const confirmed = all.filter(t => t.status === 'confirmed');
    const unconfirmed = all.filter(t => t.status !== 'confirmed');
    const listed = opts.onlyReturns ? confirmed.filter(t => t.type === 'return') : confirmed;
    const absenceDays = { vacation: 0, sick: 0, business: 0, other: 0 };
    const absences = [];
    for (const a of s.absences.slice().sort((x, y) => x.start < y.start ? -1 : 1)) {
      if (a.end < start || a.start > end) continue;
      const from = a.start < start ? start : a.start, to = a.end > end ? end : a.end;
      const n = eachDay(from, to).length;
      absenceDays[a.kind] += n;
      absences.push({ absence: a, from, to, days: n, crossesMonth: a.start < start || a.end > end });
    }
    // Aufenthalte am Dienstort (Anreise -> Heimfahrt), auch über Monatsgrenzen
    const allConfirmed = sortedTrips(s, t => t.status === 'confirmed');
    const stays = [];
    const hints = [];
    let open = null, prev = null;
    for (const t of allConfirmed) {
      if (t.type === 'arrive') {
        if (open && t.date >= addDays(start, -62) && t.date <= end) hints.push('Zwei Anreisen ohne Heimfahrt dazwischen: ' + deDate(open.date) + ' und ' + deDate(t.date) + '.');
        open = t;
      } else {
        if (open) {
          if (open.date <= end && t.date >= start) stays.push({ arrive: open, ret: t, crossesMonth: open.date < start || t.date > end });
          open = null;
        } else if (prev && prev.type === 'return' && t.date >= start && t.date <= end) {
          hints.push('Zwei Heimfahrten ohne Anreise dazwischen: ' + deDate(prev.date) + ' und ' + deDate(t.date) + '.');
        }
      }
      prev = t;
    }
    if (open && open.date <= end) stays.push({ arrive: open, ret: null, crossesMonth: open.date < start });
    const km = confirmed.reduce((sum, t) => sum + (Number(t.km) || 0), 0);
    return {
      month: mk, label: monthLabel(mk), closed: s.closedMonths[mk] || null,
      trips: listed, allTrips: all, confirmed, unconfirmed,
      arrivals: confirmed.filter(t => t.type === 'arrive').length,
      returns: confirmed.filter(t => t.type === 'return').length,
      km, absences, absenceDays,
      vacationDays: absenceDays.vacation,
      otherAbsenceDays: absenceDays.sick + absenceDays.business + absenceDays.other,
      stays, hints,
    };
  }

  function closeMonth(s, mk, force) {
    if (s.closedMonths[mk]) return { ok: true };
    const sum = monthSummary(s, mk);
    if (sum.unconfirmed.length && !force) return { ok: false, needsForce: true, unconfirmed: sum.unconfirmed };
    s.closedMonths[mk] = { closedAt: new Date().toISOString(), arrivals: sum.arrivals, returns: sum.returns, unconfirmedLeft: sum.unconfirmed.length };
    touch(s);
    return { ok: true };
  }
  function reopenMonth(s, mk) { delete s.closedMonths[mk]; touch(s); return { ok: true }; }

  // ---------- Export ----------
  function rowsFor(s, sum) {
    return sum.trips.map(t => {
      const r = tripRoute(s, t);
      return { datum: deDate(t.date), wochentag: WEEKDAYS[weekday(t.date)], fahrt: TRIP[t.type].label,
        status: t.status === 'confirmed' ? 'Bestätigt' : 'Geplant', von: r.from || '', nach: r.to || '', km: tripKm(s, t), notiz: t.note || '' };
    });
  }
  function csvCell(v) { v = String(v == null ? '' : v); return /[";\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function toCSV(s, sum) {
    const head = ['Datum', 'Wochentag', 'Fahrt', 'Status', 'Von', 'Nach', 'Entfernung (km)', 'Notiz'];
    const lines = [head.join(';')];
    for (const r of rowsFor(s, sum)) lines.push([r.datum, r.wochentag, r.fahrt, r.status, r.von, r.nach, String(r.km).replace('.', ','), r.notiz].map(csvCell).join(';'));
    return '﻿' + lines.join('\r\n') + '\r\n';
  }
  function toText(s, sum) {
    const st = s.settings;
    const out = ['Trennungsgeld – Fahrten ' + sum.label];
    if (st.name) out.push(st.name);
    if (st.home || st.work) out.push('Heimatort: ' + (st.home || '–') + ' · Dienstort: ' + (st.work || '–'));
    out.push('');
    for (const r of rowsFor(s, sum)) out.push(r.datum + '\t' + r.wochentag + '\t' + r.fahrt + '\t' + r.status);
    out.push('');
    out.push('Anreisen: ' + sum.arrivals + ' · Heimfahrten: ' + sum.returns + (sum.km ? ' · Strecke: ' + fmtNum(sum.km) + ' km' : ''));
    if (sum.vacationDays) out.push('Urlaubstage: ' + sum.vacationDays);
    if (sum.otherAbsenceDays) out.push('Sonstige Abwesenheitstage: ' + sum.otherAbsenceDays);
    if (sum.unconfirmed.length) out.push('Nicht bestätigt (nicht enthalten): ' + sum.unconfirmed.map(t => deDate(t.date) + ' ' + TRIP[t.type].short).join(', '));
    return out.join('\n');
  }
  function fmtNum(n) { return (Math.round(n * 10) / 10).toLocaleString('de-DE'); }

  // ---------- Sicherung ----------
  function serialize(s) {
    return JSON.stringify(Object.assign({}, s, { exportedAt: new Date().toISOString() }), null, 1);
  }
  function validate(obj) {
    const errors = [];
    if (!obj || typeof obj !== 'object') return { ok: false, errors: ['Datei enthält keine Daten.'] };
    if (obj.app !== APP_ID) errors.push('Die Datei ist keine Sicherung dieser App.');
    if (typeof obj.schema !== 'number' || obj.schema > SCHEMA) errors.push('Die Sicherung stammt aus einer neueren App-Version.');
    if (!Array.isArray(obj.trips) || !Array.isArray(obj.absences) || !obj.settings) errors.push('Die Sicherung ist unvollständig.');
    if (errors.length) return { ok: false, errors };
    for (const t of obj.trips) if (!isValidDate(t.date) || !TRIP[t.type] || !t.id) { errors.push('Fehlerhafte Fahrt in der Sicherung.'); break; }
    for (const a of obj.absences) if (!isValidDate(a.start) || !isValidDate(a.end) || !ABSENCE[a.kind]) { errors.push('Fehlerhafte Abwesenheit in der Sicherung.'); break; }
    return { ok: !errors.length, errors, counts: { trips: obj.trips.length, absences: obj.absences.length, closed: Object.keys(obj.closedMonths || {}).length } };
  }
  function normalize(obj) {
    const d = defaultState();
    const s = Object.assign(d, obj);
    s.settings = Object.assign(defaultState().settings, obj.settings || {});
    s.meta = Object.assign(defaultState().meta, obj.meta || {});
    s.suppressed = Array.isArray(obj.suppressed) ? obj.suppressed : [];
    s.closedMonths = obj.closedMonths || {};
    delete s.exportedAt;
    return s;
  }

  // ---------- Erinnerungen als Kalenderdatei (.ics) ----------
  function toICS(s, today, opts) {
    opts = opts || {};
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const d0 = (today || todayISO());
    const ev = [];
    const D = (d) => d.replace(/-/g, '');
    const block = (uidS, date, time, title, rrule, desc) => [
      'BEGIN:VEVENT', 'UID:' + uidS + '@tg-kalender', 'DTSTAMP:' + stamp,
      'DTSTART:' + D(date) + 'T' + time, 'DURATION:PT10M', 'SUMMARY:' + title,
      rrule ? 'RRULE:' + rrule : null, desc ? 'DESCRIPTION:' + desc : null,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + title, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT'].filter(Boolean);
    // Monatsende: letzter Tag des Monats, 18 Uhr
    const mEnd = monthEnd(monthKey(d0));
    ev.push(...block('monatsende', mEnd, '180000', 'Trennungsgeld: Monat prüfen und abrechnen', 'FREQ=MONTHLY;BYMONTHDAY=-1', 'Fahrten bestätigen\\, Übersicht exportieren\\, Monat abschließen.'));
    // Anfang des Monats: unbestätigte Fahrten des Vormonats
    const firstNext = monthStart(addMonths(monthKey(d0), 1));
    ev.push(...block('vormonat', firstNext, '090000', 'Trennungsgeld: offene Fahrten des Vormonats?', 'FREQ=MONTHLY;BYMONTHDAY=2', null));
    if (opts.weekly) {
      const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
      s.settings.standardWeek.forEach((v, i) => {
        if (v !== 'arrive' && v !== 'return') return;
        let d = d0; while (weekday(d) !== i) d = addDays(d, 1);
        ev.push(...block('woche-' + v + '-' + i, d, '200000', v === 'arrive' ? 'Anreise bestätigen' : 'Heimfahrt bestätigen', 'FREQ=WEEKLY;BYDAY=' + DAYS[i], null));
      });
    }
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TG-Kalender//DE', 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR'].join('\r\n') + '\r\n';
  }

  // ---------- Hinweise beim Öffnen ----------
  function reminders(s, today) {
    today = today || todayISO();
    const out = [];
    const todays = s.trips.filter(t => t.date === today && t.status === 'planned');
    todays.forEach(t => out.push({ kind: 'today', trip: t }));
    const pastOpen = s.trips.filter(t => t.status === 'planned' && t.date < today && !isLocked(s, t.date));
    if (pastOpen.length) out.push({ kind: 'pastOpen', trips: pastOpen.sort(tripOrder) });
    const mk = monthKey(today), prevMk = addMonths(mk, -1);
    const dayNo = Number(today.slice(8));
    const hasData = (m) => s.trips.some(t => monthKey(t.date) === m);
    if (dayNo >= daysInMonth(mk) - 2 && !s.closedMonths[mk] && hasData(mk)) out.push({ kind: 'monthEnd', month: mk });
    if (dayNo <= 15 && !s.closedMonths[prevMk] && hasData(prevMk)) out.push({ kind: 'closePrev', month: prevMk });
    return out;
  }

  function backupDue(s, now) {
    now = now || new Date();
    const hasData = s.trips.length || s.absences.length;
    if (!hasData || !s.meta.dirtySinceBackup) return false;
    if (!s.meta.lastBackupAt) return true;
    return (now - new Date(s.meta.lastBackupAt)) / DAY >= (Number(s.settings.backupDays) || 14);
  }

  return {
    APP_ID, SCHEMA, TRIP, ABSENCE, WEEK_PLAN, WEEKDAYS, WEEKDAYS_SHORT, MONTHS,
    parse, fmt, addDays, weekday, monthKey, daysInMonth, monthStart, monthEnd, addMonths, eachDay,
    deDate, deDateShort, monthLabel, longDate, todayISO, isValidDate, fmtNum,
    defaultState, isLocked, absenceOn, tripsOn, sortedTrips, tripKm, tripRoute,
    addTrip, confirmTrip, unconfirmTrip, confirmAllUntil, deleteTrip, moveTrip, updateTripNote,
    applyStandardWeek, autoPlan, checkStandardWeek, futureAutoTrips, replanFuture,
    addAbsence, absenceImpact, removeTrips, deleteAbsence,
    locationMap, monthSummary, closeMonth, reopenMonth,
    rowsFor, toCSV, toText, serialize, validate, normalize, toICS, reminders, backupDue,
  };
});
