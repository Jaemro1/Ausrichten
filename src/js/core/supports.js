// Auflagepunkte: aus einer gewünschten Höhenänderung der Auflageebene
//   dh(x, y) = a + gx * x + gy * y
// die Verstellung jedes Auflagepunkts berechnen.
//
// g ist die gewünschte Steigung der Auflageebene (mm/mm). Positiv in Richtung g heißt: dort anheben.
// Rundlauf: Achse neigt sich Richtung t  -> g = t   (auf der Seite, zu der sich das Bauteil neigt, anheben)
// Planlauf: Fläche ist hoch Richtung g_f -> g = -g_f (hohe Seite absenken / tiefe Seite unterlegen)

import { DEG, angleOf, normAngle } from './math.js';

export const SUPPORT_TEMPLATES = [
  { id: '3', name: '3 Punkte (120°)', make: () => ring(3) },
  { id: '4', name: '4 Punkte (90°)', make: () => ring(4) },
  { id: '6', name: '6 Punkte (60°)', make: () => ring(6) },
  { id: '8', name: '8 Punkte (45°)', make: () => ring(8) },
  { id: '2+1', name: '2 verstellbar + 1 fest', make: () => ring(3).map((p, i) => ({ ...p, adjustable: i < 2 })) },
  { id: '2+2', name: '2 verstellbar + 2 fest', make: () => ring(4).map((p, i) => ({ ...p, adjustable: i === 0 || i === 1 })) },
];

const LETTERS = 'ABCDEFGHIJKLMNOP';

function ring(n, start = 0) {
  return Array.from({ length: n }, (_, i) => ({
    label: LETTERS[i],
    angle: normAngle(start + (360 * i) / n),
    radius: null, // null -> Standardradius verwenden
    adjustable: true,
  }));
}

export function makeSupports(templateId) {
  const t = SUPPORT_TEMPLATES.find((x) => x.id === templateId) || SUPPORT_TEMPLATES[0];
  return t.make();
}

export function relabel(list) {
  return list.map((p, i) => ({ ...p, label: LETTERS[i] || `P${i + 1}` }));
}

/**
 * @param {Array<{label, angle, radius, adjustable}>} supports
 * @param {{x:number,y:number}} g gewünschte Steigung der Auflageebene
 * @param {object} opts { mode: 'shim'|'sym', defaultRadius, pitch (mm/Umdrehung) }
 */
export function computeSupports(supports, g, opts = {}) {
  const { mode = 'shim', defaultRadius = 250, pitch = null } = opts;
  const pts = supports.map((s) => {
    const R = Number.isFinite(s.radius) && s.radius > 0 ? s.radius : defaultRadius;
    return { ...s, R, x: R * Math.cos(s.angle * DEG), y: R * Math.sin(s.angle * DEG) };
  });
  const fixed = pts.filter((p) => !p.adjustable);
  const adj = pts.filter((p) => p.adjustable);
  let gx = g.x, gy = g.y, a = 0;
  let status = 'ok';
  let note = '';

  if (adj.length === 0) {
    status = 'blocked';
    note = 'Kein verstellbarer Auflagepunkt vorhanden.';
    gx = 0; gy = 0;
  } else if (fixed.length === 1) {
    a = -(gx * fixed[0].x + gy * fixed[0].y);
  } else if (fixed.length >= 2) {
    // Ebene muss durch alle festen Punkte gehen -> nur Kippen um die Verbindungslinie möglich
    const p0 = fixed[0];
    let p1 = fixed.find((p) => Math.hypot(p.x - p0.x, p.y - p0.y) > 1e-6);
    if (!p1) {
      a = -(gx * p0.x + gy * p0.y);
    } else {
      const L = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const ux = (p1.x - p0.x) / L, uy = (p1.y - p0.y) / L;
      const collinear = fixed.every((p) => Math.abs((p.x - p0.x) * uy - (p.y - p0.y) * ux) < 1e-6 * L);
      if (!collinear) {
        status = 'blocked';
        note = 'Mehr als 2 feste Punkte, die nicht auf einer Linie liegen: Kippen nicht möglich.';
        gx = 0; gy = 0; a = 0;
      } else {
        const along = gx * ux + gy * uy;
        if (Math.abs(along) > 1e-12 * Math.max(1e-9, Math.hypot(gx, gy))) {
          status = 'partial';
          note = 'Feste Punkte bilden eine Kippachse: Nur der Anteil quer zur Achse ist korrigierbar.';
        }
        gx -= along * ux;
        gy -= along * uy;
        a = -(gx * p0.x + gy * p0.y);
      }
    }
  } else {
    const raw = adj.map((p) => gx * p.x + gy * p.y);
    a = mode === 'sym' ? -raw.reduce((s, v) => s + v, 0) / raw.length : -Math.min(...raw);
  }

  const items = pts.map((p) => {
    const dh = p.adjustable ? a + gx * p.x + gy * p.y : 0;
    const v = Math.abs(dh) < 5e-7 ? 0 : dh;
    const turns = pitch && pitch > 0 ? v / pitch : null;
    return {
      label: p.label, angle: p.angle, R: p.R, x: p.x, y: p.y, adjustable: p.adjustable,
      dh: v, turns, turnDeg: turns === null ? null : turns * 360,
    };
  });

  const resid = { x: g.x - gx, y: g.y - gy };
  return {
    items,
    achieved: { x: gx, y: gy },
    residual: { ...resid, abs: Math.hypot(resid.x, resid.y) },
    plane: { a, gx, gy },
    status,
    note,
    rocking: adj.length + fixed.length > 3,
  };
}

export function slopeInfo(g) {
  const abs = Math.hypot(g.x, g.y);
  return { abs, perMeter: abs * 1000, angle: angleOf(g.x, g.y) };
}
