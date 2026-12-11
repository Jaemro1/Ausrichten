import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitHarmonic, evenAngles, DEG, solveLinear, nelderMead } from '../src/js/core/math.js';
import { computeRunout } from '../src/js/core/runout.js';
import { computeFace, slopeFromDial } from '../src/js/core/face.js';
import { computeSupports, makeSupports } from '../src/js/core/supports.js';

const near = (a, b, tol = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} != ${b} (tol ${tol})`);

test('solveLinear', () => {
  const x = solveLinear([[2, 1], [1, 3]], [3, 5]);
  near(x[0], 0.8); near(x[1], 1.4);
  assert.equal(solveLinear([[1, 2], [2, 4]], [1, 2]), null);
});

test('fitHarmonic rekonstruiert Exzentrizität', () => {
  const pts = evenAngles(8).map((phi) => ({ phi, v: 0.1 + 0.03 * Math.cos((phi - 60) * DEG) }));
  const f = fitHarmonic(pts);
  near(f.c, 0.1); near(f.amp, 0.03); near(f.highDeg, 60, 1e-6);
  near(f.form, 0, 1e-12);
  assert.ok(f.tirMeasured <= 0.06 + 1e-12);
});

test('fitHarmonic braucht 3 Winkel', () => {
  assert.equal(fitHarmonic([{ phi: 0, v: 1 }, { phi: 180, v: 2 }]), null);
  assert.equal(fitHarmonic([{ phi: 0, v: 1 }, { phi: 360, v: 2 }, { phi: 180, v: 2 }]), null);
  assert.ok(fitHarmonic([{ phi: 0, v: 1 }, { phi: 90, v: 2 }, { phi: 180, v: 2 }]));
});

function makePlane(z, s, t, mode = 'aussen', n = 8, form = 0) {
  const sig = mode === 'innen' ? -1 : 1;
  const d = { x: s.x + t.x * z, y: s.y + t.y * z };
  const angles = evenAngles(n);
  return {
    z, dia: 400, mode, weight: 1, angles,
    values: angles.map((phi) => 0.2 + sig * (d.x * Math.cos(phi * DEG) + d.y * Math.sin(phi * DEG)) + form * Math.cos(2 * phi * DEG)),
  };
}

test('Rundlauf 1 Ebene: Versatz, Druckstelle', () => {
  const s = { x: 0.03, y: -0.04 };
  const r = computeRunout({ planes: [makePlane(100, s, { x: 0, y: 0 })], strategy: 'shift' });
  assert.ok(r.ok);
  near(r.s.x, 0.03); near(r.s.y, -0.04); near(r.sAbs, 0.05);
  near(r.planes[0].tirMeasured, 0.1, 2e-3);
  near(r.maxTirAfter, 0, 1e-9);
  near(r.pushAngle, (Math.atan2(-0.04, 0.03) / DEG + 360) % 360);
});

test('Rundlauf Innenmessung kehrt Vorzeichen um', () => {
  const s = { x: 0.02, y: 0.01 };
  const r = computeRunout({ planes: [makePlane(0, s, { x: 0, y: 0 }, 'innen')], strategy: 'shift' });
  near(r.s.x, 0.02); near(r.s.y, 0.01);
  near(r.maxTirAfter, 0, 1e-9);
});

test('Rundlauf Rohr: 12 Ebenen, Schieben + Kippen', () => {
  const s = { x: 0.05, y: 0.02 }, t = { x: -0.0001, y: 0.00005 };
  const planes = Array.from({ length: 12 }, (_, i) => makePlane(100 + i * 250, s, t, i % 3 ? 'aussen' : 'innen', 8, 0.003));
  const r = computeRunout({ planes, strategy: 'shiftTilt', criterion: 'lsq' });
  near(r.s.x, s.x, 1e-9); near(r.s.y, s.y, 1e-9);
  near(r.t.x, t.x, 1e-12); near(r.t.y, t.y, 1e-12);
  near(r.maxTirAfter, 0.006, 1e-6, 'Rest = Formfehler 2*0.003');
});

test('Rundlauf Minimax nicht schlechter als Gauß', () => {
  const planes = [makePlane(50, { x: 0.05, y: 0 }, { x: 0, y: 0 }), makePlane(300, { x: 0, y: 0.02 }, { x: 0, y: 0 }), makePlane(600, { x: -0.01, y: 0 }, { x: 0, y: 0 })];
  planes[1].values[2] += 0.02; // Ausreißer
  const a = computeRunout({ planes, strategy: 'shift', criterion: 'lsq' });
  const b = computeRunout({ planes, strategy: 'shift', criterion: 'minimax' });
  assert.ok(b.maxTirAfter <= a.maxTirAfter + 1e-9, `${b.maxTirAfter} <= ${a.maxTirAfter}`);
});

test('Rundlauf: nur eine Höhe -> Fallback Schieben', () => {
  const r = computeRunout({ planes: [makePlane(100, { x: 0.01, y: 0 }, { x: 0, y: 0 })], strategy: 'shiftTilt' });
  assert.equal(r.strategy, 'shift');
  assert.equal(r.notes.length, 1);
});

test('Auflagepunkte: Physik – Unterlegen hebt Neigung auf', () => {
  // Achse neigt sich Richtung 0° (t.x>0). Auflage auf Seite 0° anheben.
  const t = { x: 0.0002, y: 0 };
  const sup = computeSupports(makeSupports('4'), t, { defaultRadius: 200, mode: 'shim' });
  const a = sup.items.find((i) => i.angle === 0), c = sup.items.find((i) => i.angle === 180);
  near(a.dh, 0.08, 1e-9); near(c.dh, 0, 1e-12);
  assert.ok(sup.items.every((i) => i.dh >= -1e-12));
  // Neue Auflageebene hat Steigung t -> Achse kippt um -t
  near(sup.achieved.x, t.x);
});

test('Auflagepunkte: fester Punkt bleibt 0, zwei feste -> nur Queranteil', () => {
  const g = { x: 0.0001, y: 0.0001 };
  const s1 = computeSupports(makeSupports('2+1'), g, { defaultRadius: 100 });
  near(s1.items[2].dh, 0);
  const s2 = computeSupports(makeSupports('2+2'), { x: 0.0001, y: 0 }, { defaultRadius: 100 });
  // feste Punkte bei 180° und 270° -> Achse Richtung (1,1)/sqrt2 ... Queranteil
  assert.equal(s2.status, 'partial');
  near(s2.items[2].dh, 0); near(s2.items[3].dh, 0);
  const s3 = computeSupports(makeSupports('3').map((p) => ({ ...p, adjustable: false })), g, {});
  assert.equal(s3.status, 'blocked');
});

test('Auflagepunkte: Schraubensteigung', () => {
  const s = computeSupports(makeSupports('3'), { x: 0.0005, y: 0 }, { defaultRadius: 100, pitch: 2 });
  const a = s.items[0];
  near(a.turns, a.dh / 2);
  near(a.turnDeg, (a.dh / 2) * 360);
});

function makeRing(dia, g, side = 'oben', c = 0, n = 8) {
  const R = dia / 2, sig = side === 'unten' ? -1 : 1;
  const angles = evenAngles(n);
  return { dia, side, weight: 1, angles, values: angles.map((phi) => sig * (c + R * (g.x * Math.cos(phi * DEG) + g.y * Math.sin(phi * DEG)))) };
}

test('Planlauf 1 Ring', () => {
  const g = { x: 0.0001, y: -0.0001 };
  const r = computeFace({ rings: [makeRing(500, g)], supports: { list: makeSupports('3'), mode: 'shim' } });
  assert.ok(r.ok);
  near(r.g.x, g.x, 1e-12); near(r.g.y, g.y, 1e-12);
  near(r.highAngle, 315, 1e-6);
  near(r.maxTirAfter, 0, 1e-9);
  // Unterlegen auf der tiefen Seite (135°): Steigung der Auflageebene = -g
  near(r.supports.achieved.x, -g.x, 1e-12);
});

test('Planlauf 2 Ringe auf verschiedenen Höhen + unten gemessen', () => {
  const g = { x: 0.00003, y: 0.00008 };
  const r = computeFace({ rings: [makeRing(300, g, 'oben', 0.5), makeRing(900, g, 'unten', -0.3, 12)] });
  near(r.g.x, g.x, 1e-12); near(r.g.y, g.y, 1e-12);
  near(r.maxTirAfter, 0, 1e-9);
});

test('Neigung aus Messuhrdifferenz', () => {
  const g = slopeFromDial({ diff: 0.1, distance: 1000, angle: 90 });
  near(g.x, 0, 1e-12); near(g.y, 0.0001);
});

test('nelderMead findet Minimum', () => {
  const r = nelderMead((x) => (x[0] - 1) ** 2 + Math.abs(x[1] + 2), [0, 0], 0.5);
  near(r.x[0], 1, 1e-3); near(r.x[1], -2, 1e-3);
});

import { computeCombined } from '../src/js/core/combined.js';

function combinedPart({ s, t, delta = { x: 0, y: 0 } }) {
  // Rechtwinklige Planfläche zur Achse hat Steigung -t; delta = Rechtwinkligkeitsfehler
  const gf = { x: -t.x + delta.x, y: -t.y + delta.y };
  return {
    planes: [makePlane(100, s, t), makePlane(600, s, t, 'innen')],
    rings: [makeRing(800, gf, 'oben', 0.1), makeRing(400, gf, 'unten', -0.2, 12)],
    supports: { list: makeSupports('3'), mode: 'shim' },
  };
}

test('Kombiniert: rechtwinkliges Bauteil wird vollständig ausgerichtet', () => {
  const s = { x: 0.04, y: -0.01 }, t = { x: 0.0001, y: 0.00005 };
  const r = computeCombined({ ...combinedPart({ s, t }), strategy: 'shiftTilt' });
  assert.ok(r.ok);
  near(r.s.x, s.x, 1e-9); near(r.s.y, s.y, 1e-9);
  near(r.g.x, t.x, 1e-12); near(r.g.y, t.y, 1e-12);
  near(r.maxRunAfter, 0, 1e-9); near(r.maxFaceAfter, 0, 1e-9);
  near(r.conflictPerMeter, 0, 1e-9);
  // Auflageebene kippt um t (Seite der Neigung anheben)
  near(r.supports.achieved.x, t.x, 1e-12);
});

test('Kombiniert: Rechtwinkligkeitsfehler -> Kompromiss, Priorität wirkt', () => {
  const s = { x: 0.02, y: 0 }, t = { x: 0.0001, y: 0 }, delta = { x: 0.0001, y: 0 };
  const base = combinedPart({ s, t, delta });
  const bal = computeCombined({ ...base, priority: 'balanced' });
  const run = computeCombined({ ...base, priority: 'runout' });
  const fac = computeCombined({ ...base, priority: 'face' });
  near(bal.conflictPerMeter, 0.1, 1e-9);
  assert.ok(run.maxRunAfter < bal.maxRunAfter && bal.maxRunAfter < fac.maxRunAfter);
  assert.ok(fac.maxFaceAfter < bal.maxFaceAfter && bal.maxFaceAfter < run.maxFaceAfter);
  const mm = computeCombined({ ...base, criterion: 'minimax' });
  assert.ok(Math.max(mm.maxRunAfter, mm.maxFaceAfter) <= Math.max(bal.maxRunAfter, bal.maxFaceAfter) + 1e-9);
});

test('Kombiniert: nur Planlauf -> nur Kippen, nur Schieben lässt Fläche unverändert', () => {
  const g = { x: 0.00005, y: 0 };
  const r = computeCombined({ planes: [], rings: [makeRing(600, g)], strategy: 'shiftTilt' });
  assert.equal(r.strategy, 'tilt');
  near(r.g.x, -g.x, 1e-12);
  const part = combinedPart({ s: { x: 0.03, y: 0 }, t: { x: 0.0001, y: 0 } });
  const sh = computeCombined({ ...part, strategy: 'shift' });
  near(sh.g.x, 0, 1e-12);
  near(sh.maxFaceAfter, sh.maxFaceBefore, 1e-12);
});

import { computeJaws } from '../src/js/core/jaws.js';

test('Backen: Zerlegung auf 0/90/180/270 und 45er-Lage', () => {
  const s = { x: 0.03, y: -0.04 };
  const j = computeJaws(s, 0);
  const by = (a) => j.jaws.find((x) => Math.abs(x.angle - a) < 1e-9);
  near(by(0).amount, 0.03); assert.equal(by(0).action, 'push'); assert.equal(by(180).action, 'release');
  near(by(270).amount, 0.04); assert.equal(by(270).action, 'push'); assert.equal(by(90).action, 'release');
  // Summe der Backenbewegungen = -s
  const move = (jj) => jj.pushes.reduce((m, p) => ({ x: m.x - p.amount * Math.cos(p.angle * DEG), y: m.y - p.amount * Math.sin(p.angle * DEG) }), { x: 0, y: 0 });
  let m = move(j); near(m.x, -s.x, 1e-12); near(m.y, -s.y, 1e-12);
  const j45 = computeJaws(s, 45);
  m = move(j45); near(m.x, -s.x, 1e-12); near(m.y, -s.y, 1e-12);
  assert.ok(j45.pushes.every((p) => [45, 135, 225, 315].includes(Math.round(p.angle))));
  // genau auf einer Backenachse -> nur eine Backe
  assert.equal(computeJaws({ x: 0, y: 0.05 }, 0).pushes.length, 1);
});

import { toggleOff, activePoints } from '../src/js/core/points.js';

test('Ausgeblendete Messpunkte (Bohrung) werden nicht berücksichtigt', () => {
  const s = { x: 0.03, y: 0.01 };
  const pl = makePlane(100, s, { x: 0, y: 0 });
  const clean = computeRunout({ planes: [structuredClone(pl)], strategy: 'shift' });
  pl.values[3] += 0.5; // Loch / Ausreißer bei 135°
  const bad = computeRunout({ planes: [structuredClone(pl)], strategy: 'shift' });
  assert.ok(Math.abs(bad.s.x - s.x) > 0.01);
  assert.ok(toggleOff(pl, 135).ok);
  const fixed = computeRunout({ planes: [pl], strategy: 'shift' });
  near(fixed.s.x, s.x, 1e-9); near(fixed.s.y, s.y, 1e-9);
  near(fixed.maxTirAfter, clean.maxTirAfter, 1e-9);
  assert.equal(fixed.planes[0].excluded.length, 1);
  assert.equal(fixed.planes[0].points.length, 7);
  // Wieder einblenden
  assert.ok(toggleOff(pl, 135).ok);
  assert.equal(activePoints(pl).length, 8);
});

test('Ausblenden: Minimum 3 aktive Punkte, Planlauf ebenfalls', () => {
  const pl = makePlane(0, { x: 0.01, y: 0 }, { x: 0, y: 0 }, 'aussen', 4);
  assert.ok(toggleOff(pl, 0).ok);
  const r = toggleOff(pl, 90);
  assert.equal(r.ok, false);
  assert.equal(activePoints(pl).length, 3);
  const g = { x: 0.0001, y: 0 };
  const ring = makeRing(500, g);
  ring.values[2] += 0.3;
  toggleOff(ring, ring.angles[2]);
  const f = computeFace({ rings: [ring] });
  near(f.g.x, g.x, 1e-12); near(f.g.y, 0, 1e-12);
});

// ---- Feder-Hilfen (UI)
import { project, rubberband } from '../src/js/ui/spring.js';
test('Momentum-Projektion und Gummiband', () => {
  assert.ok(Math.abs(project(1000) - 499) < 1);          // 1000 px/s -> ca. 0,5 m Restweg bei 0,998
  assert.equal(project(0), 0);
  assert.ok(project(-800) < 0);
  const d = 300;
  const r1 = rubberband(100, d), r2 = rubberband(1000, d), r3 = rubberband(1e7, d);
  assert.ok(r1 > 0 && r1 < 100);                       // gebremst
  assert.ok(r2 > r1 && r3 < d);                        // monoton, aber nie über die Abmessung
  assert.ok(Math.abs(rubberband(-100, d) + r1) < 1e-12); // symmetrisch
});

// ---- Rohr: Messtabelle Z × Winkel
import { newTubeState, tubePlanes, newRow, generateRows, nextZ, usedHeight, TUBE_EXAMPLE } from '../src/js/core/tube.js';
import { computeRunout as runoutForTube } from '../src/js/core/runout.js';
test('Rohr: Z-Umrechnung, Zeilen erzeugen und bekannte Achse zurückrechnen', () => {
  const st = newTubeState();
  st.zTop = 0; st.height = 4400;
  // Achse: Versatz 0,3 mm in x an der Auflage, Neigung 0,1 mm/m nach 90°
  const s = { x: 0.3, y: 0 }, t = { x: 0, y: 0.0001 };
  st.rows = [0, -1000, -2200, -3500, -4400].map((z) => {
    const zb = 4400 + z;
    const d = { x: s.x + t.x * zb, y: s.y + t.y * zb };
    return { ...newRow(z, 4), values: st.angles.map((phi) => 1 + d.x * Math.cos(phi * Math.PI / 180) + d.y * Math.sin(phi * Math.PI / 180)) };
  });
  const pl = tubePlanes(st);
  assert.deepEqual(pl.map((p) => p.z), [4400, 3400, 2200, 900, 0]);
  const r = runoutForTube({ planes: pl, strategy: 'shiftTilt', criterion: 'lsq' });
  assert.ok(Math.abs(r.s.x - 0.3) < 1e-9 && Math.abs(r.s.y) < 1e-9);
  assert.ok(Math.abs(r.t.y - 0.0001) < 1e-12 && Math.abs(r.t.x) < 1e-12);
  assert.ok(r.maxTirAfter < 1e-9);
  // Tiefe positiv statt Z−
  const st2 = { ...st, zDir: 'depth', rows: st.rows.map((x) => ({ ...x, z: -x.z })) };
  assert.deepEqual(tubePlanes(st2).map((p) => p.z), [4400, 3400, 2200, 900, 0]);
  // ohne Bauteilhöhe: tiefste Zeile = Unterkante
  assert.equal(usedHeight({ ...st, height: null }), 4400);
  // Zeilen erzeugen mit Schritt 1000 -> 0, -1000, …, -4000, -4400
  const st3 = newTubeState(); st3.height = 4400;
  generateRows(st3, 1000);
  assert.deepEqual(st3.rows.map((x) => x.z), [0, -1000, -2000, -3000, -4000, -4400]);
  assert.equal(nextZ(st3), -4800);
});

test('Rohr-Beispiel: Rest-Hinweis nennt Krümmung und schlechter werdende Messhöhen', () => {
  const st = newTubeState();
  st.zTop = 0; st.height = 4400;
  st.rows = TUBE_EXAMPLE.map(([z, v]) => ({ ...newRow(z, 4), values: [...v] }));
  const r = runoutForTube({ planes: tubePlanes(st), strategy: 'shiftTilt', criterion: 'lsq' });
  const tip = runoutInstructions(r).find((s) => /Kontrollmessung/.test(s.title)).tip;
  assert.match(tip, /Krümmung/);
  assert.doesNotMatch(tip, /Formfehler/);
  assert.match(tip, /An 5 von 16 Messhöhen/);
});

import { runoutInstructions } from '../src/js/core/instructions.js';
import { declutterLabels } from '../src/js/viz/scene3d.js';
test('3D-Beschriftungen: Überlappung wird aufgelöst, unwichtige ausgeblendet', () => {
  const items = [
    { x: 50, y: 50, w: 60, h: 16, pri: 3 },
    { x: 55, y: 52, w: 60, h: 16, pri: 3 },
    { x: 52, y: 50, w: 20, h: 16, pri: 0 },
  ];
  const out = declutterLabels(items, 2, { w: 200, h: 200 });
  assert.deepEqual(out[0], { dx: 0, dy: 0 });
  assert.ok(out[1] && (Math.abs(out[1].dy) >= 16 || Math.abs(out[1].dx) >= 30));
  assert.equal(out[2], null);
});
