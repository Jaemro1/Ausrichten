// PDF-Export (Ausrichtprotokoll) ohne Druckdialog.
//
// Die Seiten werden auf ein Canvas gesetzt (volle Unicode-Unterstützung: −, Δ, ⊘, Ø …) und als JPEG in ein
// minimales PDF gepackt. Gespeichert wird über die downloads-Fähigkeit der Claude-Seite; als eigenständige
// Datei (file://, eigener Server) über einen normalen Browser-Download.

import { toast } from './dom.js';

const PW = 595.28, PH = 841.89;   // A4 in pt
const M = 40;                     // Rand
const K = 3;                      // Pixel je pt (~216 dpi)
const FONT = 'Inter, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const C = {
  ink: '#111827', muted: '#5b6573', line: '#d5dce4', head: '#eef2f6', accent: '#e36f00',
  fit: '#0e7490', good: '#15803d', bad: '#b91c1c', warnBg: '#fff7ed', warnLine: '#f59e0b',
};

// ---------------------------------------------------------------------------
// Seiten-Layout auf Canvas
class Doc {
  constructor(title, date) {
    this.title = title;
    this.date = date;
    this.pages = [];
    this.newPage();
  }
  get W() { return PW - 2 * M; }
  newPage() {
    const c = document.createElement('canvas');
    c.width = Math.round(PW * K); c.height = Math.round(PH * K);
    const x = c.getContext('2d');
    x.scale(K, K);
    x.fillStyle = '#fff'; x.fillRect(0, 0, PW, PH);
    x.textBaseline = 'alphabetic';
    this.pages.push(c);
    this.ctx = x;
    this.y = M;
  }
  room() { return PH - M - 18 - this.y; }
  ensure(h) { if (h > this.room() && this.y > M + 1) this.newPage(); }
  font(size, weight = 400, style = '') { this.ctx.font = `${style} ${weight} ${size}px ${FONT}`; }
  width(t) { return this.ctx.measureText(t).width; }
  wrap(text, maxW, size, weight = 400, style = '') {
    this.font(size, weight, style);
    const out = [];
    for (const para of String(text ?? '').split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const t = line ? line + ' ' + word : word;
        if (this.width(t) <= maxW || !line) line = t;
        else { out.push(line); line = word; }
      }
      out.push(line);
    }
    return out;
  }
  text(t, x, y, { size = 10, weight = 400, color = C.ink, align = 'left', style = '' } = {}) {
    this.font(size, weight, style);
    this.ctx.fillStyle = color;
    this.ctx.textAlign = align;
    this.ctx.fillText(t, x, y);
    this.ctx.textAlign = 'left';
  }
  rect(x, y, w, h, { fill, stroke, r = 0, lw = 0.8 } = {}) {
    const c = this.ctx;
    c.beginPath();
    if (r && c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
  }
  hline(y, color = C.line, lw = 0.8) {
    const c = this.ctx;
    c.beginPath(); c.moveTo(M, y); c.lineTo(PW - M, y); c.strokeStyle = color; c.lineWidth = lw; c.stroke();
  }

  // --- Bausteine
  header(meta) {
    this.text('Ausrichtprotokoll', M, this.y + 9, { size: 9, weight: 600, color: C.accent });
    this.y += 14;
    for (const l of this.wrap(this.title, this.W, 20, 700)) { this.text(l, M, this.y + 18, { size: 20, weight: 700 }); this.y += 24; }
    this.y += 4;
    const rows = [['Auftrag', meta.auftrag], ['Bauteil', meta.bauteil], ['Maschine', meta.maschine], ['Werker', meta.werker], ['Datum', this.date]]
      .filter((r) => r[1]);
    const colW = this.W / 2;
    rows.forEach((r, i) => {
      const x = M + (i % 2) * colW;
      if (i % 2 === 0 && i) this.y += 15;
      this.text(r[0], x, this.y + 10, { size: 8.5, color: C.muted });
      this.text(String(r[1]), x + 52, this.y + 10, { size: 10, weight: 600 });
    });
    this.y += 18;
    if (meta.notiz) {
      const ls = this.wrap(meta.notiz, this.W - 52, 9.5);
      this.text('Notiz', M, this.y + 10, { size: 8.5, color: C.muted });
      ls.forEach((l) => { this.text(l, M + 52, this.y + 10, { size: 9.5 }); this.y += 13; });
      this.y += 4;
    }
    this.hline(this.y + 2, C.ink, 1.2);
    this.y += 16;
  }
  section(title, keep = 60) {
    this.ensure(28 + keep);
    this.text(title, M, this.y + 12, { size: 12.5, weight: 700 });
    this.y += 18;
    this.hline(this.y, C.line);
    this.y += 10;
  }
  kpis(list) {
    if (!list.length) return;
    const per = Math.min(3, list.length), gap = 8;
    const w = (this.W - gap * (per - 1)) / per;
    for (let i = 0; i < list.length; i += per) {
      const row = list.slice(i, i + per);
      const lay = row.map((k) => ({
        k,
        v: this.wrap(k.v, w - 16, 13, 700),
        s: k.s ? this.wrap(k.s, w - 16, 8) : [],
      }));
      const h = Math.max(...lay.map((l) => 26 + l.v.length * 16 + l.s.length * 10.5)) + 4;
      this.ensure(h + gap);
      lay.forEach((l, j) => {
        const x = M + j * (w + gap);
        this.rect(x, this.y, w, h, { fill: '#f7f9fb', stroke: C.line, r: 6 });
        this.text(l.k.l.toUpperCase(), x + 8, this.y + 14, { size: 7.5, weight: 600, color: C.muted });
        let yy = this.y + 30;
        l.v.forEach((t) => { this.text(t, x + 8, yy, { size: 13, weight: 700, color: l.k.accent ? C.accent : C.ink }); yy += 16; });
        l.s.forEach((t) => { this.text(t, x + 8, yy, { size: 8, color: C.muted }); yy += 10.5; });
      });
      this.y += h + gap;
    }
    this.y += 6;
  }
  steps(steps) {
    let n = 0;
    for (const st of steps) {
      const x0 = M + 24, w = this.W - 24;
      const title = this.wrap(String(st.title).replace(/^\s*\d+\.\s*/, ''), w, 10.5, 700);
      const big = st.big ? this.wrap(st.big, w, 12, 700) : [];
      const lines = (st.lines || []).flatMap((l) => this.wrap(txt(l), w, 9.5));
      const items = (st.items || []).map((it) => ({ up: it.up, ls: this.wrap(txt(it.text), w - 12, 9.5) }));
      const warn = st.warn ? this.wrap(txt(st.warn), w - 16, 9) : [];
      const tip = st.tip ? this.wrap(txt(st.tip), w, 8.5, 400, 'italic') : [];
      const h = title.length * 14 + big.length * 16 + lines.length * 12.5 + items.reduce((a, i) => a + i.ls.length * 12.5, 0)
        + (warn.length ? warn.length * 12 + 10 : 0) + tip.length * 11 + 10;
      this.ensure(Math.min(h, PH - 2 * M - 30));
      if (!st.note) {
        n++;
        const c = this.ctx;
        c.beginPath(); c.arc(M + 9, this.y + 7, 9, 0, Math.PI * 2); c.fillStyle = C.ink; c.fill();
        this.text(String(n), M + 9, this.y + 10.5, { size: 9.5, weight: 700, color: '#fff', align: 'center' });
      } else {
        this.text('i', M + 9, this.y + 10.5, { size: 11, weight: 700, color: C.muted, align: 'center' });
      }
      let y = this.y;
      title.forEach((t) => { this.text(t, x0, y + 11, { size: 10.5, weight: 700 }); y += 14; });
      big.forEach((t) => { this.text(t, x0, y + 13, { size: 12, weight: 700, color: C.accent }); y += 16; });
      lines.forEach((t) => { this.text(t, x0, y + 10, { size: 9.5 }); y += 12.5; });
      items.forEach((it) => {
        const col = it.up === true ? C.accent : it.up === false ? C.bad : C.ink;
        this.text('•', x0 + 2, y + 10, { size: 9.5, weight: 700, color: col });
        it.ls.forEach((t) => { this.text(t, x0 + 12, y + 10, { size: 9.5, color: col }); y += 12.5; });
      });
      if (warn.length) {
        const hh = warn.length * 12 + 6;
        this.rect(x0, y + 2, w, hh, { fill: C.warnBg, stroke: C.warnLine, r: 4 });
        warn.forEach((t, i) => this.text(t, x0 + 8, y + 13 + i * 12, { size: 9 }));
        y += hh + 4;
      }
      tip.forEach((t) => { this.text(t, x0, y + 10, { size: 8.5, color: C.muted, style: 'italic' }); y += 11; });
      this.y = y + 10;
    }
  }
  table(head, rows) {
    if (!rows.length) return;
    let size = 8.5;
    const pad = 6;
    const measure = () => {
      this.font(size, 600);
      const w = head.map((t) => this.width(t) + 2 * pad);
      this.font(size, 400);
      rows.forEach((r) => r.cells.forEach((t, i) => { w[i] = Math.max(w[i] || 0, this.width(t) + 2 * pad); }));
      return w;
    };
    let w = measure();
    while (w.reduce((a, b) => a + b, 0) > this.W && size > 6) { size -= 0.5; w = measure(); }
    const extra = Math.max(0, this.W - w.reduce((a, b) => a + b, 0));
    const tot = w.reduce((a, b) => a + b, 0);
    w = w.map((x) => x + (extra * x) / tot);
    const rh = size * 2 + 2;
    const drawHead = () => {
      this.rect(M, this.y, this.W, rh, { fill: C.head });
      let x = M;
      head.forEach((t, i) => { this.text(t, x + pad, this.y + rh / 2 + size * 0.36, { size, weight: 600, color: C.muted }); x += w[i]; });
      this.y += rh;
    };
    this.ensure(rh * 3);
    drawHead();
    rows.forEach((r) => {
      if (rh > this.room()) { this.newPage(); drawHead(); }
      let x = M;
      r.cells.forEach((t, i) => {
        const color = r.muted ? C.muted : r.goodCol === i ? C.good : /n\.i\.O\./.test(t) ? C.bad : /^i\.O\.$/.test(t) ? C.good : C.ink;
        this.text(t, x + pad, this.y + rh / 2 + size * 0.36, { size, weight: i === 0 ? 600 : 400, color });
        x += w[i];
      });
      this.y += rh;
      this.hline(this.y, C.line, 0.6);
    });
    this.y += 12;
  }
  figure(img, natW, natH, caption, maxH = 330) {
    let w = this.W, h = (w * natH) / natW;
    if (h > maxH) { h = maxH; w = (h * natW) / natH; }
    this.ensure(h + (caption ? 16 : 0) + 6);
    const x = M + (this.W - w) / 2;
    this.ctx.drawImage(img, x, this.y, w, h);
    this.y += h + 4;
    if (caption) { this.text(caption, PW / 2, this.y + 9, { size: 8.5, color: C.muted, align: 'center' }); this.y += 16; }
    this.y += 6;
  }
  /** Bilder setzen; half: true = zwei nebeneinander */
  figures(list) {
    for (let i = 0; i < list.length; i++) {
      const f = list[i], g = list[i + 1];
      if (f.half && g && g.half) {
        const gap = 14, w = (this.W - gap) / 2;
        const hA = Math.min(f.maxH || 300, (w * f.h) / f.w), hB = Math.min(g.maxH || 300, (w * g.h) / g.w);
        const capA = this.wrap(f.title || '', w, 8.5), capB = this.wrap(g.title || '', w, 8.5);
        const hh = Math.max(hA, hB) + Math.max(capA.length, capB.length) * 11 + 14;
        this.ensure(hh);
        [[f, hA, capA, M], [g, hB, capB, M + w + gap]].forEach(([it, hgt, cap, x]) => {
          const ww = Math.min(w, (hgt * it.w) / it.h);
          this.ctx.drawImage(it.img, x + (w - ww) / 2, this.y, ww, hgt);
          cap.forEach((t, k) => this.text(t, x + w / 2, this.y + Math.max(hA, hB) + 12 + k * 11, { size: 8.5, color: C.muted, align: 'center' }));
        });
        this.y += hh;
        i++;
      } else this.figure(f.img, f.w, f.h, f.title, f.maxH);
    }
  }
  figHeight(f) {
    const w = f.half ? (this.W - 14) / 2 : this.W;
    return Math.min(f.maxH || 330, (w * f.h) / f.w) + 22;
  }

  footers() {
    const n = this.pages.length;
    this.pages.forEach((c, i) => {
      const x = c.getContext('2d');
      x.save();
      x.setTransform(K, 0, 0, K, 0, 0);
      x.font = `400 7.5px ${FONT}`;
      x.fillStyle = C.muted;
      x.fillText(`Ausrichten · ${this.title} · ${this.date}`, M, PH - M + 14);
      x.textAlign = 'right';
      x.fillText(`Seite ${i + 1} / ${n}`, PW - M, PH - M + 14);
      x.restore();
    });
  }
}

