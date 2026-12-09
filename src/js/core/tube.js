// Rohr ausrichten: Messtabelle Z × Winkel.
//
// Aufspannung: Rohr steht auf Auflagen. Z 0 (bzw. der eingestellte Z-Wert) liegt an der Oberkante,
// gemessen wird in Z− nach unten. Die Bauteilhöhe legt die Unterkante (= Auflageebene, Drehpunkt beim Kippen) fest:
//   Höhe über Auflage  z = Höhe − (Z_oben − Z_Zeile)
// Jede Tabellenzeile wird zu einer Messebene der normalen Rundlauf-Auswertung.

import { evenAngles } from './math.js';
import { fmtNum } from './format.js';

export const TUBE_POINTS = [3, 4, 6, 8, 12];
let rid = 1;
export const newRowId = () => rid++;

export function newRow(z, n) {
  return { id: newRowId(), z, values: new Array(n).fill(null), off: [] };
}

export function newTubeState(defaults = {}) {
  const angles = evenAngles(4);
  return {
    kind: 'tube',
    meta: {},
    zTop: 0,          // Z-Wert an der Oberkante
    height: null,     // Bauteilhöhe [mm]; leer = tiefste Zeile ist die Unterkante
    zDir: 'neg',      // 'neg': Z-Werte nach unten negativ (Maschine), 'depth': Tiefe ab Oberkante positiv
    dia: null,        // Rohr-Ø (für 3D und Auflage-Radius)
    mode: 'aussen',   // außen / innen
    invert: false,    // Messuhr-Vorzeichen umkehren
    step: 100,
    count: 4,
    custom: false,
    angles,
    rows: [newRow(0, 4), newRow(-100, 4), newRow(-200, 4)],
    strategy: 'shiftTilt',
    criterion: 'lsq',
    tol: null,
    supports: defaults.supports,
  };
}

/** Tiefe ab Oberkante (positiv nach unten) einer Zeile */
export function depthOf(st, row) {
  if (!Number.isFinite(row.z)) return null;
  return st.zDir === 'depth' ? row.z - (st.zTop || 0) : (st.zTop || 0) - row.z;
}

/** Verwendete Bauteilhöhe: eingegeben oder tiefste Zeile */
export function usedHeight(st) {
  if (Number.isFinite(st.height) && st.height > 0) return st.height;
  const d = st.rows.map((r) => depthOf(st, r)).filter(Number.isFinite);
  return d.length ? Math.max(...d, 0) : 0;
}

export const zText = (z) => `Z ${fmtNum(z, 0)}`;

/** Zeilen → Messebenen für computeRunout */
export function tubePlanes(st) {
  const H = usedHeight(st);
  const sign = st.invert ? -1 : 1;
  return st.rows.map((r, i) => {
    const d = depthOf(st, r);
    return {
      id: r.id,
      name: Number.isFinite(r.z) ? zText(r.z) : `Zeile ${i + 1}`,
      zLabel: Number.isFinite(r.z) ? `${zText(r.z)} mm` : null,
      z: Number.isFinite(d) ? H - d : 0,
      dia: st.dia,
      mode: st.mode,
      weight: 1,
      angles: st.angles,
      values: r.values.map((v) => (v === null || v === undefined ? v : sign * v)),
      off: r.off || [],
    };
  });
}

/** Zeilen von Oberkante bis Unterkante im Raster erzeugen; vorhandene Werte gleicher Z-Höhe bleiben erhalten. */
export function generateRows(st, step) {
  const H = usedHeight(st) || (Number.isFinite(st.height) ? st.height : 0);
  if (!(step > 0) || !(H > 0)) return false;
  const old = new Map(st.rows.filter((r) => Number.isFinite(r.z)).map((r) => [Math.round(r.z * 1000), r]));
  const rows = [];
  const n = Math.min(200, Math.floor(H / step + 1e-9));
  for (let k = 0; k <= n; k++) rows.push(st.zDir === 'depth' ? (st.zTop || 0) + k * step : (st.zTop || 0) - k * step);
  const last = st.zDir === 'depth' ? (st.zTop || 0) + H : (st.zTop || 0) - H;
  if (Math.abs(rows[rows.length - 1] - last) > 1e-6) rows.push(last);
  st.rows = rows.map((z) => old.get(Math.round(z * 1000)) || newRow(z, st.angles.length));
  return true;
}

/** Nächster Z-Wert für „Zeile hinzufügen“: letzter Abstand bzw. Schrittweite fortsetzen */
export function nextZ(st) {
  const zs = st.rows.map((r) => r.z).filter(Number.isFinite);
  const dir = st.zDir === 'depth' ? 1 : -1;
  if (!zs.length) return st.zTop || 0;
  const last = zs[zs.length - 1];
  const prev = zs.length > 1 ? zs[zs.length - 2] : null;
  const d = prev !== null && Math.abs(last - prev) > 0 ? Math.abs(last - prev) : st.step || 100;
  return last + dir * d;
}

/** Punkte pro Runde ändern: Werte gleicher Winkel bleiben erhalten */
export function setAngles(st, angles) {
  st.rows.forEach((r) => {
    const old = new Map(st.angles.map((a, k) => [a, r.values[k]]));
    r.values = angles.map((a) => old.get(a) ?? null);
    r.off = (r.off || []).filter((a) => angles.some((b) => Math.abs(a - b) < 1e-6));
  });
  st.angles = angles;
  st.count = angles.length;
}

/** Beispiel: Rohr 4400 mm, Messung von Z 0 bis Z −4400, 4 Punkte je Runde (Werte in mm) */
export const TUBE_EXAMPLE = [
  [0, [0, 0, 0.45, 0.45]],
  [-100, [-0.95, -0.85, -0.7, -1]],
  [-300, [-0.7, -0.7, -0.5, -0.7]],
  [-500, [-0.8, -1, -0.8, 0]],
  [-800, [-0.9, -1.1, -1.1, 1.35]],
  [-1000, [-1, -1.2, -1.2, 1]],
  [-1300, [-0.9, -1.1, -1, 1.2]],
  [-1600, [-0.75, -1, -0.9, 1]],
  [-2000, [-0.2, -0.8, -0.15, -0.15]],
  [-2400, [0.5, -1.1, -0.4, -1.1]],
  [-2800, [-0.1, -0.7, -0.95, -1.2]],
  [-3200, [-0.6, -0.45, -1.7, -1.3]],
  [-3600, [-1, -0.45, -1.95, -1.5]],
  [-4000, [-1.1, -1.6, -1.6, -1.1]],
  [-4300, [-1.2, -1.4, -1.2, -0.95]],
  [-4400, [-0.3, -1, -0.7, -0.5]],
];
