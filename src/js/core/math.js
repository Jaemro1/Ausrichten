// Mathematische Grundlagen: Lineare Gleichungssysteme, Harmonischen-Fit, Optimierung.
// Konvention: Winkel in Grad, Einheitsvektor u(phi) = (cos phi, sin phi) im "Bauteil-Koordinatensystem".

export const DEG = Math.PI / 180;

export const norm2 = (x, y) => Math.hypot(x, y);

/** Winkel auf [0, 360) normieren */
export function normAngle(a) {
  let r = a % 360;
  if (r < 0) r += 360;
  if (Math.abs(r - 360) < 1e-9) r = 0;
  return r;
}

/** Winkel (Grad) eines Vektors */
export function angleOf(x, y) {
  return normAngle(Math.atan2(y, x) / DEG);
}

/** Löst A x = b (Gauß mit Spaltenpivotisierung). Gibt null zurück, wenn singulär. */
export function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  let scale = 0;
  for (const row of A) for (const v of row) scale = Math.max(scale, Math.abs(v));
  const eps = 1e-12 * (scale || 1);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < eps) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/**
 * Gewichtete kleinste Quadrate: min sum w_k (row_k · x - y_k)^2
 * rows: Array von Zeilenvektoren, ys: Zielwerte, ws: Gewichte (optional)
 */
export function leastSquares(rows, ys, ws) {
  const m = rows[0].length;
  const A = Array.from({ length: m }, () => new Array(m).fill(0));
  const b = new Array(m).fill(0);
  rows.forEach((r, k) => {
    const w = ws ? ws[k] : 1;
    for (let i = 0; i < m; i++) {
      b[i] += w * r[i] * ys[k];
      for (let j = 0; j < m; j++) A[i][j] += w * r[i] * r[j];
    }
  });
  return solveLinear(A, b);
}

/** Anzahl unterschiedlicher Winkel (mod 360) */
export function distinctAngles(phis) {
  const set = [];
  for (const p of phis) {
    const a = normAngle(p);
    if (!set.some((s) => Math.abs(s - a) < 1e-6 || Math.abs(Math.abs(s - a) - 360) < 1e-6)) set.push(a);
  }
  return set.length;
}

/**
 * Fit der ersten Harmonischen: v(phi) = c + a cos(phi) + b sin(phi)
 * points: [{phi, v}] (phi in Grad). Benötigt mind. 3 unterschiedliche Winkel.
 */
export function fitHarmonic(points) {
  const pts = points.filter((p) => Number.isFinite(p.v) && Number.isFinite(p.phi));
  if (pts.length < 3 || distinctAngles(pts.map((p) => p.phi)) < 3) return null;
  const rows = pts.map((p) => [1, Math.cos(p.phi * DEG), Math.sin(p.phi * DEG)]);
  const sol = leastSquares(rows, pts.map((p) => p.v));
  if (!sol) return null;
  const [c, a, b] = sol;
  const fitted = (phi) => c + a * Math.cos(phi * DEG) + b * Math.sin(phi * DEG);
  const residuals = pts.map((p) => ({ phi: p.phi, r: p.v - fitted(p.phi) }));
  const vs = pts.map((p) => p.v);
  const rs = residuals.map((r) => r.r);
  const amp = Math.hypot(a, b);
  return {
    c, a, b, amp,
    highDeg: angleOf(a, b),
    lowDeg: normAngle(angleOf(a, b) + 180),
    fitted,
    residuals,
    rms: Math.sqrt(rs.reduce((s, r) => s + r * r, 0) / rs.length),
    tirMeasured: Math.max(...vs) - Math.min(...vs),
    form: Math.max(...rs) - Math.min(...rs),
    n: pts.length,
  };
}

/** Gewichtete Ausgleichsgerade y = s + t z. Gibt {s, t} oder null. */
export function lineFit(zs, ys, ws) {
  const rows = zs.map((z) => [1, z]);
  const sol = leastSquares(rows, ys, ws);
  return sol ? { s: sol[0], t: sol[1] } : null;
}

/**
 * Nelder-Mead Minimierung (für die Minimax-Kriterien; robust bei nicht glatten Zielfunktionen
 * durch mehrfache Neustarts).
 */
export function nelderMead(f, x0, step, { iters = 600, restarts = 4, tol = 1e-12 } = {}) {
  const n = x0.length;
  let best = x0.slice();
  let fbest = f(best);
  let st = Array.isArray(step) ? step.slice() : new Array(n).fill(step);
  for (let rs = 0; rs < restarts; rs++) {
    let simplex = [best.slice()];
    for (let i = 0; i < n; i++) {
      const p = best.slice();
      p[i] += st[i] || 1e-3;
      simplex.push(p);
    }
    let vals = simplex.map(f);
    for (let it = 0; it < iters; it++) {
      const idx = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b]);
      simplex = idx.map((i) => simplex[i]);
      vals = idx.map((i) => vals[i]);
      if (Math.abs(vals[n] - vals[0]) < tol) break;
      const cen = new Array(n).fill(0);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) cen[j] += simplex[i][j] / n;
      const mv = (a, b, t) => a.map((v, j) => v + t * (b[j] - v));
      const xr = mv(cen, simplex[n], -1);
      const fr = f(xr);
      if (fr < vals[0]) {
        const xe = mv(cen, simplex[n], -2);
        const fe = f(xe);
        if (fe < fr) { simplex[n] = xe; vals[n] = fe; } else { simplex[n] = xr; vals[n] = fr; }
      } else if (fr < vals[n - 1]) {
        simplex[n] = xr; vals[n] = fr;
      } else {
        const outside = fr < vals[n];
        const xc = outside ? mv(cen, xr, 0.5) : mv(cen, simplex[n], 0.5);
        const fc = f(xc);
        if (fc < (outside ? fr : vals[n])) {
          simplex[n] = xc; vals[n] = fc;
        } else {
          for (let i = 1; i <= n; i++) {
            simplex[i] = mv(simplex[0], simplex[i], 0.5);
            vals[i] = f(simplex[i]);
          }
        }
      }
    }
    let bi = 0;
    for (let i = 1; i <= n; i++) if (vals[i] < vals[bi]) bi = i;
    if (vals[bi] <= fbest) { fbest = vals[bi]; best = simplex[bi].slice(); }
    st = st.map((s) => s * 0.3);
  }
  return { x: best, f: fbest };
}

/** Gleichmäßig verteilte Winkel */
export function evenAngles(n, start = 0) {
  return Array.from({ length: n }, (_, i) => normAngle(start + (360 * i) / n));
}