const txt = (v) => (typeof v === 'string' ? v : v && v.textContent != null ? v.textContent : String(v ?? ''));

// ---------------------------------------------------------------------------
// DOM-Inhalte einsammeln

/** Kennzahlen aus einer .kpis-Box */
export function readKpis(box) {
  const num = (el) => (el ? el.firstChild?.textContent || el.textContent : '').replace(/\s*mm\s*$/, '').trim();
  return [...box.querySelectorAll('.kpi')].map((k) => {
    const v = k.querySelector('.kpi-v');
    const ba = v && v.querySelector('.ba');
    const sub = k.querySelector('.kpi-s')?.textContent || '';
    if (ba) {
      const tol = ba.querySelector('.tol');
      return {
        l: k.querySelector('.kpi-l')?.textContent || '',
        v: `${num(ba.querySelector('.ba-before'))} → ${num(ba.querySelector('.ba-after'))} mm` + (tol ? ` (${tol.textContent})` : ''),
        s: 'jetzt gemessen → nach dem Ausrichten' + (sub ? ' · ' + sub : ''),
        accent: false,
      };
    }
    // mehrere Teilwerte (z. B. Backen „0°: 0,368“ „90°: 0,013“) stehen am Bildschirm untereinander – im PDF mit · trennen
    const parts = v ? [...v.querySelectorAll('.nw')].map((x) => x.textContent.trim()).filter(Boolean) : [];
    return { l: k.querySelector('.kpi-l')?.textContent || '', v: parts.length > 1 ? parts.join('  ·  ') : v?.textContent || '', s: sub, accent: k.classList.contains('accent') };
  });
}

