// 2D-Diagramme als SVG: Polardiagramm, Abwicklung, Achsverlauf, Achsspur (Draufsicht), Planlauf-Schnitt.
import { s } from '../ui/dom.js';
import { DEG } from '../core/math.js';
import { mm, deg, fmtNum } from '../core/format.js';
import { screenDir, vecToScreen } from './orient.js';

/** "schöne" Rasterweite */
export function niceStep(x) {
  if (!(x > 0)) return 0.01;
  const p = 10 ** Math.floor(Math.log10(x));
  const f = x / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}

const pathOf = (pts, close = false) =>
  pts.length ? 'M' + pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join('L') + (close ? 'Z' : '') : '';

/** Klick-/Tippfläche für einen Messpunkt (aktiv = Punkt, ausgeblendet = graues X) */
function pointMark(x, y, off, onToggle, phi, r = 4) {
  const g = s('g', { class: 'pt' + (off ? ' pt-off' : '') + (onToggle ? ' pt-click' : '') });
  if (onToggle) {
    g.appendChild(s('circle', { cx: x, cy: y, r: 13, class: 'pt-hit' }));
    g.addEventListener('click', (e) => { e.stopPropagation(); onToggle(phi); });
    g.appendChild(s('title', {}, off ? 'Antippen: wieder berücksichtigen' : 'Antippen: Messpunkt ausblenden'));
  }
  if (off) {
    const d = r + 1;
    g.appendChild(s('path', { d: `M${x - d},${y - d}L${x + d},${y + d}M${x + d},${y - d}L${x - d},${y + d}`, class: 'off-x' }));
  } else g.appendChild(s('circle', { cx: x, cy: y, r, class: 'meas-dot' }));
  return g;
}

function arrow(x1, y1, x2, y2, cls) {
  const a = Math.atan2(y2 - y1, x2 - x1), L = 9;
  return s('g', { class: cls },
    s('line', { x1, y1, x2, y2 }),
    s('path', { d: `M${x2},${y2}L${x2 - L * Math.cos(a - 0.45)},${y2 - L * Math.sin(a - 0.45)}L${x2 - L * Math.cos(a + 0.45)},${y2 - L * Math.sin(a + 0.45)}Z` }),
  );
}

/**
 * Polardiagramm
 * o: { points:[{phi,v}], fitted(phi)?, after:[{phi,v}]?, high, low?, jaws? (Ergebnis computeJaws), excluded?, onToggle?(phi), title, kind:'runout'|'face' }
 */
