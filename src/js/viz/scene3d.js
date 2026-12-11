// 3D-Ansicht: Planscheibe, Auflagepunkte, Bauteil mit überhöhter Abweichung, Best-Fit-Achse/-Ebene,
// animierte Korrektur (lambda 0 = Ist-Zustand, 1 = nach Korrektur).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { DEG } from '../core/math.js';
import { mm, deg } from '../core/format.js';
import { vecToScreen, screenDir } from './orient.js';

// Farben je Farbschema. Die Szene liest das Schema bei jedem Neuaufbau (hell/dunkel wie die App).
const DARK = {
  meas: 0xff8a00, fit: 0x22d3ee, after: 0x22c55e,
  table: 0x2b323c, slot: 0x151a20, support: 0x8b95a3, fixed: 0x5b6573,
  shim: 0xfacc15, shimNeg: 0xef4444, part: 0x9fb3c8,
  bg: 0x0d1117, ink: 0xffffff, line: 0x8090a0, edge: 0xc8d4e0, off: 0x8d9aab, dot: 0xffffff,
  hemiSky: 0xdfe8ff, hemiGround: 0x20242a, hemi: 1.1, sun: 1.6, fill: 0.5,
  partOpacity: 0.32, refOpacity: 0.07,
};
const LIGHT = {
  meas: 0xe36f00, fit: 0x0891b2, after: 0x16a34a,
  table: 0xd3dae2, slot: 0x9ba7b5, support: 0x6b7686, fixed: 0x9aa4b1,
  shim: 0xeab308, shimNeg: 0xdc2626, part: 0x7f97b0,
  bg: 0xf3f6f9, ink: 0x1f2937, line: 0x64748b, edge: 0x475569, off: 0x64748b, dot: 0x111827,
  hemiSky: 0xffffff, hemiGround: 0x9aa4b1, hemi: 1.35, sun: 1.5, fill: 0.35,
  partOpacity: 0.38, refOpacity: 0.12,
};
const COL = { ...DARK };
const isLight = () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light';
function applyPalette() { Object.assign(COL, isLight() ? LIGHT : DARK); }

export function niceFactor(x) {
  if (!(x > 0) || !Number.isFinite(x)) return 1000;
  const p = 10 ** Math.floor(Math.log10(x));
  const f = x / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}

/** Wichtigkeit einer Beschriftung beim Entzerren (höher = bleibt eher an ihrem Platz) */
function labelPriority(el) {
  const c = el.classList;
  if (c.contains('l3d-angle')) return 0;
  if (c.contains('l3d-axis')) return 1;
  if (c.contains('l3d-shim') || c.contains('l3d-neg') || c.contains('l3d-after') || c.contains('l3d-sup')) return 3;
  return 2;
}

/**
 * Überlappende Beschriftungen entzerren: wichtige zuerst platzieren, die übrigen nach oben/unten schieben,
 * unwichtige (Winkel, Achsen) notfalls ausblenden. items: [{ x, y, w, h, pri }] (Mitte, Pixel).
 * Liefert je Item den Versatz dy oder null (ausblenden).
 */
export function declutterLabels(items, gap = 2, bounds = null) {
  const order = items.map((it, i) => i).sort((a, b) => items[b].pri - items[a].pri || a - b);
  const placed = [];
  const out = new Array(items.length).fill(0);
  const hits = (r) => placed.some((q) => r.x1 < q.x2 + gap && r.x2 > q.x1 - gap && r.y1 < q.y2 + gap && r.y2 > q.y1 - gap);
  const inside = (r) => !bounds || (r.x1 >= 0 && r.y1 >= 0 && r.x2 <= bounds.w && r.y2 <= bounds.h);
  for (const i of order) {
    const it = items[i];
    // Kandidaten: erst senkrecht verschieben, dann auch seitlich – kleine Wege zuerst
    const cands = [];
    const ks = it.pri >= 3 ? [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6] : [0, 1, -1, 2, -2]; // Ebenen-Beschriftungen nicht weit weg von ihrer Höhe
    for (const k of ks) for (const f of [0, -0.6, 0.6]) cands.push([f * it.w, k * (it.h + gap)]);
    cands.sort((a, b) => Math.hypot(a[0], a[1] * 1.5) - Math.hypot(b[0], b[1] * 1.5));
    let done = false;
    for (const [dx, dy] of it.pri < 2 ? [[0, 0]] : cands) { // Winkel/Achsen nicht verschieben, nur ausblenden
      const r = { x1: it.x + dx - it.w / 2, x2: it.x + dx + it.w / 2, y1: it.y + dy - it.h / 2, y2: it.y + dy + it.h / 2 };
      if (!hits(r) && inside(r)) { placed.push(r); out[i] = { dx, dy }; done = true; break; }
    }
    if (!done) out[i] = it.pri >= 3 ? { dx: 0, dy: 0 } : null;
  }
  return out;
}