/** Tabelle (DOM) → { head, rows } */
export function readTable(table) {
  if (!table) return null;
  const head = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
  const rows = [...table.querySelectorAll('tbody tr')].map((tr) => {
    const tds = [...tr.children];
    return { cells: tds.map((td) => td.textContent.trim()), muted: tr.classList.contains('muted'), goodCol: tds.findIndex((td) => td.classList.contains('good')) };
  });
  return { head, rows };
}

const STYLE_PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin',
  'stroke-opacity', 'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'display', 'visibility'];

/**
 * SVG-Diagramm (mit den CSS-Klassen der App) in ein Bild mit fest eingetragenen Farben umwandeln.
 * Muss aufgerufen werden, während das gewünschte Farbschema aktiv ist.
 */
export async function svgToImage(svg) {
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:640px;pointer-events:none;';
  holder.appendChild(svg);
  document.body.appendChild(holder);
  try {
    const vb = svg.viewBox && svg.viewBox.baseVal;
    const w = vb && vb.width ? vb.width : svg.clientWidth || 400;
    const h = vb && vb.height ? vb.height : svg.clientHeight || 300;
    const clone = svg.cloneNode(true);
    const src = [svg, ...svg.querySelectorAll('*')];
    const dst = [clone, ...clone.querySelectorAll('*')];
    src.forEach((el, i) => {
      const cs = getComputedStyle(el);
      const d = dst[i];
      d.removeAttribute('class');
      d.setAttribute('style', STYLE_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';'));
    });
    clone.querySelectorAll('title').forEach((t) => t.remove());
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(w));
    clone.setAttribute('height', String(h));
    const xml = new XMLSerializer().serializeToString(clone);
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
    await img.decode();
    return { img, w, h };
  } finally {
    holder.remove();
  }
}

