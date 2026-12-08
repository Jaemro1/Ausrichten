// Handlungsanweisungen in Werkersprache.
import { mm, deg, fmtNum, clockOf } from './format.js';

const at = (a) => {
  const c = clockOf(a);
  return c ? `${deg(a)} (${c})` : deg(a);
};

const TINY = 0.0005; // mm – darunter keine Aktion nötig

function supportSteps(sup) {
  if (!sup) return [];
  return sup.items
    .filter((it) => it.adjustable)
    .map((it) => {
      const turn = it.turns !== null && Math.abs(it.dh) >= TINY ? ` ≈ ${fmtNum(Math.abs(it.turns), 2)} Umdrehung(en) (${fmtNum(Math.abs(it.turnDeg), 0)}°)` : '';
      if (Math.abs(it.dh) < TINY) return { kind: 'sup', label: it.label, text: `Punkt ${it.label} (${deg(it.angle)}): nicht verändern` };
      return {
        kind: 'sup', label: it.label, up: it.dh > 0,
        text: `Punkt ${it.label} (${deg(it.angle)}): ${it.dh > 0 ? 'anheben / unterlegen' : 'absenken'} um ${mm(Math.abs(it.dh))} mm${turn}`,
      };
    });
}

export function runoutInstructions(res) {
  if (!res || !res.ok) return [];
  const steps = [];
  const doTilt = res.strategy !== 'shift' && res.tAbs * Math.max(res.zTop, 1) >= TINY;
  const doShift = res.strategy !== 'tilt' && res.sAbs >= TINY;
  const valid = res.planes.filter((p) => p.valid);
  const ref = [...valid].sort((a, b) => a.z - b.z)[0];

  if (!doTilt && !doShift) {
    steps.push({ title: 'Kein Ausrichten nötig', lines: [`Der Best-Fit-Versatz ist kleiner als ${mm(TINY)} mm.`] });
  }
  if (doTilt) {
    const lines = [
      `Die Bauteilachse neigt sich Richtung ${at(res.tAngle)} um ${fmtNum(res.tPerMeter, 3)} mm/m – das sind ${mm(res.tAbs * res.zTop)} mm auf ${fmtNum(res.zTop, 0)} mm Höhe.`,
    ];
    const sub = supportSteps(res.supports);
    if (sub.length) lines.push('Auflagepunkte verstellen (Seite, zu der sich das Bauteil neigt, anheben):');
    else lines.push(`Auf der Seite ${deg(res.tAngle)} anheben bzw. gegenüber (${deg((res.tAngle + 180) % 360)}) absenken.`);
    steps.push({
      title: '1. Kippen',
      lines,
      items: sub,
      tip: 'Kontrolle: Messuhr senkrecht auf das Bauteil über dem Auflagepunkt setzen, auf 0 stellen und um den angegebenen Wert verstellen.',
      warn: res.supports && res.supports.note ? res.supports.note : null,
    });
  }
  if (doShift) {
    const sign = ref.sigma > 0 ? '−' : '+';
    steps.push({
      title: `${doTilt ? '2' : '1'}. Schieben`,
      lines: [
        `Markierung ${at(res.pushAngle)} zur Messuhr drehen – Messuhr an ${ref.name} (z = ${fmtNum(ref.z, 0)} mm, ${ref.sigma > 0 ? 'außen' : 'innen'}).`,
        'Messuhr auf 0 stellen.',
        `Bauteil an dieser Stelle Richtung Tischmitte drücken, bis die Messuhr ${sign}${mm(res.sAbs)} mm anzeigt.`,
      ],
      big: `${mm(res.sAbs)} mm bei ${deg(res.pushAngle)}`,
      tip: `Das Bauteil bewegt sich dabei Richtung ${deg(res.moveAngle)}.${doTilt ? ' Erst kippen, dann schieben.' : ''}`,
    });
  }
  const n = steps.length + (doTilt || doShift ? 1 : 0);
  if (doTilt || doShift) {
    steps.push({
      title: `${n}. Kontrollmessung`,
      lines: valid.map((p) => `${p.name}: erwarteter Rundlauf ${mm(p.tirAfter)} mm (vorher ${mm(p.tirMeasured)} mm)`),
      tip: valid.some((p) => p.form > 0.5 * p.tirMeasured && p.form > 0.005)
        ? 'Der verbleibende Rundlauf ist überwiegend Formfehler (Unrundheit) und lässt sich durch Ausrichten nicht verbessern.'
        : null,
    });
  }
  res.notes.forEach((nt) => steps.unshift({ title: 'Hinweis', lines: [nt], note: true }));
  return steps;
}

export function faceInstructions(res) {
  if (!res || !res.ok) return [];
  const steps = [];
  const valid = res.rings.filter((r) => r.valid && r.after);
  const maxD = Math.max(...valid.map((r) => r.R * 2));
  if (res.gAbs * maxD < TINY) {
    steps.push({ title: 'Kein Ausrichten nötig', lines: ['Die Schieflage ist vernachlässigbar.'] });
    return steps;
  }
  steps.push({
    title: '1. Lage der Fläche',
    lines: [
      `Hochpunkt bei ${at(res.highAngle)}, Tiefpunkt bei ${deg(res.lowAngle)}.`,
      `Neigung ${fmtNum(res.gPerMeter, 3)} mm/m → ${mm(res.gAbs * maxD)} mm Höhenunterschied über Ø ${fmtNum(maxD, 0)} mm.`,
    ],
  });
  const sub = supportSteps(res.supports);
  steps.push({
    title: '2. Auflagepunkte verstellen',
    lines: sub.length ? ['Tiefe Seite anheben bzw. hohe Seite absenken:'] : [`Tiefe Seite (${deg(res.lowAngle)}) unterlegen.`],
    items: sub,
    tip: 'Kontrolle: Messuhr über dem Auflagepunkt auf 0 stellen und um den angegebenen Wert verstellen.',
    warn: res.supports && res.supports.note ? res.supports.note : null,
  });
  steps.push({
    title: '3. Kontrollmessung',
    lines: valid.map((r) => `${r.name} (Ø ${fmtNum(r.R * 2, 0)}): erwarteter Planlauf ${mm(r.tirAfter)} mm (vorher ${mm(r.tirBefore)} mm)`),
    tip: valid.some((r) => r.tirAfter > 0.5 * r.tirBefore && r.tirAfter > 0.005)
      ? 'Der Rest ist Formfehler (Welligkeit / Schirmung) der Fläche und lässt sich durch Kippen nicht beseitigen.'
      : null,
  });
  return steps;
}