export function createScene3D(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);
  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = 'labels3d';
  container.appendChild(labelRenderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COL.bg);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 200);
  camera.position.set(4.2, 3.4, 5.2);
  const controls = new OrbitControls(camera, labelRenderer.domElement);
  controls.enableDamping = false;
  controls.target.set(0, 0.8, 0);
  controls.addEventListener('change', () => render());

  const hemi = new THREE.HemisphereLight(COL.hemiSky, COL.hemiGround, COL.hemi);
  scene.add(hemi);
  const dl = new THREE.DirectionalLight(0xffffff, COL.sun);
  dl.position.set(4, 8, 5);
  scene.add(dl);
  const dl2 = new THREE.DirectionalLight(0x88aaff, 0.5);
  dl2.position.set(-5, 3, -4);
  scene.add(dl2);

  let content = new THREE.Group();
  scene.add(content);

  const state = { model: null, factor: 'auto', lambda: 0, labels: true, usedFactor: 1, U: 1, center: 0.8 };

  function resize() {
    const w = container.clientWidth || 600, hgt = container.clientHeight || 420;
    renderer.setSize(w, hgt, false);
    renderer.domElement.style.width = w + 'px';
    renderer.domElement.style.height = hgt + 'px';
    labelRenderer.setSize(w, hgt);
    camera.aspect = w / hgt;
    camera.updateProjectionMatrix();
    render();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  function render() {
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
    declutterDom();
  }

  // Beschriftungen auf dem Bildschirm entzerren (CSS2DRenderer setzt die Position bei jedem Rendern neu)
  function declutterDom() {
    const els = [];
    content.traverse((o) => { if (o.isCSS2DObject && o.element && o.element.style.display !== 'none') els.push(o.element); });
    if (els.length < 2) return;
    const base = labelRenderer.domElement.getBoundingClientRect();
    els.forEach((el) => { el.style.visibility = ''; });
    // am Rand abgeschnittene Beschriftungen zuerst nach innen ziehen, dann Überlappungen auflösen
    const clamp = (c, size, lim) => Math.min(lim - 2 - size / 2, Math.max(2 + size / 2, c));
    const items = els.map((el) => {
      const r = el.getBoundingClientRect();
      const x0 = r.left - base.left + r.width / 2, y0 = r.top - base.top + r.height / 2;
      const x = clamp(x0, r.width, base.width), y = clamp(y0, r.height, base.height);
      return { x, y, w: r.width, h: r.height, pri: labelPriority(el), dx: x - x0, dy0: y - y0 };
    });
    declutterLabels(items, 2, { w: base.width, h: base.height }).forEach((d, i) => {
      if (d === null) { els[i].style.visibility = 'hidden'; return; }
      const it = items[i];
      const tx = it.dx + d.dx, ty = it.dy0 + d.dy;
      if (tx || ty) els[i].style.transform += ` translate(${Math.round(tx)}px, ${Math.round(ty)}px)`;
    });
  }

  function disposeGroup(g) {
    g.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      if (o.isCSS2DObject && o.element.parentNode) o.element.parentNode.removeChild(o.element);
    });
    scene.remove(g);
  }

  // Bauteil-Koordinaten (mm) -> Welt
  const W = (x, y, z) => {
    const q = vecToScreen(x, y);
    return new THREE.Vector3(q.x * state.U, z * state.U, q.y * state.U);
  };

  function label(text, pos, cls = '') {
    if (!state.labels) return null;
    const el = document.createElement('div');
    el.className = 'l3d ' + cls;
    el.textContent = text;
    const o = new CSS2DObject(el);
    o.position.copy(pos);
    content.add(o);
    return o;
  }

  function lineOf(points, color, { dashed = false, opacity = 1 } = {}) {
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const mat = dashed
      ? new THREE.LineDashedMaterial({ color, dashSize: 0.06, gapSize: 0.04, transparent: opacity < 1, opacity })
      : new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
    const l = new THREE.Line(geo, mat);
    if (dashed) l.computeLineDistances();
    content.add(l);
    return l;
  }

  function tubeOf(points, color, radius, closed = false, emissive = 0.35) {
    if (points.length < 2) return null;
    const curve = new THREE.CatmullRomCurve3(points, closed, 'catmullrom', 0.0);
    const geo = new THREE.TubeGeometry(curve, Math.max(16, points.length * 6), radius, 8, closed);
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: emissive, roughness: 0.4 });
    const m = new THREE.Mesh(geo, mat);
    content.add(m);
    return m;
  }

  /** ausgeblendeter Messpunkt: grauer Drahtgitter-Oktaeder (nicht berechnet) */
  function offMark(pos, r) {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(r * 1.8), new THREE.MeshBasicMaterial({ color: COL.off, transparent: true, opacity: 0.85, wireframe: true }));
    m.position.copy(pos);
    content.add(m);
    return m;
  }

  function sphere(pos, color, r) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.4 }));
    m.position.copy(pos);
    content.add(m);
    return m;
  }

  function addTable(Rt, maxDim) {
    const U = state.U;
    const th = maxDim * 0.05;
    const table = new THREE.Mesh(
      new THREE.CylinderGeometry(Rt * U, Rt * U * 1.01, th * U, 96),
      new THREE.MeshStandardMaterial({ color: COL.table, metalness: 0.6, roughness: 0.45 }),
    );
    table.position.y = -th * U / 2;
    content.add(table);
    // T-Nuten
    for (let i = 0; i < 8; i++) {
      const a = i * 45;
      const len = Rt * 0.78;
      const slot = new THREE.Mesh(
        new THREE.BoxGeometry(maxDim * 0.022 * U, 0.004, len * U),
        new THREE.MeshStandardMaterial({ color: COL.slot, roughness: 0.9 }),
      );
      const mid = W(Math.cos(a * DEG) * (Rt * 0.2 + len / 2), Math.sin(a * DEG) * (Rt * 0.2 + len / 2), 0);
      slot.position.set(mid.x, 0.002, mid.z);
      const d = screenDir(a);
      slot.rotation.y = Math.atan2(d.x, d.y);
      content.add(slot);
    }
    // Winkelmarken
    for (let a = 0; a < 360; a += 15) {
      const major = a % 90 === 0;
      const p1 = W(Math.cos(a * DEG) * Rt * (major ? 0.9 : 0.95), Math.sin(a * DEG) * Rt * (major ? 0.9 : 0.95), 0.5);
      const p2 = W(Math.cos(a * DEG) * Rt, Math.sin(a * DEG) * Rt, 0.5);
      lineOf([p1, p2], major ? COL.ink : COL.line, { opacity: major ? 0.9 : 0.5 });
      if (major) label(`${a}°`, W(Math.cos(a * DEG) * Rt * 1.08, Math.sin(a * DEG) * Rt * 1.08, 0), 'l3d-angle');
    }
  }

  function addSupports(sup, getBottom, F, hb, maxDim) {
    if (!sup) return;
    const U = state.U, lam = state.lambda;
    const bw = maxDim * 0.06;
    for (const it of sup.items) {
      const p = W(it.x, it.y, 0);
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(bw * U, hb * U, bw * U),
        new THREE.MeshStandardMaterial({ color: it.adjustable ? COL.support : COL.fixed, metalness: 0.5, roughness: 0.5 }),
      );
      block.position.set(p.x, (hb * U) / 2, p.z);
      content.add(block);
      const sh = lam * F * it.dh;
      if (Math.abs(sh) > 1e-9) {
        const hgt = Math.abs(sh);
        const shim = new THREE.Mesh(
          new THREE.BoxGeometry(bw * U * 0.92, hgt * U, bw * U * 0.92),
          new THREE.MeshStandardMaterial({ color: sh > 0 ? COL.shim : COL.shimNeg, emissive: sh > 0 ? COL.shim : COL.shimNeg, emissiveIntensity: 0.25, transparent: sh < 0, opacity: 0.6 }),
        );
        shim.position.set(p.x, sh > 0 ? (hb + hgt / 2) * U : (hb - hgt / 2) * U, p.z);
        content.add(shim);
      }
      const txt = it.adjustable ? `${it.label} ${mm(it.dh, { sign: true })}` : `${it.label} fest`;
      label(txt, new THREE.Vector3(p.x, (hb + Math.max(0, sh)) * U + 0.12, p.z), it.dh > 0 ? 'l3d-shim' : it.dh < 0 ? 'l3d-neg' : 'l3d-sup');
    }
  }

  // ---------------------------------------------------------------- Rundlauf
  function buildRunout(m) {
    const planes = m.planes.filter((p) => p.valid);
    if (!planes.length) return;
    const dias = planes.map((p) => (p.dia > 0 ? p.dia : null)).filter(Boolean);
    const defDia = dias.length ? Math.max(...dias) : Math.max(300, (m.zTop || 300) * 0.5);
    const faceRings = (m.rings || []).filter((r) => r.after && r.R);
    const ringZs = faceRings.map((r) => r.z).filter((z) => Number.isFinite(z) && z > 0);
    const zMaxPlane = Math.max(...planes.map((p) => p.z), ...ringZs);
    const H = ringZs.length && Math.max(...ringZs) >= Math.max(...planes.map((p) => p.z))
      ? Math.max(...ringZs)
      : Math.max(zMaxPlane * 1.08 + defDia * 0.05, defDia * 0.35, 50);
    const supR = m.supports ? Math.max(...m.supports.items.map((i) => i.R)) : 0;
    const maxRing = faceRings.length ? Math.max(...faceRings.map((r) => r.R * 2)) : 0;
    const maxDim = Math.max(defDia, H, supR * 2, maxRing);
    state.U = 3.2 / maxDim;
    const U = state.U;
    // Überhöhung
    const zTopP = H;
    const devs = planes.flatMap((p) => [Math.hypot(p.d.x, p.d.y), p.form]).concat([Math.hypot(m.s.x + m.t.x * zTopP, m.s.y + m.t.y * zTopP)])
      .concat(faceRings.map((r) => r.tirBefore || 0));
    const maxDev = Math.max(1e-4, ...devs);
    const F = state.factor === 'auto' ? niceFactor((0.07 * maxDim) / maxDev) : state.factor;
    state.usedFactor = F;
    const lam = state.lambda;
    const hb = maxDim * 0.045;
    const Rt = Math.max(defDia * 0.75, supR * 1.25, maxRing * 0.6);
    addTable(Rt, maxDim);

    const sorted = [...planes].sort((a, b) => a.z - b.z);
    const lineAt = (z) => ({ x: m.s.x + m.t.x * z, y: m.s.y + m.t.y * z });
    const interp = (z, get) => {
      if (z <= sorted[0].z) return get(sorted[0]);
      if (z >= sorted[sorted.length - 1].z) return get(sorted[sorted.length - 1]);
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i], b = sorted[i + 1];
        if (z >= a.z && z <= b.z) {
          const f = b.z === a.z ? 0 : (z - a.z) / (b.z - a.z);
          const va = get(a), vb = get(b);
          return typeof va === 'number' ? va + f * (vb - va) : { x: va.x + f * (vb.x - va.x), y: va.y + f * (vb.y - va.y) };
        }
      }
      return get(sorted[0]);
    };
    // Formabweichung je Ebene als periodische Funktion
    const formFn = (p) => {
      const rs = [...p.fit.residuals].sort((a, b) => a.phi - b.phi);
      return (phi) => {
        if (rs.length < 2) return 0;
        const a = ((phi % 360) + 360) % 360;
        for (let i = 0; i < rs.length; i++) {
          const r1 = rs[i], r2 = rs[(i + 1) % rs.length];
          const a1 = r1.phi, a2 = i + 1 < rs.length ? r2.phi : r2.phi + 360;
          const aa = a < a1 && i === rs.length - 1 ? a + 360 : a;
          if (aa >= a1 && aa <= a2) return r1.r + ((aa - a1) / (a2 - a1)) * (r2.r - r1.r);
        }
        const last = rs[rs.length - 1], first = rs[0];
        const a2 = first.phi + 360, aa = a < first.phi ? a + 360 : a;
        return last.r + ((aa - last.phi) / (a2 - last.phi)) * (first.r - last.r);
      };
    };
    sorted.forEach((p) => (p._form = formFn(p)));
    const radiusAt = (z) => interp(z, (p) => (p.dia > 0 ? p.dia / 2 : defDia / 2));
    const residAt = (z) => interp(z, (p) => ({ x: p.d.x - lineAt(p.z).x, y: p.d.y - lineAt(p.z).y }));
    // Mittelpunkt (mm, bereits überhöht) in Höhe z
    const centerAt = (z) => {
      const L = lineAt(z), r = residAt(z);
      return { x: F * ((1 - lam) * L.x + r.x), y: F * ((1 - lam) * L.y + r.y) };
    };
    const sup = m.supports;
    const lift = (x, y) => (sup ? lam * F * (sup.plane.a + sup.plane.gx * x + sup.plane.gy * y) : 0);
    const lift0 = sup ? lam * F * sup.plane.a : 0;

    // Mantelfläche
    const nA = 72;
    const zs = new Set();
    const nz = 36;
    for (let i = 0; i <= nz; i++) zs.add((H * i) / nz);
    sorted.forEach((p) => zs.add(p.z));
    const zList = [...zs].sort((a, b) => a - b);
    const formAt = (z, phi) => interp(z, (p) => p._form(phi));
    const pos = [];
    for (const z of zList) {
      const c = centerAt(z), R = radiusAt(z);
      for (let i = 0; i <= nA; i++) {
        const phi = (360 * i) / nA;
        const rr = R + F * formAt(z, phi) * (z >= sorted[0].z - 1e-9 && z <= sorted[sorted.length - 1].z + 1e-9 ? 1 : 1);
        const x = c.x + rr * Math.cos(phi * DEG), y = c.y + rr * Math.sin(phi * DEG);
        const v = W(x, y, z + hb + lift(x, y));
        pos.push(v.x, v.y, v.z);
      }
    }
    const idx = [];
    for (let j = 0; j < zList.length - 1; j++)
      for (let i = 0; i < nA; i++) {
        const a = j * (nA + 1) + i, b = a + 1, c2 = a + nA + 1, d = c2 + 1;
        idx.push(a, c2, b, b, c2, d);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const shell = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: COL.part, metalness: 0.55, roughness: 0.35, transparent: true, opacity: COL.partOpacity, side: THREE.DoubleSide, depthWrite: false }));
    content.add(shell);
    // Kanten unten/oben
    for (const z of [0, H]) {
      const c = centerAt(z), R = radiusAt(z);
      const pts = [];
      for (let i = 0; i <= nA; i++) {
        const phi = (360 * i) / nA;
        const x = c.x + R * Math.cos(phi * DEG), y = c.y + R * Math.sin(phi * DEG);
        pts.push(W(x, y, z + hb + lift(x, y)));
      }
      lineOf(pts, COL.edge, { opacity: 0.7 });
    }

    // Tischachse
    lineOf([W(0, 0, 0), W(0, 0, H * 1.18 + hb)], COL.ink, { dashed: true, opacity: 0.8 });
    label('Tischachse', W(0, 0, H * 1.2 + hb), 'l3d-axis');
    // Best-Fit-Achse
    const bf = (z) => { const L = lineAt(z); return W(F * (1 - lam) * L.x, F * (1 - lam) * L.y, z + hb + lift0); };
    tubeOf([bf(-H * 0.02), bf(H * 1.12)], COL.fit, 0.012);
    label(lam > 0.99 ? 'Achse ausgerichtet' : 'Best-Fit-Achse', bf(H * 1.14), 'l3d-fit');
    // Ist-Achse durch Messebenen
    const axisPts = sorted.map((p) => { const c = centerAt(p.z); return W(c.x, c.y, p.z + hb + lift(c.x, c.y)); });
    if (axisPts.length > 1) tubeOf(axisPts, COL.meas, 0.007, false, 0.5);

    // Messebenen
    const ringR = Math.max(0.006, 0.0045 * maxDim * U);
    // bei vielen Ebenen (Rohr) nur unterste, oberste und die mit dem größten Rundlauf beschriften
    const worst = sorted.reduce((a, b) => (b.tirMeasured > (a ? a.tirMeasured : -1) ? b : a), null);
    sorted.forEach((p, pi) => {
      const showLbl = sorted.length <= 8 || pi === 0 || pi === sorted.length - 1 || p === worst;
      const c = centerAt(p.z), R = p.dia > 0 ? p.dia / 2 : defDia / 2;
      const pts = [];
      for (let i = 0; i < 96; i++) {
        const phi = (360 * i) / 96;
        const rr = R + F * p._form(phi);
        const x = c.x + rr * Math.cos(phi * DEG), y = c.y + rr * Math.sin(phi * DEG);
        pts.push(W(x, y, p.z + hb + lift(x, y)));
      }
      const col = lam > 0.99 ? COL.after : COL.meas;
      tubeOf(pts, col, ringR, true);
      sphere(W(c.x, c.y, p.z + hb + lift(c.x, c.y)), col, ringR * 2.2);
      for (const q of p.points) {
        const rr = R + F * p._form(q.phi);
        const x = c.x + rr * Math.cos(q.phi * DEG), y = c.y + rr * Math.sin(q.phi * DEG);
        sphere(W(x, y, p.z + hb + lift(x, y)), COL.dot, ringR * 1.5);
      }
      for (const q of p.excluded || []) {
        const x = c.x + R * Math.cos(q.phi * DEG), y = c.y + R * Math.sin(q.phi * DEG);
        offMark(W(x, y, p.z + hb + lift(x, y)), ringR * 1.6);
      }
      const ecc = lam > 0.99 ? p.eccAfter : Math.hypot(p.d.x, p.d.y) * (1 - lam) + p.eccAfter * lam;
      const tir = lam > 0.99 ? p.tirAfter : p.tirMeasured;
      const lp = W(c.x + (R + F * 0.0) * 1.08, c.y, p.z + hb);
      if (showLbl) label(`${p.name.replace('Ebene ', 'E')}  RL ${mm(tir)}  e ${mm(ecc)}`, lp, lam > 0.99 ? 'l3d-after' : 'l3d-meas');
    });

    // Backen (Schieben) – 4 Stück, aktive Backen bewegen sich in der Animation mit
    if (m.jaws) {
      const R0 = radiusAt(0);
      const jw = maxDim * 0.06, jd = maxDim * 0.045, jh = Math.min(H * 0.25, maxDim * 0.07);
      for (const j of m.jaws.jaws) {
        const d = { x: Math.cos(j.angle * DEG), y: Math.sin(j.angle * DEG) };
        const travel = j.action === 'push' ? -lam * F * j.amount : j.action === 'release' ? lam * F * j.amount : 0;
        const r = R0 + jd * 0.5 + maxDim * 0.012 + travel;
        const pos = W(d.x * r, d.y * r, hb + jh / 2);
        const col = j.action === 'push' ? COL.after : j.action === 'release' ? COL.shimNeg : COL.support;
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(jw * U, jh * U, jd * U),
          new THREE.MeshStandardMaterial({ color: col, metalness: 0.5, roughness: 0.45, emissive: j.action === 'none' ? 0x000000 : col, emissiveIntensity: 0.15 }),
        );
        box.position.copy(pos);
        const sd = screenDir(j.angle);
        box.rotation.y = Math.atan2(sd.x, sd.y);
        content.add(box);
        if (j.action === 'push' && lam < 0.02) {
          const from = W(d.x * (r + maxDim * 0.2), d.y * (r + maxDim * 0.2), hb + jh / 2);
          const to = W(d.x * (r + jd * 0.6), d.y * (r + jd * 0.6), hb + jh / 2);
          const dir = to.clone().sub(from);
          content.add(new THREE.ArrowHelper(dir.clone().normalize(), from, dir.length(), COL.after, 0.14, 0.08));
        }
        const txt = j.action === 'push' ? `Backe ${deg(j.angle)}: zustellen ${mm(j.amount)}` : j.action === 'release' ? `Backe ${deg(j.angle)}: lösen ${mm(j.amount)}` : `Backe ${deg(j.angle)}`;
        const lp = W(d.x * (r + maxDim * 0.13), d.y * (r + maxDim * 0.13), hb + jh * 1.4);
        label(txt, lp, j.action === 'push' ? 'l3d-after' : j.action === 'release' ? 'l3d-neg' : 'l3d-sup');
      }
    }
    // Neigungspfeil oben
    if (m.tAbs > 0 && lam < 0.02 && m.strategy !== 'shift') {
      const top = centerAt(H);
      const dd = { x: Math.cos(m.tAngle * DEG), y: Math.sin(m.tAngle * DEG) };
      const from = W(top.x, top.y, H + hb);
      const to = W(top.x + dd.x * maxDim * 0.18, top.y + dd.y * maxDim * 0.18, H + hb);
      const dir = to.clone().sub(from);
      content.add(new THREE.ArrowHelper(dir.clone().normalize(), from, dir.length(), COL.meas, 0.12, 0.07));
      label(`neigt nach ${deg(m.tAngle)}`, to, 'l3d-meas');
    }

    // Planflächen-Messkreise (kombinierte Auswertung)
    faceRings.forEach((r, ri) => {
      const zf = Number.isFinite(r.z) && r.z > 0 ? r.z : H;
      const c = centerAt(zf);
      const rel = (phi) => (r.fit ? r.sigma * (r.fit.fitted(phi) - r.fit.c) : 0);
      const pts = [], disc = [];
      for (let i = 0; i < 96; i++) {
        const phi = (360 * i) / 96;
        const x = c.x + r.R * Math.cos(phi * DEG), y = c.y + r.R * Math.sin(phi * DEG);
        const v = W(x, y, zf + hb + lift(x, y) + F * rel(phi));
        pts.push(v);
        disc.push(v);
      }
      const col = lam > 0.99 ? COL.after : COL.fit;
      tubeOf(pts, col, ringR * 1.1, true, 0.45);
      // Flächen-Scheibe
      const cen = W(c.x, c.y, zf + hb + lift(c.x, c.y));
      const pos = [];
      for (let i = 0; i < disc.length; i++) {
        const a = disc[i], b = disc[(i + 1) % disc.length];
        pos.push(cen.x, cen.y, cen.z, a.x, a.y, a.z, b.x, b.y, b.z);
      }
      const dg = new THREE.BufferGeometry();
      dg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      dg.computeVertexNormals();
      content.add(new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false })));
      for (const q of r.points) {
        const x = c.x + r.R * Math.cos(q.phi * DEG), y = c.y + r.R * Math.sin(q.phi * DEG);
        const h0 = r.fit ? r.sigma * (q.v - r.fit.c) : 0;
        sphere(W(x, y, zf + hb + lift(x, y) + F * h0), COL.dot, ringR * 1.6);
      }
      for (const q of r.excluded || []) {
        const x = c.x + r.R * Math.cos(q.phi * DEG), y = c.y + r.R * Math.sin(q.phi * DEG);
        offMark(W(x, y, zf + hb + lift(x, y)), ringR * 1.7);
      }
      const la = (200 + ri * 40) * DEG;
      const lx = c.x + r.R * Math.cos(la), ly = c.y + r.R * Math.sin(la);
      label(`${r.name}  PL ${mm(lam > 0.99 ? r.tirAfter : r.tirBefore)}`, W(lx, ly, zf + hb + lift(lx, ly) + F * rel(la)), lam > 0.99 ? 'l3d-after' : 'l3d-fit');
    });

    addSupports(sup, null, F, hb, maxDim);
    state.center = ((H * 0.5 + hb) * U);
  }

  // ---------------------------------------------------------------- Planlauf
  function buildFace(m) {
    const rings = m.rings.filter((r) => r.valid && r.R && r.after);
    if (!rings.length) return;
    const maxR = Math.max(...rings.map((r) => r.R));
    const D = m.partDia > 0 ? m.partDia : maxR * 2 * 1.08;
    const Hp = m.partH > 0 ? m.partH : D * 0.22;
    const supR = m.supports ? Math.max(...m.supports.items.map((i) => i.R)) : 0;
    const maxDim = Math.max(D, supR * 2, Hp);
    state.U = 3.4 / maxDim;
    const U = state.U;
    const forms = rings.map((r) => Math.max(...r.after.map((q) => Math.abs(q.v - (r.after.reduce((a, b) => a + b.v, 0) / r.after.length)))));
    const maxDev = Math.max(1e-4, m.gAbs * D, ...forms);
    const F = state.factor === 'auto' ? niceFactor((0.06 * maxDim) / maxDev) : state.factor;
    state.usedFactor = F;
    const lam = state.lambda;
    const hb = maxDim * 0.045;
    const Rt = Math.max(D * 0.68, supR * 1.25);
    addTable(Rt, maxDim);
    const g = m.g;
    const sup = m.supports;
    const adjPts = sup ? sup.items : [];
    const m0 = adjPts.length ? Math.min(...adjPts.map((it) => g.x * it.x + g.y * it.y)) : -m.gAbs * D / 2;
    const a = sup ? sup.plane.a : 0;
    const bottom = (x, y) => hb + F * ((1 - lam) * (g.x * x + g.y * y) + lam * a - m0);

    // Bauteil-Zylinder (verkippt durch Scherung)
    const nA = 96;
    const cyl = new THREE.CylinderGeometry(D / 2, D / 2, Hp, nA, 1, false);
    const P = cyl.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const lx = P.getX(i), ly = P.getY(i), lz = P.getZ(i);
      // lokale Zylinder-Koordinaten -> Bauteilsystem: Winkel aus (lx, lz)
      const r = Math.hypot(lx, lz);
      const phi = Math.atan2(-lz, lx) / DEG;
      const x = r * Math.cos(phi * DEG), y = r * Math.sin(phi * DEG);
      const v = W(x, y, bottom(x, y) + (ly + Hp / 2));
      P.setXYZ(i, v.x, v.y, v.z);
    }
    cyl.computeVertexNormals();
    content.add(new THREE.Mesh(cyl, new THREE.MeshStandardMaterial({ color: COL.part, metalness: 0.55, roughness: 0.38, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })));

    // Bezugsebene (waagerecht durch Flächenmitte)
    const cTop = bottom(0, 0) + Hp;
    const refGeo = new THREE.RingGeometry(0, D * 0.62 * U, 64, 1);
    const ref = new THREE.Mesh(refGeo, new THREE.MeshBasicMaterial({ color: COL.ink, transparent: true, opacity: COL.refOpacity, side: THREE.DoubleSide, depthWrite: false }));
    ref.rotation.x = -Math.PI / 2;
    ref.position.y = cTop * U + 0.002;
    content.add(ref);
    const refEdge = [];
    for (let i = 0; i <= 96; i++) { const ph = (360 * i) / 96; refEdge.push(W(D * 0.62 * Math.cos(ph * DEG), D * 0.62 * Math.sin(ph * DEG), cTop)); }
    lineOf(refEdge, COL.ink, { dashed: true, opacity: 0.6 });
    label('waagerecht', W(D * 0.62, 0, cTop), 'l3d-axis');

    // Best-Fit-Ebene = Oberfläche
    const fitPts = [];
    for (let i = 0; i <= 96; i++) { const ph = (360 * i) / 96; const x = D * 0.55 * Math.cos(ph * DEG), y = D * 0.55 * Math.sin(ph * DEG); fitPts.push(W(x, y, bottom(x, y) + Hp)); }
    tubeOf(fitPts, COL.fit, 0.006, true, 0.4);

    // Messringe
    const ringR = Math.max(0.006, 0.0045 * maxDim * U);
    rings.forEach((r) => {
      const fit = (phi) => r.sigma * r.fit.fitted(phi); // nur für Form
      const resid = r.points.map((p) => ({ phi: p.phi, r: r.sigma * p.v - r.c - r.R * (g.x * Math.cos(p.phi * DEG) + g.y * Math.sin(p.phi * DEG)) }));
      const zFace = Number.isFinite(r.z) && r.z > 0 ? Math.min(r.z, Hp) : Hp;
      const rs = [...resid].sort((x, y) => x.phi - y.phi);
      const formAt = (phi) => {
        if (rs.length < 2) return 0;
        const aa = ((phi % 360) + 360) % 360;
        for (let i = 0; i < rs.length; i++) {
          const r1 = rs[i], r2 = rs[(i + 1) % rs.length];
          let a1 = r1.phi, a2 = r2.phi, x = aa;
          if (a2 <= a1) a2 += 360;
          if (x < a1) x += 360;
          if (x >= a1 && x <= a2) return r1.r + ((x - a1) / (a2 - a1)) * (r2.r - r1.r);
        }
        return 0;
      };
      void fit;
      const pts = [];
      for (let i = 0; i < 96; i++) {
        const ph = (360 * i) / 96;
        const x = r.R * Math.cos(ph * DEG), y = r.R * Math.sin(ph * DEG);
        pts.push(W(x, y, bottom(x, y) + zFace + F * formAt(ph) + 0.002 / U));
      }
      const col = lam > 0.99 ? COL.after : COL.meas;
      tubeOf(pts, col, ringR, true);
      for (const p of r.points) {
        const x = r.R * Math.cos(p.phi * DEG), y = r.R * Math.sin(p.phi * DEG);
        sphere(W(x, y, bottom(x, y) + zFace + F * formAt(p.phi)), COL.dot, ringR * 1.6);
      }
      for (const p of r.excluded || []) {
        const x = r.R * Math.cos(p.phi * DEG), y = r.R * Math.sin(p.phi * DEG);
        offMark(W(x, y, bottom(x, y) + zFace), ringR * 1.7);
      }
      const la = (200 + r.idx * 40) * DEG, lx = r.R * Math.cos(la), ly = r.R * Math.sin(la);
      label(`${r.name}  Ø${Math.round(r.R * 2)}  PL ${mm(lam > 0.99 ? r.tirAfter : r.tirBefore)}`, W(lx, ly, bottom(lx, ly) + zFace), lam > 0.99 ? 'l3d-after' : 'l3d-meas');
    });

    // Hoch-/Tiefpunkt
    if (lam < 0.98 && m.gAbs > 0) {
      const hx = Math.cos(m.highAngle * DEG) * D / 2, hy = Math.sin(m.highAngle * DEG) * D / 2;
      label(`HOCH ${deg(m.highAngle)}`, W(hx * 1.12, hy * 1.12, bottom(hx, hy) + Hp), 'l3d-meas');
      label(`tief ${deg(m.lowAngle)}`, W(-hx * 1.12, -hy * 1.12, bottom(-hx, -hy) + Hp), 'l3d-axis');
    }
    // Normalen
    const c0 = W(0, 0, cTop);
    const nLen = Hp * 1.4;
    lineOf([c0, W(0, 0, cTop + nLen)], COL.ink, { dashed: true, opacity: 0.7 });
    const nrm = { x: -F * (1 - lam) * g.x, y: -F * (1 - lam) * g.y };
    const nl = Math.hypot(nrm.x, nrm.y, 1);
    tubeOf([c0, W((nrm.x / nl) * nLen, (nrm.y / nl) * nLen, cTop + nLen / nl)], COL.fit, 0.01);
    label(lam > 0.99 ? 'ausgerichtet' : 'Flächennormale', W((nrm.x / nl) * nLen, (nrm.y / nl) * nLen, cTop + nLen / nl + Hp * 0.1), 'l3d-fit');

    addSupports(sup, bottom, F, hb, maxDim);
    state.center = (hb + Hp * 0.5) * U;
  }

  function applyTheme() {
    applyPalette();
    scene.background.set(COL.bg);
    hemi.color.set(COL.hemiSky); hemi.groundColor.set(COL.hemiGround); hemi.intensity = COL.hemi;
    dl.intensity = COL.sun; dl2.intensity = COL.fill;
    container.classList.toggle('viz3d-light', isLight());
  }

  function rebuild() {
    applyTheme();
    disposeGroup(content);
    content = new THREE.Group();
    scene.add(content);
    if (state.model) {
      const m = state.model;
      if (m.type === 'runout') buildRunout(m);
      else if (m.type === 'combined') {
        if (m.planes.some((p) => p.valid)) buildRunout(m);
        else if (m.faceModel) buildFace(m.faceModel);
      }
      else buildFace(state.model);
    }
    render();
  }

  let anim = null;
  const api = {
    setModel(model, { keepView = true } = {}) {
      const first = !state.model || state.model.type !== model.type;
      state.model = model;
      rebuild();
      if (first || !keepView) api.view('iso');
    },
    setFactor(f) { state.factor = f; rebuild(); },
    getFactor: () => state.usedFactor,
    setLambda(l) { state.lambda = l; rebuild(); },
    getLambda: () => state.lambda,
    setLabels(on) { state.labels = on; rebuild(); },
    play(onFrame) {
      cancelAnimationFrame(anim);
      const from = state.lambda > 0.5 ? 1 : 0, to = 1 - from, t0 = performance.now(), dur = 1800;
      const step = (now) => {
        const k = Math.min(1, (now - t0) / dur);
        const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        state.lambda = from + (to - from) * e;
        rebuild();
        onFrame && onFrame(state.lambda);
        if (k < 1) anim = requestAnimationFrame(step);
      };
      anim = requestAnimationFrame(step);
    },
    view(name) {
      const c = state.center || 0.8;
      const d = 6.3;
      const pos = {
        iso: [d * 0.22, c + d * 0.5, d * 0.85],
        front: [0, c + 0.25, d * 0.95],
        side: [d * 0.95, c + 0.25, 0],
        top: [0.0001, c + d * 1.05, 0.0001],
      }[name] || [d * 0.55, c + d * 0.42, d * 0.68];
      camera.position.set(...pos);
      controls.target.set(0, c, 0);
      controls.update();
      render();
    },
    snapshot() {
      render();
      return renderer.domElement.toDataURL('image/png');
    },
    /** Szene neu aufbauen (z. B. nach Wechsel des Farbschemas) */
    refresh() { rebuild(); },
    /**
     * Hochauflösendes Bild für den PDF-Export, mit Beschriftungen ins Bild gezeichnet.
     * Liefert ein Canvas; die Ansicht auf dem Bildschirm bleibt unverändert.
     */
    snapshotHi({ width = 1500, height = 1000 } = {}) {
      rebuild(); // aktuelles Farbschema übernehmen
      const oldSize = new THREE.Vector2();
      renderer.getSize(oldSize);
      const oldRatio = renderer.getPixelRatio();
      const oldAspect = camera.aspect;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      const out = document.createElement('canvas');
      out.width = width; out.height = height;
      const x = out.getContext('2d');
      x.drawImage(renderer.domElement, 0, 0, width, height);
      // Beschriftungen (sonst HTML-Overlay) ins Bild zeichnen
      const light = isLight();
      const colors = light
        ? { 'l3d-meas': '#c25e00', 'l3d-fit': '#0e7490', 'l3d-after': '#15803d', 'l3d-shim': '#a16207', 'l3d-neg': '#b91c1c', '': '#1f2937' }
        : { 'l3d-meas': '#ff8a00', 'l3d-fit': '#22d3ee', 'l3d-after': '#22c55e', 'l3d-shim': '#facc15', 'l3d-neg': '#ef4444', '': '#e8eef5' };
      const fs = Math.round(height / 52);
      x.font = `600 ${fs}px Inter, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
      x.textBaseline = 'middle';
      const v = new THREE.Vector3();
      const lbls = [];
      content.traverse((o) => {
        if (!o.isCSS2DObject || !o.element) return;
        o.getWorldPosition(v).project(camera);
        if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return;
        const t = o.element.textContent;
        lbls.push({ el: o.element, t, x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height, w: x.measureText(t).width + fs * 0.9, h: fs * 1.5, pri: labelPriority(o.element) });
      });
      lbls.forEach((lb) => { lb.x = Math.min(width - lb.w / 2 - 2, Math.max(lb.w / 2 + 2, lb.x)); lb.y = Math.min(height - lb.h / 2 - 2, Math.max(lb.h / 2 + 2, lb.y)); });
      const shifts = declutterLabels(lbls, fs * 0.2, { w: width, h: height });
      lbls.forEach((lb, li) => {
        if (shifts[li] === null) return;
        const px = lb.x + shifts[li].dx, py = lb.y + shifts[li].dy;
        const t = lb.t;
        const cls = [...lb.el.classList].find((c) => colors[c]) || '';
        const angle = lb.el.classList.contains('l3d-angle');
        const w = lb.w, hh = lb.h;
        if (!angle) {
          x.fillStyle = light ? 'rgba(255,255,255,.9)' : 'rgba(13,17,23,.82)';
          x.strokeStyle = light ? 'rgba(15,23,42,.18)' : 'rgba(255,255,255,.18)';
          x.lineWidth = 1;
          x.beginPath();
          if (x.roundRect) x.roundRect(px - w / 2, py - hh / 2, w, hh, fs * 0.35); else x.rect(px - w / 2, py - hh / 2, w, hh);
          x.fill(); x.stroke();
        }
        x.fillStyle = angle ? (light ? '#334155' : '#cbd5e1') : colors[cls];
        x.textAlign = 'center';
        x.fillText(t, px, py);
      });
      // zurück
      renderer.setPixelRatio(oldRatio);
      renderer.setSize(oldSize.x, oldSize.y, false);
      camera.aspect = oldAspect;
      camera.updateProjectionMatrix();
      render();
      return out;
    },
    resize,
    dispose() {
      cancelAnimationFrame(anim);
      ro.disconnect();
      disposeGroup(content);
      controls.dispose();
      renderer.dispose();
      container.innerHTML = '';
    },
  };
  resize();
  return api;
}
