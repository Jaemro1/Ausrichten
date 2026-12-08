// Rundlauf-Auswertung: eine oder mehrere Messebenen, Best Fit über Schieben und/oder Kippen.
//
// Messmodell je Ebene i und Messpunkt k (Messuhr fest, Bauteil dreht, Markierung phi_k an der Messuhr):
//   v_ik = c_i + sigma_i * (d_i · u(phi_k)) + Formfehler
//   d_i  = Versatz des Bauteilmittelpunkts in Ebene i (Bauteil-Koordinaten)
//   sigma = +1 bei Außenmessung (Welle), -1 bei Innenmessung (Bohrung)
// Bauteilachse (Best Fit):  d(z) = s + t * z    (z ab Auflageebene)
//   s = Versatz in der Auflageebene -> Korrektur durch Schieben
//   t = Neigung der Achse          -> Korrektur durch Kippen (Auflagepunkte)

import { DEG, angleOf, normAngle, fitHarmonic, lineFit, nelderMead } from './math.js';
import { computeSupports } from './supports.js';
import { computeJaws } from './jaws.js';

export const RUNOUT_STRATEGIES = {
  shiftTilt: 'Schieben + Kippen',
  shift: 'Nur Schieben',
  tilt: 'Nur Kippen',
};
export const CRITERIA = {
  lsq: 'Gauß (kleinste Quadrate)',
  minimax: 'Minimax (kleinster Max-Rundlauf)',
};

const sigmaOf = (mode) => (mode === 'innen' ? -1 : 1);

export function planePoints(plane) {
  const pts = [];
  plane.angles.forEach((phi, k) => {
    const v = plane.values[k];
    if (v !== null && v !== undefined && Number.isFinite(v)) pts.push({ phi, v });
  });
  return pts;
}

function predictedAfter(pl, corr) {
  // Neue Anzeige nach Korrektur corr (Vektor, um den der Mittelpunkt verschoben wird: d_neu = d - corr)
  return pl.points.map((p) => ({
    phi: p.phi,
    v: p.v - pl.sigma * (corr.x * Math.cos(p.phi * DEG) + corr.y * Math.sin(p.phi * DEG)),
  }));
}

const range = (arr) => (arr.length ? Math.max(...arr) - Math.min(...arr) : 0);

