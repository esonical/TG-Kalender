/*
 * Minimaler PDF-Erzeuger (A4, Helvetica) ohne externe Bibliotheken – funktioniert offline.
 * Plus: Aufbau der Monatsübersicht als PDF.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./logic.js'));
  else root.TGPDF = factory(root.TG);
})(typeof self !== 'undefined' ? self : this, function (TG) {
  'use strict';

  const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
  const CP1252 = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97 };
  const BASE = { 'ä': 'a', 'ö': 'o', 'ü': 'u', 'Ä': 'A', 'Ö': 'O', 'Ü': 'U', 'é': 'e', 'è': 'e', 'à': 'a', 'ß': 'ß' };

  function encode(str) {
    let out = '';
    for (const ch of String(str)) {
      const c = ch.codePointAt(0);
      if (CP1252[ch]) out += String.fromCharCode(CP1252[ch]);
      else if (c >= 32 && c <= 255) out += ch;
      else if (ch === '\t') out += ' ';
      else out += '?';
    }
    return out;
  }
  function charWidth(ch, bold) {
    const t = bold ? W_BOLD : W_REG;
    const c = ch.charCodeAt(0);
    if (c >= 32 && c <= 126) return t[c - 32];
    if (BASE[ch] && BASE[ch] !== 'ß') return t[BASE[ch].charCodeAt(0) - 32];
    if (ch === 'ß') return bold ? 611 : 611;
    if (ch === '·') return 278;
    return 556;
  }
  function textWidth(str, size, bold) { let w = 0; for (const ch of String(str)) w += charWidth(ch, bold); return w * size / 1000; }
  function fit(str, size, bold, maxW) {
    str = String(str);
    if (textWidth(str, size, bold) <= maxW) return str;
    while (str.length > 1 && textWidth(str + '…', size, bold) > maxW) str = str.slice(0, -1);
    return str + '…';
  }
  const esc = (s) => encode(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const n = (v) => (Math.round(v * 100) / 100).toString();

  function PDFDoc() { this.pages = []; this.W = 595.28; this.H = 841.89; this.addPage(); }
  PDFDoc.prototype.addPage = function () { this.cur = []; this.pages.push(this.cur); };
  PDFDoc.prototype.text = function (x, y, str, o) {
    o = o || {}; const size = o.size || 10; const bold = !!o.bold;
    let s = o.maxW ? fit(str, size, bold, o.maxW) : String(str);
    if (o.align === 'right') x -= textWidth(s, size, bold);
    if (o.align === 'center') x -= textWidth(s, size, bold) / 2;
    const c = o.color || [0, 0, 0];
    this.cur.push('BT ' + c.map(n).join(' ') + ' rg /' + (bold ? 'F2' : 'F1') + ' ' + n(size) + ' Tf ' + n(x) + ' ' + n(this.H - y) + ' Td (' + esc(s) + ') Tj ET');
  };
  PDFDoc.prototype.line = function (x1, y1, x2, y2, w, gray) {
    this.cur.push(n(gray == null ? 0.75 : gray) + ' G ' + n(w || 0.5) + ' w ' + n(x1) + ' ' + n(this.H - y1) + ' m ' + n(x2) + ' ' + n(this.H - y2) + ' l S');
  };
  PDFDoc.prototype.rect = function (x, y, w, h, rgb) {
    this.cur.push(rgb.map(n).join(' ') + ' rg ' + n(x) + ' ' + n(this.H - y - h) + ' ' + n(w) + ' ' + n(h) + ' re f');
  };
  PDFDoc.prototype.output = function (title) {
    const objs = [];
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    objs[5] = '<< /Title (' + esc(title || 'Dokument') + ') /Producer (TG-Kalender) >>';
    const kids = [];
    let id = 6;
    for (const p of this.pages) {
      const content = p.join('\n');
      const pid = id++, cid = id++;
      objs[cid] = '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream';
      objs[pid] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + n(this.W) + ' ' + n(this.H) + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + cid + ' 0 R >>';
      kids.push(pid + ' 0 R');
    }
    objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + kids.length + ' >>';
    let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    const offs = [];
    for (let i = 1; i < objs.length; i++) { offs[i] = out.length; out += i + ' 0 obj\n' + objs[i] + '\nendobj\n'; }
    const xref = out.length;
    out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n';
    for (let i = 1; i < objs.length; i++) out += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R /Info 5 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  };

  // ---------- Monatsübersicht ----------
  function monthPdf(s, sum, opts) {
    opts = opts || {};
    const doc = new PDFDoc();
    const L = 56, R = doc.W - 56, BOTTOM = doc.H - 70;
    const grey = [0.42, 0.42, 0.45], dark = [0.1, 0.1, 0.12];
    let y = 64;
    const st = s.settings;

    function header(first) {
      doc.text(L, y, 'Trennungsgeld – Übersicht der Fahrten', { size: first ? 17 : 12, bold: true, color: dark });
      doc.text(R, y, sum.label, { size: first ? 17 : 12, bold: true, color: dark, align: 'right' });
      y += first ? 12 : 10;
      doc.line(L, y, R, y, 1, 0.2); y += 18;
    }
    function ensure(h) { if (y + h > BOTTOM) { doc.addPage(); y = 64; header(false); return true; } return false; }

    header(true);
    // Stammdaten
    const info = [
      ['Name', st.name || '–'], ['Heimatort', st.home || '–'], ['Dienstort', st.work || '–'],
      ['Einfache Entfernung', st.distanceKm ? TG.fmtNum(st.distanceKm) + ' km (aktuelle Einstellung)' : '–'],
    ];
    for (const [k, v] of info) { doc.text(L, y, k, { size: 9.5, color: grey }); doc.text(L + 120, y, v, { size: 9.5, maxW: R - L - 120 }); y += 14; }
    y += 8;

    // Zusammenfassung
    const boxes = [['Anreisen', String(sum.arrivals)], ['Heimfahrten', String(sum.returns)],
      ['Urlaubstage', String(sum.vacationDays)], ['Abwesenheit', String(sum.otherAbsenceDays)]];
    if (sum.km) boxes.push(['Strecke', TG.fmtNum(sum.km) + ' km']);
    const bw = (R - L - (boxes.length - 1) * 8) / boxes.length;
    boxes.forEach(([k, v], i) => {
      const x = L + i * (bw + 8);
      doc.rect(x, y, bw, 46, [0.95, 0.95, 0.96]);
      doc.text(x + 10, y + 17, k, { size: 8.5, color: grey, maxW: bw - 16 });
      doc.text(x + 10, y + 36, v, { size: 15, bold: true, color: dark, maxW: bw - 16 });
    });
    y += 62;

    // Tabelle
    doc.text(L, y, opts.onlyReturns ? 'Heimfahrten (bestätigt)' : 'Fahrten (bestätigt)', { size: 11.5, bold: true, color: dark }); y += 12;
    const cols = [L + 6, L + 80, L + 160, L + 330, R - 6];
    function tableHead() {
      doc.rect(L, y, R - L, 20, [0.9, 0.9, 0.92]);
      doc.text(cols[0], y + 13.5, 'Datum', { size: 9, bold: true });
      doc.text(cols[1], y + 13.5, 'Wochentag', { size: 9, bold: true });
      doc.text(cols[2], y + 13.5, 'Fahrt', { size: 9, bold: true });
      doc.text(cols[3], y + 13.5, 'Strecke', { size: 9, bold: true });
      doc.text(cols[4], y + 13.5, 'km', { size: 9, bold: true, align: 'right' });
      y += 20;
    }
    tableHead();
    const rows = sum.trips;
    if (!rows.length) { doc.text(cols[0], y + 14, 'Keine bestätigten Fahrten in diesem Monat.', { size: 9.5, color: grey }); y += 22; }
    rows.forEach((t, i) => {
      if (ensure(20)) tableHead();
      if (i % 2) doc.rect(L, y, R - L, 18, [0.975, 0.975, 0.98]);
      const r = TG.tripRoute(s, t);
      doc.text(cols[0], y + 12.5, TG.deDate(t.date), { size: 9.5 });
      doc.text(cols[1], y + 12.5, TG.WEEKDAYS[TG.weekday(t.date)], { size: 9.5 });
      doc.text(cols[2], y + 12.5, TG.TRIP[t.type].label, { size: 9.5, maxW: cols[3] - cols[2] - 8 });
      doc.text(cols[3], y + 12.5, (r.from || '–') + ' – ' + (r.to || '–'), { size: 9, color: grey, maxW: cols[4] - cols[3] - 40 });
      doc.text(cols[4], y + 12.5, t.km ? TG.fmtNum(t.km) : '–', { size: 9.5, align: 'right' });
      y += 18;
      if (t.note) { ensure(14); doc.text(cols[2], y + 6, 'Notiz: ' + t.note, { size: 8.5, color: grey, maxW: R - cols[2] - 6 }); y += 12; }
    });
    doc.line(L, y, R, y, 0.5, 0.7); y += 22;

    // Aufenthalte (inkl. Monatswechsel)
    if (sum.stays.length) {
      ensure(40);
      doc.text(L, y, 'Aufenthalte am Dienstort', { size: 11.5, bold: true, color: dark }); y += 16;
      for (const p of sum.stays) {
        ensure(14);
        const txt = TG.deDate(p.arrive.date) + ' bis ' + (p.ret ? TG.deDate(p.ret.date) : 'offen (Heimfahrt noch nicht bestätigt)') +
          (p.crossesMonth ? '   (über den Monatswechsel)' : '');
        doc.text(L + 6, y, txt, { size: 9.5 }); y += 14;
      }
      y += 8;
    }

    // Abwesenheiten
    if (sum.absences.length) {
      ensure(40);
      doc.text(L, y, 'Urlaub und Abwesenheiten', { size: 11.5, bold: true, color: dark }); y += 16;
      for (const a of sum.absences) {
        ensure(14);
        const range = a.from === a.to ? TG.deDate(a.from) : TG.deDate(a.from) + ' – ' + TG.deDate(a.to);
        doc.text(L + 6, y, range, { size: 9.5 });
        doc.text(L + 160, y, TG.ABSENCE[a.absence.kind].label + (a.absence.note ? ' (' + a.absence.note + ')' : ''), { size: 9.5, maxW: R - L - 230 });
        doc.text(R - 6, y, a.days + (a.days === 1 ? ' Tag' : ' Tage'), { size: 9.5, align: 'right' }); y += 14;
      }
      y += 8;
    }

    // Hinweise
    const notes = [];
    if (sum.unconfirmed.length) notes.push('Nicht bestätigte Fahrten (nicht in der Übersicht enthalten): ' + sum.unconfirmed.map(t => TG.deDateShort(t.date) + ' ' + TG.TRIP[t.type].short).join(', ') + '.');
    sum.hints.forEach(h => notes.push(h));
    if (notes.length) {
      ensure(40);
      doc.text(L, y, 'Hinweise', { size: 11.5, bold: true, color: dark }); y += 16;
      for (const nt of notes) {
        // einfacher Zeilenumbruch
        const words = nt.split(' '); let line = '';
        for (const w of words) {
          if (textWidth(line + ' ' + w, 9.5, false) > R - L - 12) { ensure(14); doc.text(L + 6, y, line.trim(), { size: 9.5 }); y += 13; line = ''; }
          line += ' ' + w;
        }
        ensure(14); doc.text(L + 6, y, line.trim(), { size: 9.5 }); y += 16;
      }
    }

    // Fußzeilen
    const created = new Date();
    const stamp = TG.deDate(TG.todayISO(created)) + ', ' + String(created.getHours()).padStart(2, '0') + ':' + String(created.getMinutes()).padStart(2, '0') + ' Uhr';
    const closed = sum.closed ? ' · Monat abgeschlossen am ' + TG.deDate(TG.todayISO(new Date(sum.closed.closedAt))) : '';
    doc.pages.forEach((p, i) => {
      doc.cur = p;
      doc.line(L, doc.H - 52, R, doc.H - 52, 0.5, 0.8);
      doc.text(L, doc.H - 38, 'Persönliche Abrechnungshilfe, kein amtliches Formular. Erstellt am ' + stamp + closed, { size: 7.5, color: grey, maxW: R - L - 70 });
      doc.text(R, doc.H - 38, 'Seite ' + (i + 1) + ' von ' + doc.pages.length, { size: 7.5, color: grey, align: 'right' });
    });
    return doc.output('Trennungsgeld ' + sum.label);
  }

  return { PDFDoc, monthPdf, textWidth };
});
