// Automatisierte Testfälle der Fachlogik:  node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../logic.js');
const P = require('../pdf.js');

function fresh() {
  const s = T.defaultState();
  Object.assign(s.settings, { name: 'Max Muster', home: 'Köln', work: 'Berlin', distanceKm: 570 });
  return s;
}
const types = (s, from, to) => T.sortedTrips(s, t => t.date >= from && t.date <= to).map(t => t.date.slice(5) + ' ' + t.type);
const confirmAll = (s, mk) => T.confirmAllUntil(s, mk, '2099-12-31');

test('Datumsfunktionen', () => {
  assert.equal(T.weekday('2027-01-04'), 0); // Montag
  assert.equal(T.weekday('2027-01-10'), 6);
  assert.equal(T.daysInMonth('2028-02'), 29);
  assert.equal(T.addMonths('2026-12', 1), '2027-01');
  assert.equal(T.addMonths('2027-01', -1), '2026-12');
  assert.equal(T.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(T.addDays('2027-03-28', 1), '2027-03-29'); // Sommerzeitumstellung
});

test('Reguläre Standardwoche: Januar 2027', () => {
  const s = fresh();
  const r = T.applyStandardWeek(s, '2027-01-01', '2027-01-31');
  // Mondays: 4,11,18,25 ; Fridays: 1,8,15,22,29
  assert.equal(r.created.length, 9);
  assert.deepEqual(types(s, '2027-01-01', '2027-01-15'), ['01-01 return', '01-04 arrive', '01-08 return', '01-11 arrive', '01-15 return']);
  assert.ok(s.trips.every(t => t.status === 'planned' && t.source === 'auto'));
});

test('Wiederholte Anwendung erzeugt keine Duplikate und behält manuelle Änderungen', () => {
  const s = fresh();
  T.applyStandardWeek(s, '2027-01-01', '2027-01-31');
  const mon = s.trips.find(t => t.date === '2027-01-11');
  T.moveTrip(s, mon.id, '2027-01-12', '2027-01-01'); // Anreise auf Dienstag verschoben
  const fri = s.trips.find(t => t.date === '2027-01-22');
  T.deleteTrip(s, fri.id); // Heimfahrt ersatzlos gelöscht
  const r = T.applyStandardWeek(s, '2027-01-01', '2027-01-31');
  assert.equal(r.created.length, 0);
  assert.equal(r.skipped.suppressed, 2);
  assert.equal(s.trips.filter(t => t.date === '2027-01-11').length, 0);
  assert.equal(s.trips.filter(t => t.date === '2027-01-12').length, 1);
  assert.equal(s.trips.filter(t => t.date === '2027-01-22').length, 0);
  // Duplikat manuell verhindern
  assert.equal(T.addTrip(s, { date: '2027-01-12', type: 'arrive', today: '2027-01-01' }).ok, false);
});

test('Verkürzte Arbeitswoche (Di–Do)', () => {
  const s = fresh();
  s.settings.standardWeek = ['home', 'arrive', 'work', 'return', 'home', 'home', 'home'];
  assert.equal(T.checkStandardWeek(s.settings.standardWeek), null);
  T.applyStandardWeek(s, '2027-02-01', '2027-02-07');
  assert.deepEqual(types(s, '2027-02-01', '2027-02-07'), ['02-02 arrive', '02-04 return']);
  assert.match(T.checkStandardWeek(['arrive', 'work', 'arrive', 'work', 'return', 'home', 'home']), /Zwei Anreisen/);
});

test('Einzelne Woche abweichend planen und Standardwoche nachträglich ändern', () => {
  const s = fresh();
  T.applyStandardWeek(s, '2027-03-01', '2027-03-31');
  const today = '2027-03-10';
  s.settings.standardWeek = ['home', 'arrive', 'work', 'return', 'home', 'home', 'home'];
  const fut = T.futureAutoTrips(s, today);
  assert.ok(fut.every(t => t.date > today));
  const r = T.replanFuture(s, today);
  assert.ok(r.removed > 0);
  // Vergangene Planung bleibt, Zukunft neu: Di/Do
  assert.deepEqual(types(s, '2027-03-15', '2027-03-21'), ['03-16 arrive', '03-18 return']);
  assert.deepEqual(types(s, '2027-03-01', '2027-03-07'), ['03-01 arrive', '03-05 return']);
});

test('Urlaub innerhalb einer Arbeitswoche: Vorschläge und Bereinigung', () => {
  const s = fresh();
  T.applyStandardWeek(s, '2027-04-01', '2027-04-30');
  // Urlaub Mi 14.04. – Fr 16.04.
  const r = T.addAbsence(s, { start: '2027-04-14', end: '2027-04-16', kind: 'vacation' });
  assert.ok(r.ok);
  assert.deepEqual(r.planned.map(t => t.date), ['2027-04-16']);
  assert.deepEqual(r.suggestions, [{ date: '2027-04-13', type: 'return' }]);
  T.removeTrips(s, r.planned.map(t => t.id));
  T.addTrip(s, { date: '2027-04-13', type: 'return', status: 'planned' });
  assert.deepEqual(types(s, '2027-04-12', '2027-04-19'), ['04-12 arrive', '04-13 return', '04-19 arrive']);
  // erneutes Anwenden legt im Urlaub nichts an
  const again = T.applyStandardWeek(s, '2027-04-01', '2027-04-30');
  assert.equal(again.created.length, 0);
  assert.equal(again.skipped.absence, 1);
});

test('Urlaub Mo–Mi: Anreise am Donnerstag wird vorgeschlagen', () => {
  const s = fresh();
  T.applyStandardWeek(s, '2027-04-01', '2027-04-30');
  const r = T.addAbsence(s, { start: '2027-04-19', end: '2027-04-21', kind: 'vacation' });
  assert.deepEqual(r.planned.map(t => t.date), ['2027-04-19']);
  assert.deepEqual(r.suggestions, [{ date: '2027-04-22', type: 'arrive' }]);
});

test('Urlaub über mehrere Wochen und Monatsgrenze; bestätigte Fahrten bleiben', () => {
  const s = fresh();
  T.applyStandardWeek(s, '2027-07-01', '2027-08-31');
  const mon = s.trips.find(t => t.date === '2027-07-19');
  T.confirmTrip(s, mon.id, '2027-07-19');
  const r = T.addAbsence(s, { start: '2027-07-19', end: '2027-08-06', kind: 'vacation' });
  assert.ok(r.confirmed.some(t => t.id === mon.id));
  T.removeTrips(s, [...r.planned.map(t => t.id), mon.id]);
  assert.ok(s.trips.some(t => t.id === mon.id), 'bestätigte Fahrt darf nicht gelöscht werden');
  assert.equal(T.sortedTrips(s, t => t.date > '2027-07-19' && t.date <= '2027-08-06').length, 0);
  const jul = T.monthSummary(s, '2027-07');
  const aug = T.monthSummary(s, '2027-08');
  assert.equal(jul.vacationDays, 13);
  assert.equal(aug.vacationDays, 6);
  assert.ok(jul.absences[0].crossesMonth);
  // Abwesenheit überlappend wird abgelehnt
  assert.equal(T.addAbsence(s, { start: '2027-08-01', end: '2027-08-10', kind: 'sick' }).ok, false);
  // Abwesenheit löschen -> Standardwoche plant wieder
  T.deleteAbsence(s, r.absence.id);
  const re = T.applyStandardWeek(s, '2027-07-01', '2027-08-31');
  assert.ok(re.created.length >= 5);
});

test('Monatswechsel: Fahrtenpaar über Monatsgrenze', () => {
  const s = fresh();
  // Anreise Mi 30.06.2027, Heimfahrt Fr 02.07.2027
  T.addTrip(s, { date: '2027-06-30', type: 'arrive', today: '2027-07-05' });
  T.addTrip(s, { date: '2027-07-02', type: 'return', today: '2027-07-05' });
  const jun = T.monthSummary(s, '2027-06');
  const jul = T.monthSummary(s, '2027-07');
  assert.equal(jun.arrivals, 1); assert.equal(jun.returns, 0);
  assert.equal(jul.arrivals, 0); assert.equal(jul.returns, 1);
  assert.equal(jun.stays.length, 1); assert.ok(jun.stays[0].crossesMonth);
  assert.equal(jul.stays.length, 1); assert.equal(jul.stays[0].arrive.date, '2027-06-30');
  assert.equal(jul.hints.length, 0);
});

test('Jahreswechsel 2026/2027', () => {
  const s = fresh();
  const r = T.applyStandardWeek(s, '2026-12-01', '2027-01-31');
  assert.ok(r.ok);
  assert.deepEqual(types(s, '2026-12-28', '2027-01-04'), ['12-28 arrive', '01-01 return', '01-04 arrive']);
  confirmAll(s, '2026-12'); confirmAll(s, '2027-01');
  const jan = T.monthSummary(s, '2027-01');
  assert.equal(jan.stays[0].arrive.date, '2026-12-28');
  assert.ok(jan.stays[0].crossesMonth);
  // Automatische Planung im Dezember plant Januar mit
  const s2 = fresh(); s2.settings.autoPlan = true; s2.settings.autoPlanFrom = '2026-12-16';
  T.autoPlan(s2, '2026-12-16');
  assert.ok(s2.trips.some(t => t.date === '2027-01-29'));
  assert.ok(!s2.trips.some(t => t.date < '2026-12-16'));
});

test('Zusätzliche Heimfahrt und Hinweis auf unpaarige Fahrten', () => {
  const s = fresh();
  T.applyStandardWeek(s, '2027-05-01', '2027-05-31');
  // zusätzliche Heimfahrt Mi 05.05. und Rückkehr Do 06.05.
  assert.ok(T.addTrip(s, { date: '2027-05-05', type: 'return', today: '2027-06-01' }).ok);
  assert.ok(T.addTrip(s, { date: '2027-05-06', type: 'arrive', today: '2027-06-01' }).ok);
  confirmAll(s, '2027-05');
  const sum = T.monthSummary(s, '2027-05');
  assert.equal(sum.returns, 5);
  assert.equal(sum.arrivals, 6); // Mo 3.,10.,17.,24.,31. + Zusatz
  assert.equal(sum.hints.length, 0);
  // Heimfahrt am Freitag löschen -> zwei Anreisen hintereinander
  T.deleteTrip(s, s.trips.find(t => t.date === '2027-05-07').id);
  assert.match(T.monthSummary(s, '2027-05').hints.join(), /Zwei Anreisen/);
});

test('Bestätigung: einzeln, gesammelt, keine Zukunft, unbestätigte nicht in der Abrechnung', () => {
  const s = fresh();
  T.applyStandardWeek(s, '2027-01-01', '2027-01-31');
  const fut = s.trips.find(t => t.date === '2027-01-29');
  assert.equal(T.confirmTrip(s, fut.id, '2027-01-20').ok, false);
  const r = T.confirmAllUntil(s, '2027-01', '2027-01-20');
  assert.equal(r.count, 6); // 1,4,8,11,15,18
  const sum = T.monthSummary(s, '2027-01');
  assert.equal(sum.arrivals + sum.returns, 6);
  assert.equal(sum.unconfirmed.length, 3);
  const csv = T.toCSV(s, sum);
  assert.ok(!csv.includes('25.01.2027'), 'unbestätigte Fahrt darf nicht exportiert werden');
  assert.ok(csv.includes('04.01.2027;Montag;Anreise zum Dienstort;Bestätigt;Köln;Berlin;570'));
  assert.match(T.toText(s, sum), /Nicht bestätigt \(nicht enthalten\)/);
});

test('Nachträgliche Korrekturen und historische Werte', () => {
  const s = fresh();
  const a = T.addTrip(s, { date: '2027-01-04', type: 'arrive', today: '2027-01-10' }).trip;
  assert.equal(a.status, 'confirmed'); assert.equal(a.km, 570); assert.equal(a.to, 'Berlin');
  s.settings.distanceKm = 400; s.settings.work = 'Potsdam';
  assert.equal(a.km, 570); assert.equal(T.tripRoute(s, a).to, 'Berlin');
  const b = T.addTrip(s, { date: '2027-01-08', type: 'return', today: '2027-01-10' }).trip;
  assert.equal(b.km, 400); assert.equal(b.from, 'Potsdam');
  // Verschieben einer bestätigten Fahrt
  assert.ok(T.moveTrip(s, b.id, '2027-01-07', '2027-01-10').ok);
  assert.equal(b.status, 'confirmed');
  // Zurücknehmen
  T.unconfirmTrip(s, b.id); assert.equal(b.status, 'planned');
  assert.equal(T.monthSummary(s, '2027-01').km, 570);
});

test('Monatsabschluss: Sperre, Warnung bei Offenen, Wiederöffnen', () => {
  const s = fresh();
  T.applyStandardWeek(s, '2027-01-01', '2027-01-31');
  T.confirmAllUntil(s, '2027-01', '2027-01-20');
  const r = T.closeMonth(s, '2027-01');
  assert.equal(r.ok, false); assert.ok(r.needsForce);
  T.confirmAllUntil(s, '2027-01', '2027-01-31');
  assert.ok(T.closeMonth(s, '2027-01').ok);
  const t = s.trips.find(x => x.date === '2027-01-04');
  assert.equal(T.deleteTrip(s, t.id).ok, false);
  assert.equal(T.addTrip(s, { date: '2027-01-05', type: 'return' }).ok, false);
  assert.equal(T.addAbsence(s, { start: '2027-01-30', end: '2027-02-02', kind: 'vacation' }).ok, false);
  assert.equal(T.applyStandardWeek(s, '2027-01-01', '2027-02-28').skipped.locked, 9);
  assert.ok(T.monthSummary(s, '2027-01').closed);
  T.reopenMonth(s, '2027-01');
  assert.ok(T.deleteTrip(s, t.id).ok);
});

test('Sicherung: Export und Wiederherstellung', () => {
  const s = fresh();
  T.applyStandardWeek(s, '2027-01-01', '2027-02-28');
  T.addAbsence(s, { start: '2027-02-08', end: '2027-02-12', kind: 'vacation', note: 'Ski' });
  T.confirmAllUntil(s, '2027-01', '2027-01-31');
  T.closeMonth(s, '2027-01');
  const json = T.serialize(s);
  const obj = JSON.parse(json);
  const v = T.validate(obj);
  assert.ok(v.ok); assert.equal(v.counts.trips, s.trips.length); assert.equal(v.counts.closed, 1);
  const r = T.normalize(obj);
  assert.deepEqual(r.trips, s.trips);
  assert.deepEqual(r.absences, s.absences);
  assert.deepEqual(r.closedMonths, s.closedMonths);
  assert.equal(r.exportedAt, undefined);
  assert.equal(T.validate({ foo: 1 }).ok, false);
  assert.equal(T.validate(Object.assign({}, obj, { schema: 99 })).ok, false);
  const broken = JSON.parse(json); broken.trips[0].date = '2027-13-01';
  assert.equal(T.validate(broken).ok, false);
});

test('Erinnerungen und Sicherungshinweis', () => {
  const s = fresh();
  T.applyStandardWeek(s, '2027-01-01', '2027-01-31');
  const r = T.reminders(s, '2027-01-08');
  assert.ok(r.some(x => x.kind === 'today'));
  assert.equal(r.find(x => x.kind === 'pastOpen').trips.length, 2);
  assert.ok(T.reminders(s, '2027-01-30').some(x => x.kind === 'monthEnd'));
  assert.ok(T.reminders(s, '2027-02-03').some(x => x.kind === 'closePrev'));
  assert.ok(T.backupDue(s));
  s.meta.lastBackupAt = new Date().toISOString(); s.meta.dirtySinceBackup = true;
  assert.equal(T.backupDue(s), false);
  const ics = T.toICS(s, '2026-12-16', { weekly: true });
  assert.match(ics, /BYMONTHDAY=-1/); assert.match(ics, /BYDAY=MO/); assert.match(ics, /BYDAY=FR/);
});

test('PDF wird erzeugt (auch mehrseitig, mit Umlauten)', () => {
  const s = fresh();
  s.settings.home = 'Düsseldorf-Öhringen (Süd)';
  T.applyStandardWeek(s, '2027-01-01', '2027-01-31');
  // viele Zusatzfahrten -> mehrere Seiten
  for (let d = 1; d <= 31; d++) {
    const date = '2027-01-' + String(d).padStart(2, '0');
    T.addTrip(s, { date, type: 'arrive', today: '2027-02-01', note: 'Notiz mit „Anführungszeichen“ und € ' + d });
    T.addTrip(s, { date, type: 'return', today: '2027-02-01' });
  }
  T.confirmAllUntil(s, '2027-01', '2027-02-01');
  const bytes = P.monthPdf(s, T.monthSummary(s, '2027-01'));
  const str = Buffer.from(bytes).toString('latin1');
  assert.ok(str.startsWith('%PDF-1.4'));
  assert.ok(str.trimEnd().endsWith('%%EOF'));
  assert.ok(/\/Count [2-9]/.test(str), 'mehrseitig');
  // xref-Offsets prüfen
  const xref = Number(str.match(/startxref\n(\d+)/)[1]);
  assert.equal(str.slice(xref, xref + 4), 'xref');
  const offs = str.slice(xref).split('\n').slice(3).filter(l => / n $/.test(l)).map(l => Number(l.slice(0, 10)));
  offs.forEach((o, i) => assert.ok(str.slice(o).startsWith((i + 1) + ' 0 obj'), 'Objekt ' + (i + 1)));
  assert.ok(str.includes('D\xfcsseldorf'));
});
