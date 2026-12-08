// Kombinierte Auswertung Rundlauf + Planlauf an einem starren Bauteil.
//
// Korrekturen: Schieben s (in der Auflageebene) und Kippen über die Auflagepunkte.
// Die Auflageebene erhält die Steigung gs (Höhenänderung dh = a + gs·p). Das kippt das ganze Bauteil:
//   - Achse:  Neigung ändert sich um  -gs   (Mittelpunkt in Höhe z wandert um -gs·z)
//   - Fläche: Steigung ändert sich um +gs
// Nach Korrektur erwartete Messwerte:
//   Rundlauf (Ebene i): v' = v - sigma_i * (s + gs * z_i) · u(phi)
//   Planlauf (Ring j):  sigma_j * v' = sigma_j * v + gs · p
// Gemeinsamer Best Fit (Gauß oder Minimax) über alle Messpunkte, jede Ebene/jeder Ring zählt gleich viel
// (Gewicht / Punktezahl), zusätzlich Priorität Rundlauf <-> Planlauf.

import { DEG, angleOf, normAngle, leastSquares, nelderMead } from './math.js';
import { computeRunout } from './runout.js';
import { computeFace } from './face.js';
import { computeSupports } from './supports.js';
import { computeJaws } from './jaws.js';

export const COMBINED_STRATEGIES = {
  shiftTilt: 'Schieben + Kippen',
  tilt: 'Nur Kippen',
  shift: 'Nur Schieben',
};
export const PRIORITIES = {
  runout: { label: 'Rundlauf vorrangig', run: 4, face: 1 },
  balanced: { label: 'Ausgewogen', run: 1, face: 1 },
  face: { label: 'Planlauf vorrangig', run: 1, face: 4 },
};

const range = (arr) => (arr.length ? Math.max(...arr) - Math.min(...arr) : 0);