export function polarChart(o) {
  const W = 400, C = W / 2, R0 = 96;
  const svg = s('svg', { viewBox: `0 0 ${W} ${W}`, class: 'chart polar' });
  const vs = o.points.map((p) => p.v);
  if (!vs.length) return svg;
  const mean = vs.reduce((a, b) => a + b, 0) / vs.length;
  const c0 = o.c ?? mean;
  const devs = vs.map((v) => v - c0).concat(o.after ? o.after.map((p) => p.v - (o.cAfter ?? c0)) : []);
  if (o.fitted) for (let a = 0; a < 360; a += 15) devs.push(o.fitted(a) - c0);
  const maxDev = Math.max(1e-4, ...devs.map(Math.abs));
  const k = (R0 * 0.55) / maxDev; // px pro mm (Überhöhung)
  const step = niceStep(maxDev / 2);
  const P = (phi, r) => { const d = screenDir(phi); return { x: C + d.x * r, y: C + d.y * r }; };
  const outer = R0 * 1.55;

  // Raster
  const g = s('g', { class: 'grid' });
  for (let i = -3; i <= 3; i++) {
    const r = R0 + i * step * k;
    if (r > 8 && r < outer + 4) g.appendChild(s('circle', { cx: C, cy: C, r, class: i === 0 ? 'base' : '' }));
  }
  for (let a = 0; a < 360; a += 30) {
    const p1 = P(a, 14), p2 = P(a, outer + 4), pl = P(a, outer + 31);
    g.appendChild(s('line', { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }));
    g.appendChild(s('text', { x: pl.x, y: pl.y + 4, class: 'lbl' }, `${a}°`));
  }
  svg.appendChild(g);

  if (o.fitted) {
    const pts = [];
    for (let a = 0; a <= 360; a += 4) pts.push(P(a, R0 + k * (o.fitted(a) - c0)));
    svg.appendChild(s('path', { d: pathOf(pts, true), class: 'fit' }));
  }
  if (o.after && o.after.length) {
    const cA = o.cAfter ?? c0;
    const sorted = [...o.after].sort((a, b) => a.phi - b.phi);
    svg.appendChild(s('path', { d: pathOf(sorted.map((p) => P(p.phi, R0 + k * (p.v - cA))), sorted.length > 2), class: 'after' }));
  }
  const sorted = [...o.points].sort((a, b) => a.phi - b.phi);
  svg.appendChild(s('path', { d: pathOf(sorted.map((p) => P(p.phi, R0 + k * (p.v - c0))), sorted.length > 2), class: 'meas' }));
  for (const p of sorted) {
    const q = P(p.phi, R0 + k * (p.v - c0));
    svg.appendChild(pointMark(q.x, q.y, false, o.onToggle, p.phi));
  }
  for (const p of o.excluded || []) {
    const r = Math.min(outer, Math.max(16, R0 + k * (p.v - c0)));
    const q = P(p.phi, r);
    svg.appendChild(pointMark(q.x, q.y, true, o.onToggle, p.phi));
  }
  if (Number.isFinite(o.high)) {
    const a = P(o.high, 10), b = P(o.high, outer);
    svg.appendChild(s('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'hiline' }));
    const t = P(o.high, R0 * 0.42);
    svg.appendChild(s('text', { x: t.x, y: t.y + 4, class: 'hi-lbl halo' }, 'HOCH'));
  }
  if (o.jaws) {
    // 4 Backen am Umfang; zustellen = grüner Pfeil zur Mitte, lösen = rot
    for (const j of o.jaws.jaws) {
      const d = screenDir(j.angle);
      const cxj = C + d.x * (outer + 6), cyj = C + d.y * (outer + 6);
      const rot = (Math.atan2(d.y, d.x) * 180) / Math.PI;
      svg.appendChild(s('rect', { x: -7, y: -11, width: 14, height: 22, rx: 2, transform: `translate(${cxj.toFixed(1)},${cyj.toFixed(1)}) rotate(${rot.toFixed(1)})`, class: 'jaw ' + j.action }));
      if (j.action === 'push') {
        const from = P(j.angle, outer - 6), to = P(j.angle, outer - 40);
        svg.appendChild(arrow(from.x, from.y, to.x, to.y, 'push-arrow'));
      }
      if (j.action !== 'none') {
        const t = P(j.angle + (o.jawLabelShift ?? 9), outer - 22);
        svg.appendChild(s('text', { x: t.x, y: t.y + 4, class: j.action === 'push' ? 'push-lbl halo' : 'rel-lbl halo' }, `${j.action === 'push' ? '' : 'lösen '}${mm(j.amount)}`));
      }
    }
  }
  svg.appendChild(s('circle', { cx: C, cy: C, r: 3, class: 'center' }));
  svg.appendChild(s('text', { x: 8, y: W - 8, class: 'scale-lbl' }, `Raster ${mm(step, { decimals: 3, trim: true })} mm`));
  return svg;
}

/** Abwicklung: Winkel über X, Messwert über Y */
export function unrolledChart(o) {
  const W = 520, H = 220, L = 54, Rm = 14, T = 16, B = 34;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart unrolled' });
  const all = o.points.map((p) => p.v).concat(o.after ? o.after.map((p) => p.v) : []);
  if (!all.length) return svg;
  let lo = Math.min(...all), hi = Math.max(...all);
  if (o.fitted) for (let a = 0; a <= 360; a += 10) { lo = Math.min(lo, o.fitted(a)); hi = Math.max(hi, o.fitted(a)); }
  const pad = Math.max((hi - lo) * 0.12, 0.002);
  lo -= pad; hi += pad;
  const X = (a) => L + (a / 360) * (W - L - Rm);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const g = s('g', { class: 'grid' });
  const st = niceStep((hi - lo) / 5);
  for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) {
    g.appendChild(s('line', { x1: L, x2: W - Rm, y1: Y(v), y2: Y(v) }));
    g.appendChild(s('text', { x: L - 6, y: Y(v) + 4, class: 'lbl end' }, fmtNum(v, Math.max(0, -Math.floor(Math.log10(st)) ), {})));
  }
  for (let a = 0; a <= 360; a += 45) {
    g.appendChild(s('line', { x1: X(a), x2: X(a), y1: T, y2: H - B }));
    g.appendChild(s('text', { x: X(a), y: H - B + 16, class: 'lbl' }, `${a}°`));
  }
  svg.appendChild(g);
  if (o.fitted) {
    const pts = [];
    for (let a = 0; a <= 360; a += 3) pts.push({ x: X(a), y: Y(o.fitted(a)) });
    svg.appendChild(s('path', { d: pathOf(pts), class: 'fit' }));
  }
  const sorted = [...o.points].sort((a, b) => a.phi - b.phi);
  svg.appendChild(s('path', { d: pathOf(sorted.map((p) => ({ x: X(p.phi), y: Y(p.v) }))), class: 'meas thin' }));
  for (const p of sorted) svg.appendChild(pointMark(X(p.phi), Y(p.v), false, o.onToggle, p.phi, 3.6));
  for (const p of o.excluded || []) {
    const y = Math.min(H - B, Math.max(T, Y(p.v)));
    svg.appendChild(pointMark(X(p.phi), y, true, o.onToggle, p.phi, 3.6));
  }
  if (o.after) {
    const sa = [...o.after].sort((a, b) => a.phi - b.phi);
    svg.appendChild(s('path', { d: pathOf(sa.map((p) => ({ x: X(p.phi), y: Y(p.v) }))), class: 'after' }));
    for (const p of sa) svg.appendChild(s('circle', { cx: X(p.phi), cy: Y(p.v), r: 3, class: 'after-dot' }));
  }
  if (Number.isFinite(o.high)) svg.appendChild(s('line', { x1: X(o.high), x2: X(o.high), y1: T, y2: H - B, class: 'hiline' }));
  svg.appendChild(s('text', { x: L, y: H - 4, class: 'scale-lbl' }, `Messwert [mm] über Winkel`));
  return svg;
}

/**
 * Achsverlauf für mehrere Ebenen: Seitenansicht in zwei Schnittrichtungen.
 * o: { planes:[{z, d, axisAt, residual, name}], s, t, zTop, dirAngle }
 */
export function axisCharts(o) {
  const wrap = document.createElement('div');
  wrap.className = 'axis-charts';
  const dirs = [o.dirAngle ?? 0, (o.dirAngle ?? 0) + 90];
  for (const dA of dirs) wrap.appendChild(axisSide(o, dA));
  wrap.appendChild(axisTop(o));
  return wrap;
}

function axisSide(o, dirA) {
  const W = 260, H = 340, L = 44, Rm = 14, T = 26, B = 40;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart axis-side' });
  const ux = Math.cos(dirA * DEG), uy = Math.sin(dirA * DEG);
  const comp = (v) => v.x * ux + v.y * uy;
  const planes = o.planes.filter((p) => p.valid);
  const zmax = Math.max(o.zTop, ...planes.map((p) => p.z), 1) * 1.08;
  const vals = planes.flatMap((p) => [comp(p.d), comp(p.axisAt), comp(p.residual)]).concat([comp(o.s), comp({ x: o.s.x + o.t.x * zmax, y: o.s.y + o.t.y * zmax })]);
  const m = Math.max(1e-3, ...vals.map(Math.abs)) * 1.15;
  const cx = L + (W - L - Rm) / 2;
  const X = (v) => cx + (v / m) * ((W - L - Rm) / 2);
  const Y = (z) => H - B - (z / zmax) * (H - T - B);
  const g = s('g', { class: 'grid' });
  const st = niceStep(m / 2);
  for (let v = -Math.floor(m / st) * st; v <= m + 1e-12; v += st) {
    g.appendChild(s('line', { x1: X(v), x2: X(v), y1: T, y2: H - B }));
    g.appendChild(s('text', { x: X(v), y: H - B + 14, class: 'lbl' }, fmtNum(v, Math.max(0, -Math.floor(Math.log10(st))))));
  }
  const zst = niceStep(zmax / 5);
  // zAlign: z-Wert, an dem die angezeigte Skala 0 ist (z. B. Z 0 an der Rohr-Oberkante) – Striche dann bei runden Anzeige-Werten
  const z0 = Number.isFinite(o.zAlign) ? o.zAlign - Math.floor(o.zAlign / zst + 1e-9) * zst : 0;
  for (let z = z0; z <= zmax + 1e-9; z += zst) {
    g.appendChild(s('line', { x1: L, x2: W - Rm, y1: Y(z), y2: Y(z) }));
    g.appendChild(s('text', { x: L - 5, y: Y(z) + 4, class: 'lbl end' }, o.zFmt ? o.zFmt(z) : fmtNum(z, 0)));
  }
  svg.appendChild(g);
  // Tischachse
  svg.appendChild(s('line', { x1: X(0), x2: X(0), y1: Y(0), y2: T - 6, class: 'table-axis' }));
  // Tisch
  svg.appendChild(s('rect', { x: L, y: Y(0), width: W - L - Rm, height: 6, class: 'table-rect' }));
  // Best-Fit-Achse
  svg.appendChild(s('line', { x1: X(comp(o.s)), y1: Y(0), x2: X(comp(o.s) + comp(o.t) * zmax), y2: Y(zmax), class: 'fit' }));
  // Messpunkte Ist
  const pts = [...planes].sort((a, b) => a.z - b.z);
  svg.appendChild(s('path', { d: pathOf(pts.map((p) => ({ x: X(comp(p.d)), y: Y(p.z) }))), class: 'meas thin' }));
  for (const p of pts) {
    svg.appendChild(s('circle', { cx: X(comp(p.d)), cy: Y(p.z), r: 4, class: 'meas-dot' }));
    svg.appendChild(s('circle', { cx: X(comp(p.residual)), cy: Y(p.z), r: 3, class: 'after-dot' }));
  }
  svg.appendChild(s('text', { x: W / 2, y: 14, class: 'title' }, `Schnitt ${Math.round(((dirA % 360) + 360) % 360)}° ↔ ${Math.round(((dirA + 180) % 360 + 360) % 360)}°`));
  svg.appendChild(s('text', { x: W - Rm, y: H - 6, class: 'lbl end' }, `→ ${Math.round(((dirA % 360) + 360) % 360)}°  [mm]`));
  svg.appendChild(s('text', { x: L, y: H - 6, class: 'lbl start' }, o.zTitle || 'z [mm]'));
  return svg;
}

function axisTop(o) {
  const W = 280, C = W / 2, Rmax = 110;
  const TT = 22; // Platz für den Titel über der 90°-Beschriftung
  const svg = s('svg', { viewBox: `0 ${-TT} ${W} ${W + TT}`, class: 'chart axis-top' });
  const planes = o.planes.filter((p) => p.valid).sort((a, b) => a.z - b.z);
  const zTop = Math.max(o.zTop, 1);
  const top = { x: o.s.x + o.t.x * zTop, y: o.s.y + o.t.y * zTop };
  const m = Math.max(1e-3, ...planes.map((p) => Math.hypot(p.d.x, p.d.y)), Math.hypot(o.s.x, o.s.y), Math.hypot(top.x, top.y)) * 1.1;
  const P = (v) => { const q = vecToScreen(v.x, v.y); return { x: C + (q.x / m) * Rmax, y: C + (q.y / m) * Rmax }; };
  const g = s('g', { class: 'grid' });
  const st = niceStep(m / 3);
  for (let r = st; r <= m + 1e-12; r += st) g.appendChild(s('circle', { cx: C, cy: C, r: (r / m) * Rmax }));
  for (let a = 0; a < 360; a += 90) {
    const d = screenDir(a);
    g.appendChild(s('line', { x1: C, y1: C, x2: C + d.x * (Rmax + 6), y2: C + d.y * (Rmax + 6) }));
    g.appendChild(s('text', { x: C + d.x * (Rmax + 18), y: C + d.y * (Rmax + 18) + 4, class: 'lbl' }, `${a}°`));
  }
  svg.appendChild(g);
  const a0 = P(o.s), a1 = P(top);
  svg.appendChild(s('line', { x1: a0.x, y1: a0.y, x2: a1.x, y2: a1.y, class: 'fit' }));
  svg.appendChild(s('path', { d: pathOf(planes.map((p) => P(p.d))), class: 'meas thin' }));
  planes.forEach((p, i) => {
    const q = P(p.d);
    svg.appendChild(s('circle', { cx: q.x, cy: q.y, r: 4, class: 'meas-dot' }));
    if (planes.length <= 8 || i === 0 || i === planes.length - 1) svg.appendChild(s('text', { x: q.x + 7, y: q.y - 6, class: 'lbl start small' }, p.name.replace('Ebene ', 'E')));
  });
  svg.appendChild(s('circle', { cx: a0.x, cy: a0.y, r: 4, class: 'fit-dot' }));
  svg.appendChild(s('circle', { cx: C, cy: C, r: 3, class: 'center' }));
  svg.appendChild(s('text', { x: C, y: 14 - TT, class: 'title' }, 'Achsspur (Draufsicht)'));
  svg.appendChild(s('text', { x: 6, y: W - 6, class: 'scale-lbl' }, `Raster ${mm(st, { trim: true })} mm`));
  return svg;
}

/**
 * Planlauf-Schnitt durch die Neigungsrichtung: Bauteil, Bezugsebene, Auflagepunkte.
 * o: { g, gAbs, highAngle, partDia, partH, supports (Ergebnis), lambda }
 */
export function faceSection(o) {
  const W = 560, H = 270;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart face-section' });
  const D = o.partDia || 1000;
  const sc = (W - 140) / D;
  const Hpx = Math.min(90, Math.max(40, (o.partH || D * 0.25) * sc));
  const cx = W / 2, blockTop = H - 64;
  const ux = Math.cos(o.highAngle * DEG), uy = Math.sin(o.highAngle * DEG);
  const tiltMm = o.gAbs * D;
  const ex = tiltMm > 0 ? 46 / (tiltMm * sc) : 1; // Überhöhung der Höhen
  const hp = (mmv) => mmv * ex * sc; // Höhe mm -> px
  const plane = o.supports ? o.supports.plane : null;
  const gs = plane ? { x: plane.gx, y: plane.gy } : { x: -o.gAbs * ux, y: -o.gAbs * uy };
  const a = plane ? plane.a : 0;
  const dhAt = (x) => a + x * (gs.x * ux + gs.y * uy); // Auflage-Verstellung entlang Schnitt
  const X = (x) => cx + x * sc;
  const x1 = -D / 2, x2 = D / 2;
  // Tisch
  svg.appendChild(s('rect', { x: 16, y: blockTop + 12, width: W - 32, height: 14, class: 'table-rect' }));
  // Ist-Zustand: Unterseite liegt auf, Oberseite schief
  const ist = [
    { x: X(x1), y: blockTop }, { x: X(x2), y: blockTop },
    { x: X(x2), y: blockTop - Hpx - hp(o.gAbs * x2) }, { x: X(x1), y: blockTop - Hpx - hp(o.gAbs * x1) },
  ];
  svg.appendChild(s('path', { d: pathOf(ist, true), class: 'part' }));
  // Nach Korrektur
  const aft = [
    { x: X(x1), y: blockTop - hp(dhAt(x1)) }, { x: X(x2), y: blockTop - hp(dhAt(x2)) },
    { x: X(x2), y: blockTop - Hpx - hp(o.gAbs * x2 + dhAt(x2)) }, { x: X(x1), y: blockTop - Hpx - hp(o.gAbs * x1 + dhAt(x1)) },
  ];
  svg.appendChild(s('path', { d: pathOf(aft, true), class: 'after' }));
  // Auflagen + Unterlagen
  const used = [];
  if (o.supports) {
    for (const it of o.supports.items) {
      const px = it.x * ux + it.y * uy;
      const x = X(px);
      svg.appendChild(s('rect', { x: x - 9, y: blockTop, width: 18, height: 12, class: it.adjustable ? 'sup' : 'sup fixed' }));
      if (Math.abs(it.dh) > 1e-7) {
        const hh = hp(Math.abs(it.dh));
        svg.appendChild(s('rect', { x: x - 8, y: it.dh > 0 ? blockTop - hh : blockTop, width: 16, height: hh, class: it.dh > 0 ? 'shim' : 'shim neg' }));
      }
      const row = used.filter((u) => Math.abs(u - x) < 70).length;
      used.push(x);
      svg.appendChild(s('text', { x, y: H - 22 + row * 13, class: 'lbl small b' }, `${it.label} ${it.adjustable ? mm(it.dh, { sign: true }) : 'fest'}`));
    }
  }
  const topY = blockTop - Hpx;
  svg.appendChild(s('line', { x1: X(x1) - 12, x2: X(x2) + 12, y1: topY, y2: topY, class: 'ref-line' }));
  svg.appendChild(s('text', { x: X(x2), y: ist[2].y - 10, class: 'hi-lbl' }, `HOCH ${deg(o.highAngle)}`));
  svg.appendChild(s('text', { x: X(x1), y: ist[3].y - 10, class: 'lbl start' }, `tief ${deg((o.highAngle + 180) % 360)}`));
  svg.appendChild(s('text', { x: 16, y: 16, class: 'scale-lbl' }, `Schnitt in Neigungsrichtung · Höhen ${fmtNum(ex, 0)}-fach überhöht`));
  svg.appendChild(s('text', { x: W - 16, y: 16, class: 'push-lbl end' }, '--- nach Korrektur'));
  return svg;
}
