// Planlauf-Auswertung: ein oder mehrere Messkreise (Ringe), Best-Fit-Ebene, Korrektur über Auflagepunkte.
//
// Messmodell (Ring i mit Radius R_i, Messpunkt k):
//   sigma_i * v_ik = c_i + g · p_ik + Formfehler,    p_ik = R_i * u(phi_k)
//   sigma = +1: Messuhr von oben auf die Fläche,  -1: Messuhr von unten
//   g = Steigung der Fläche (mm/mm), zeigt zur hohen Seite.
// Eigene Konstante c_i je Ring, d.h. Ringe dürfen auf unterschiedlichen Höhen liegen (Absätze, Flansch).

import { DEG, angleOf, normAngle, fitHarmonic, leastSquares, nelderMead } from './math.js';
import { computeSupports } from './supports.js';

const range = (arr) => (arr.length ? Math.max(...arr) - Math.min(...arr) : 0);

export function ringPoints(ring) {
  const pts = [];
  ring.angles.forEach((phi, k) => {
    const v = ring.values[k];
    if (v !== null && v !== undefined && Number.isFinite(v)) pts.push({ phi, v });
  });
  return pts;
}

export function computeFace(input) {
  const rings = input.rings.map((r, idx) => {
    const sigma = r.side === 'unten' ? -1 : 1;
    const R = Number.isFinite(r.dia) && r.dia > 0 ? r.dia / 2 : null;
    const points = ringPoints(r);
    const weight = Number.isFinite(r.weight) ? Math.max(0, r.weight) : 1;
    const fit = fitHarmonic(points);
    const base = { idx, name: r.name || `Planlauf ${idx + 1}`, dia: r.dia, R, side: r.side, sigma, weight, z: r.z, points, fit };
    if (!R) return { ...base, valid: false, reason: 'Messdurchmesser fehlt' };
    if (!fit) return { ...base, valid: points.length >= 2, single: true, reason: 'zu wenige Messpunkte für Einzelauswertung' };
    const slope = { x: (sigma * fit.a) / R, y: (sigma * fit.b) / R };
    return {
      ...base,
      valid: true,
      slope,
      slopeAbs: Math.hypot(slope.x, slope.y),
      highAngle: angleOf(slope.x, slope.y),
      tirMeasured: fit.tirMeasured,
      form: fit.form,
    };
  });

  const active = rings.filter((r) => r.valid && r.weight > 0);
  if (!active.length) {
    return { ok: false, rings, message: 'Bitte Messdurchmesser und mind. 3 Messwerte an verschiedenen Winkeln eingeben.' };
  }

  // Gemeinsame Ausgleichsrechnung mit einer Konstante je Ring
  const n = active.length;
  const rows = [], ys = [], ws = [];
  active.forEach((r, i) => {
    for (const p of r.points) {
      const row = new Array(n + 2).fill(0);
      row[i] = 1;
      row[n] = r.R * Math.cos(p.phi * DEG);
      row[n + 1] = r.R * Math.sin(p.phi * DEG);
      rows.push(row);
      ys.push(r.sigma * p.v);
      ws.push(r.weight);
    }
  });
  const sol = rows.length >= n + 2 ? leastSquares(rows, ys, ws) : null;
  if (!sol) {
    return { ok: false, rings, message: 'Zu wenige bzw. ungünstig verteilte Messpunkte (mind. 3 Winkelpositionen nötig).' };
  }
  let g = { x: sol[n], y: sol[n + 1] };

  const afterFor = (r, G) =>
    r.points.map((p) => ({
      phi: p.phi,
      v: p.v - r.sigma * r.R * (G.x * Math.cos(p.phi * DEG) + G.y * Math.sin(p.phi * DEG)),
    }));

  if (input.criterion === 'minimax') {
    const Rref = Math.max(...active.map((r) => r.R));
    const obj = (G) => Math.max(...active.map((r) => r.weight * range(afterFor(r, G).map((q) => q.v))));
    const scale = Math.max(1e-3, ...active.map((r) => range(r.points.map((p) => p.v))));
    const res = nelderMead((x) => obj({ x: x[0] / Rref, y: x[1] / Rref }), [g.x * Rref, g.y * Rref], scale * 0.3);
    g = { x: res.x[0] / Rref, y: res.x[1] / Rref };
  }

  for (const r of rings) {
    if (!r.valid || !r.R) continue;
    r.after = afterFor(r, g);
    r.tirAfter = range(r.after.map((q) => q.v));
    r.tirBefore = range(r.points.map((p) => p.v));
    r.tiltPart = 2 * r.R * Math.hypot(g.x, g.y); // Planlaufanteil aus Schieflage über diesen Durchmesser
    const ci = active.indexOf(r);
    r.c = ci >= 0 ? sol[ci] : null;
  }

  const gAbs = Math.hypot(g.x, g.y);
  let supports = null;
  if (input.supports && input.supports.list && input.supports.list.length && gAbs > 0) {
    const maxR = Math.max(...active.map((r) => r.R));
    supports = computeSupports(input.supports.list, { x: -g.x, y: -g.y }, {
      mode: input.supports.mode,
      defaultRadius: input.supports.radius || Math.round(maxR * 0.85),
      pitch: input.supports.pitch,
    });
  }

  const validR = rings.filter((r) => r.valid && r.R && r.after);
  return {
    ok: true,
    criterion: input.criterion || 'lsq',
    rings,
    g,
    gAbs,
    gPerMeter: gAbs * 1000,
    highAngle: angleOf(g.x, g.y),
    lowAngle: normAngle(angleOf(g.x, g.y) + 180),
    maxTirBefore: Math.max(...validR.map((r) => r.tirBefore)),
    maxTirAfter: Math.max(...validR.map((r) => r.tirAfter)),
    supports,
    notes: [],
  };
}

/** Neigung direkt aus zwei gegenüberliegenden Messwerten bzw. mm/m-Angabe */
export function slopeFromDial({ diff, distance, angle }) {
  if (!Number.isFinite(diff) || !Number.isFinite(distance) || distance <= 0) return null;
  const mag = diff / distance; // hoch auf der Seite "angle"
  return { x: mag * Math.cos(angle * DEG), y: mag * Math.sin(angle * DEG) };
}