export function computeCombined(input) {
  // Einzelauswertungen liefern Fits/Kennwerte je Ebene und Ring
  const run = computeRunout({ planes: input.planes, strategy: 'shiftTilt', criterion: 'lsq' });
  const face = computeFace({ rings: input.rings, criterion: 'lsq' });
  const planes = run.planes;
  const rings = face.rings;
  const prio = PRIORITIES[input.priority] || PRIORITIES.balanced;
  let strategy = input.strategy || 'shiftTilt';
  const notes = [];

  const aPlanes = planes.filter((p) => p.valid && p.weight > 0);
  const aRings = rings.filter((r) => r.R && r.points.length >= 2 && r.weight > 0);
  if (!aPlanes.length && !aRings.length) {
    return { ok: false, planes, rings, message: 'Bitte Messwerte für mindestens eine Rundlauf-Ebene oder einen Planlauf-Messkreis eingeben.' };
  }
  if (!aPlanes.length && strategy !== 'tilt') {
    notes.push('Ohne Rundlauf-Messung kann kein Schiebeweg berechnet werden – es wird nur gekippt.');
    strategy = 'tilt';
  }
  const tiltPossible = aRings.length > 0 || new Set(aPlanes.map((p) => p.z)).size >= 2 || aPlanes.some((p) => p.z > 0);
  if (strategy !== 'shift' && !tiltPossible) {
    notes.push('Für Kippen werden ein Planlauf oder Rundlauf-Ebenen mit Höhe z > 0 benötigt – es wird nur geschoben.');
    strategy = 'shift';
  }
  const useS = strategy !== 'tilt';
  const useG = strategy !== 'shift';

  // ---------- Gauß: lineares Ausgleichsproblem
  // Unbekannte: [c_Ebenen..., c_Ringe..., sx, sy, gx, gy]
  const nP = aPlanes.length, nR = aRings.length, N = nP + nR + 4;
  const rows = [], ys = [], ws = [];
  aPlanes.forEach((p, i) => {
    const w = (prio.run * p.weight) / p.points.length;
    for (const q of p.points) {
      const c = Math.cos(q.phi * DEG), sn = Math.sin(q.phi * DEG);
      const row = new Array(N).fill(0);
      row[i] = 1;
      row[nP + nR] = p.sigma * c; row[nP + nR + 1] = p.sigma * sn;
      row[nP + nR + 2] = p.sigma * p.z * c; row[nP + nR + 3] = p.sigma * p.z * sn;
      rows.push(row); ys.push(q.v); ws.push(w);
    }
  });
  aRings.forEach((r, j) => {
    const w = (prio.face * r.weight) / r.points.length;
    for (const q of r.points) {
      const row = new Array(N).fill(0);
      row[nP + j] = 1;
      row[nP + nR + 2] = -r.R * Math.cos(q.phi * DEG); row[nP + nR + 3] = -r.R * Math.sin(q.phi * DEG);
      rows.push(row); ys.push(r.sigma * q.v); ws.push(w);
    }
  });
  // Nicht genutzte Unbekannte weglassen (Spalten entfernen)
  const cols = [...Array(nP + nR).keys()];
  if (useS) cols.push(nP + nR, nP + nR + 1);
  if (useG) cols.push(nP + nR + 2, nP + nR + 3);
  const red = leastSquares(rows.map((r) => cols.map((c) => r[c])), ys, ws);
  if (!red) return { ok: false, planes, rings, message: 'Zu wenige bzw. ungünstig verteilte Messpunkte.' };
  const sol = new Array(N).fill(0);
  cols.forEach((c, k) => (sol[c] = red[k]));
  let s = { x: sol[nP + nR], y: sol[nP + nR + 1] };
  let g = { x: sol[nP + nR + 2], y: sol[nP + nR + 3] };

  const afterPlane = (p, S, G) => p.points.map((q) => ({
    phi: q.phi,
    v: q.v - p.sigma * ((S.x + G.x * p.z) * Math.cos(q.phi * DEG) + (S.y + G.y * p.z) * Math.sin(q.phi * DEG)),
  }));
  const afterRing = (r, G) => r.points.map((q) => ({
    phi: q.phi,
    v: q.v + r.sigma * r.R * (G.x * Math.cos(q.phi * DEG) + G.y * Math.sin(q.phi * DEG)),
  }));

  // ---------- Minimax: größten Rund-/Planlauf (gewichtet) minimieren
  if (input.criterion === 'minimax') {
    const zref = Math.max(1, ...aPlanes.map((p) => Math.abs(p.z)), ...aRings.map((r) => r.R));
    const obj = (S, G) => Math.max(
      ...aPlanes.map((p) => prio.run * p.weight * range(afterPlane(p, S, G).map((q) => q.v))),
      ...aRings.map((r) => prio.face * r.weight * range(afterRing(r, G).map((q) => q.v))),
    );
    const scale = Math.max(1e-3, ...aPlanes.map((p) => p.tirMeasured), ...aRings.map((r) => range(r.points.map((q) => q.v)))) * 0.3;
    const pack = (S, G) => [...(useS ? [S.x, S.y] : []), ...(useG ? [G.x * zref, G.y * zref] : [])];
    const unpack = (x) => {
      let k = 0;
      const S = useS ? { x: x[k++], y: x[k++] } : { x: 0, y: 0 };
      const G = useG ? { x: x[k++] / zref, y: x[k++] / zref } : { x: 0, y: 0 };
      return [S, G];
    };
    const r = nelderMead((x) => obj(...unpack(x)), pack(s, g), scale);
    [s, g] = unpack(r.x);
  }

  // ---------- Ergebnisse
  for (const p of planes) {
    if (!p.valid) continue;
    const corr = { x: s.x + g.x * p.z, y: s.y + g.y * p.z };
    p.corr = corr;
    p.axisAt = corr;
    p.residual = { x: p.d.x - corr.x, y: p.d.y - corr.y };
    p.eccAfter = Math.hypot(p.residual.x, p.residual.y);
    p.after = afterPlane(p, s, g);
    p.tirAfter = range(p.after.map((q) => q.v));
  }
  for (const r of rings) {
    if (!(r.R && r.points.length >= 2)) continue;
    r.after = afterRing(r, g);
    r.tirBefore = range(r.points.map((q) => q.v));
    r.tirAfter = range(r.after.map((q) => q.v));
    const j = aRings.indexOf(r);
    r.c = j >= 0 ? sol[nP + j] : null;
    r.slopeAfter = r.slope ? { x: r.slope.x + g.x, y: r.slope.y + g.y } : null;
  }

  // Vergleich: ideale Kippung nur für Rundlauf bzw. nur für Planlauf
  const gRun = run.ok && run.strategy === 'shiftTilt' ? run.t : null; // Achse gerade -> gs = t
  const gFace = face.ok ? { x: -face.g.x, y: -face.g.y } : null; // Fläche waagerecht -> gs = -g
  const conflict = gRun && gFace ? Math.hypot(gRun.x - gFace.x, gRun.y - gFace.y) : null;

  const gAbs = Math.hypot(g.x, g.y);
  const sAbs = Math.hypot(s.x, s.y);
  const validP = planes.filter((p) => p.valid);
  const validR = rings.filter((r) => r.after);
  const zTop = Math.max(0, ...validP.map((p) => p.z), ...validR.map((r) => (Number.isFinite(r.z) ? r.z : 0)));
  let supports = null;
  if (useG && gAbs > 0 && input.supports && input.supports.list && input.supports.list.length) {
    const dias = [...validP.map((p) => p.dia), ...validR.map((r) => r.dia)].filter((d) => d > 0);
    supports = computeSupports(input.supports.list, g, {
      mode: input.supports.mode,
      defaultRadius: input.supports.radius || (dias.length ? Math.round(Math.max(...dias) * 0.4) : 250),
      pitch: input.supports.pitch,
    });
  }

  return {
    ok: true,
    strategy,
    criterion: input.criterion || 'lsq',
    priority: input.priority || 'balanced',
    notes,
    planes,
    rings,
    s, sAbs,
    sAngle: angleOf(s.x, s.y),
    pushAngle: angleOf(s.x, s.y),
    moveAngle: normAngle(angleOf(s.x, s.y) + 180),
    // Kippung als "korrigierte Achsneigung" (für Anzeige und 3D wie beim Rundlauf)
    t: g, tAbs: gAbs, tAngle: angleOf(g.x, g.y), tPerMeter: gAbs * 1000,
    g, gAbs,
    zTop,
    // Planfläche vorher/nachher (Mittel über Ringe)
    faceBefore: face.ok ? { g: face.g, perMeter: face.gPerMeter, highAngle: face.highAngle } : null,
    faceAfter: face.ok ? (() => { const ga = { x: face.g.x + g.x, y: face.g.y + g.y }; return { g: ga, perMeter: Math.hypot(ga.x, ga.y) * 1000, highAngle: angleOf(ga.x, ga.y) }; })() : null,
    axisBefore: gRun ? { perMeter: Math.hypot(gRun.x, gRun.y) * 1000, angle: angleOf(gRun.x, gRun.y) } : null,
    axisAfter: gRun ? (() => { const a = { x: gRun.x - g.x, y: gRun.y - g.y }; return { perMeter: Math.hypot(a.x, a.y) * 1000, angle: angleOf(a.x, a.y) }; })() : null,
    gRun, gFace,
    conflictPerMeter: conflict === null ? null : conflict * 1000,
    maxRunBefore: validP.length ? Math.max(...validP.map((p) => p.tirMeasured)) : null,
    maxRunAfter: validP.length ? Math.max(...validP.map((p) => p.tirAfter)) : null,
    maxFaceBefore: validR.length ? Math.max(...validR.map((r) => r.tirBefore)) : null,
    maxFaceAfter: validR.length ? Math.max(...validR.map((r) => r.tirAfter)) : null,
    supports,
    jaws: strategy !== 'tilt' ? computeJaws(s, input.jawOffset ?? 0) : null,
  };
}