export function computeRunout(input) {
  const planes = input.planes.map((p, idx) => {
    const sigma = sigmaOf(p.mode);
    const points = planePoints(p);
    const fit = fitHarmonic(points);
    const z = Number.isFinite(p.z) ? p.z : 0;
    const weight = Number.isFinite(p.weight) ? Math.max(0, p.weight) : 1;
    const base = { idx, name: p.name || `Ebene ${idx + 1}`, z, dia: p.dia, mode: p.mode, sigma, weight, points, fit };
    if (!fit) return { ...base, valid: false };
    const d = { x: sigma * fit.a, y: sigma * fit.b };
    return {
      ...base,
      valid: true,
      d,
      ecc: Math.hypot(d.x, d.y),
      offsetAngle: angleOf(d.x, d.y),
      tirMeasured: fit.tirMeasured,
      tirFit: 2 * fit.amp,
      form: fit.form,
    };
  });

  const valid = planes.filter((p) => p.valid);
  const active = valid.filter((p) => p.weight > 0);
  const notes = [];
  if (!active.length) {
    return {
      ok: false, planes,
      message: valid.length
        ? 'Alle Ebenen haben Gewicht 0.'
        : 'Bitte mindestens 3 Messwerte (an 3 verschiedenen Winkeln) in einer Ebene eingeben.',
    };
  }

  let strategy = input.strategy || 'shiftTilt';
  const zs = [...new Set(active.map((p) => p.z))];
  if (strategy === 'shiftTilt' && zs.length < 2) {
    strategy = 'shift';
    notes.push('Für Kippen werden mind. 2 Ebenen mit unterschiedlicher Höhe z benötigt – es wird nur geschoben.');
  }
  if (strategy === 'tilt' && !active.some((p) => Math.abs(p.z) > 1e-9)) {
    strategy = 'shift';
    notes.push('Nur Kippen benötigt Ebenen mit Höhe z > 0 – es wird stattdessen geschoben.');
  }

  // --- Kleinste Quadrate ---
  const W = active.reduce((s, p) => s + p.weight, 0);
  let s = { x: 0, y: 0 }, t = { x: 0, y: 0 };
  if (strategy === 'shift') {
    s = {
      x: active.reduce((a, p) => a + p.weight * p.d.x, 0) / W,
      y: active.reduce((a, p) => a + p.weight * p.d.y, 0) / W,
    };
  } else if (strategy === 'tilt') {
    const den = active.reduce((a, p) => a + p.weight * p.z * p.z, 0);
    t = {
      x: active.reduce((a, p) => a + p.weight * p.z * p.d.x, 0) / den,
      y: active.reduce((a, p) => a + p.weight * p.z * p.d.y, 0) / den,
    };
  } else {
    const zz = active.map((p) => p.z), ww = active.map((p) => p.weight);
    const fx = lineFit(zz, active.map((p) => p.d.x), ww);
    const fy = lineFit(zz, active.map((p) => p.d.y), ww);
    s = { x: fx.s, y: fy.s };
    t = { x: fx.t, y: fy.t };
  }

  // --- Minimax: größten Rundlauf nach Korrektur minimieren ---
  const zref = Math.max(1, ...active.map((p) => Math.abs(p.z)));
  const corrAt = (S, T, z) => ({ x: S.x + T.x * z, y: S.y + T.y * z });
  if (input.criterion === 'minimax' && active.length > 0) {
    const obj = (S, T) =>
      Math.max(...active.map((p) => p.weight * range(predictedAfter(p, corrAt(S, T, p.z)).map((q) => q.v))));
    const scale = Math.max(1e-3, ...active.map((p) => p.ecc));
    let res;
    if (strategy === 'shift') {
      res = nelderMead((x) => obj({ x: x[0], y: x[1] }, { x: 0, y: 0 }), [s.x, s.y], scale * 0.3);
      s = { x: res.x[0], y: res.x[1] };
    } else if (strategy === 'tilt') {
      res = nelderMead((x) => obj({ x: 0, y: 0 }, { x: x[0] / zref, y: x[1] / zref }), [t.x * zref, t.y * zref], scale * 0.3);
      t = { x: res.x[0] / zref, y: res.x[1] / zref };
    } else {
      res = nelderMead(
        (x) => obj({ x: x[0], y: x[1] }, { x: x[2] / zref, y: x[3] / zref }),
        [s.x, s.y, t.x * zref, t.y * zref],
        scale * 0.3,
      );
      s = { x: res.x[0], y: res.x[1] };
      t = { x: res.x[2] / zref, y: res.x[3] / zref };
    }
  }

  // --- Ergebnisse je Ebene ---
  for (const p of planes) {
    if (!p.valid) continue;
    const corr = corrAt(s, t, p.z);
    p.corr = corr;
    p.residual = { x: p.d.x - corr.x, y: p.d.y - corr.y };
    p.eccAfter = Math.hypot(p.residual.x, p.residual.y);
    p.after = predictedAfter(p, corr);
    p.tirAfter = range(p.after.map((q) => q.v));
    p.axisAt = corr; // Best-Fit-Achse in Höhe dieser Ebene
  }

  const sAbs = Math.hypot(s.x, s.y);
  const tAbs = Math.hypot(t.x, t.y);
  const zTop = Math.max(...valid.map((p) => p.z), 0);

  // Auflagepunkte für das Kippen
  let supports = null;
  if (input.supports && input.supports.list && input.supports.list.length && tAbs > 0) {
    supports = computeSupports(input.supports.list, t, {
      mode: input.supports.mode,
      defaultRadius: input.supports.radius || defaultSupportRadius(valid),
      pitch: input.supports.pitch,
    });
  }

  return {
    ok: true,
    strategy,
    criterion: input.criterion || 'lsq',
    notes,
    planes,
    s, t, sAbs, tAbs,
    sAngle: angleOf(s.x, s.y),
    tAngle: angleOf(t.x, t.y),
    pushAngle: angleOf(s.x, s.y), // an dieser Stelle Richtung Tischmitte drücken
    moveAngle: normAngle(angleOf(s.x, s.y) + 180), // Bewegungsrichtung des Bauteils
    tPerMeter: tAbs * 1000,
    zTop,
    topOffset: { x: s.x + t.x * zTop, y: s.y + t.y * zTop },
    maxTirBefore: Math.max(...valid.map((p) => p.tirMeasured)),
    maxTirAfter: Math.max(...valid.map((p) => p.tirAfter)),
    supports,
    jaws: strategy !== 'tilt' ? computeJaws(s, input.jawOffset ?? 0) : null,
  };
}

export function defaultSupportRadius(planes) {
  const dias = planes.map((p) => p.dia).filter((d) => Number.isFinite(d) && d > 0);
  return dias.length ? Math.round(Math.max(...dias) * 0.4) : 250;
}