export async function dataUrlToImage(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return { img, w: img.naturalWidth, h: img.naturalHeight };
}

// ---------------------------------------------------------------------------
// PDF-Datei aus JPEG-Seiten
async function pagesToPdf(canvases) {
  const enc = new TextEncoder();
  const parts = [];
  let len = 0;
  const offs = [];
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };
  const jpgs = [];
  for (const c of canvases) {
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
    jpgs.push({ data: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height });
  }
  const n = jpgs.length;
  // 1 Catalog, 2 Pages, je Seite: Page, Inhalt, Bild
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  const kids = jpgs.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  obj(2, () => push(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>`));
  jpgs.forEach((j, i) => {
    const p = 3 + i * 3;
    const content = `q ${PW.toFixed(2)} 0 0 ${PH.toFixed(2)} 0 0 cm /Im0 Do Q`;
    obj(p, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW.toFixed(2)} ${PH.toFixed(2)}] /Resources << /XObject << /Im0 ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`));
    obj(p + 1, () => { push(`<< /Length ${content.length} >>\nstream\n`); push(content); push('\nendstream'); });
    obj(p + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${j.w} /Height ${j.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.data.length} >>\nstream\n`);
      push(j.data);
      push('\nendstream');
    });
  });
  const total = 3 + n * 3;
  const xref = len;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) x += `${String(offs[i]).padStart(10, '0')} 00000 n \n`;
  push(x);
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info << /Producer (Ausrichten) /Title (Ausrichtprotokoll) >> >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

// ---------------------------------------------------------------------------
// Speichern
let dlPromise = null;
/** Früh aufrufen, damit die downloads-Fähigkeit beim Klick schon bereitsteht. */
export function warmUpDownloads() {
  if (!dlPromise && typeof window !== 'undefined' && window.claude && typeof window.claude.use === 'function') {
    dlPromise = Promise.resolve(window.claude.use('downloads')).catch(() => null);
  }
  return dlPromise;
}

async function saveBlob(filename, blob) {
  const p = warmUpDownloads();
  if (p) {
    const dl = await Promise.race([p, new Promise((r) => setTimeout(() => r(null), 10000))]);
    if (!dl) throw Object.assign(new Error('unavailable'), { code: 'unavailable' });
    await dl.save({ filename, data: blob });
    return;
  }
  // eigenständige Datei: normaler Browser-Download
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
}

const slug = (s) => String(s || '')
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 40);

/**
 * @param {object} o
 *   title, meta, kind ('Rundlauf' …)
 *   kpis: [{l,v,s,accent}]
 *   steps: Anweisungsschritte
 *   tables: [{ title, head, rows }]
 *   figures: async () => [Funktion|Bild]; je Funktion → { title, img, w, h, maxH, half } oder Liste; Fehler einzelner
 *            Grafiken werden übersprungen. Wird bei hellem Farbschema aufgerufen.
 *   afterFigures: () => void – nach dem Zurückschalten des Farbschemas (z. B. 3D neu zeichnen)
 */
export async function exportPdf(o) {
  toast('PDF wird erstellt …', 6000);
  const now = new Date();
  const date = now.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
  const root = document.documentElement;
  const prevTheme = root.dataset.theme;
  let figs = [];
  try {
    root.dataset.theme = 'light';
    for (const make of (await o.figures?.()) || []) {
      try {
        const f = typeof make === 'function' ? await make() : make;
        if (Array.isArray(f)) figs.push(...f.filter(Boolean)); else if (f) figs.push(f);
      } catch (e) { console.error('PDF-Grafik', e); }
    }
  } catch (e) {
    console.error(e);
  } finally {
    root.dataset.theme = prevTheme;
    try { o.afterFigures?.(); } catch (e) { console.error(e); }
  }

  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const d = new Doc(o.title, date);
    d.header(o.meta || {});
    if (o.kpis && o.kpis.length) { d.section('Ergebnis'); d.kpis(o.kpis); }
    if (o.steps && o.steps.length) { d.section('Was ist zu tun?'); d.steps(o.steps); }
    for (const t of o.tables || []) { if (t && t.rows.length) { d.section(t.title); d.table(t.head, t.rows); } }
    if (figs.length) {
      d.section('Grafik', d.figHeight(figs[0]));
      d.figures(figs);
    }
    d.footers();
    const blob = await pagesToPdf(d.pages);
    const name = `Ausrichtprotokoll_${slug(o.kind || o.title)}${o.meta?.bauteil ? '_' + slug(o.meta.bauteil) : ''}_${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.pdf`;
    await saveBlob(name, blob);
    toast('PDF gespeichert');
  } catch (e) {
    const code = e && e.code;
    if (code === 'declined') toast('PDF-Export abgebrochen');
    else if (code === 'rate_limited') toast('Bitte kurz warten und erneut versuchen');
    else if (code === 'host_unavailable') toast('Diese App kann hier keine Dateien speichern – bitte im Browser öffnen.', 4500);
    else if (code === 'unavailable' || code === 'not_granted' || code === 'capability_disabled') toast('PDF-Export ist in dieser Ansicht nicht verfügbar.', 4000);
    else { console.error(e); toast('PDF konnte nicht erstellt werden.', 3500); }
  }
}
