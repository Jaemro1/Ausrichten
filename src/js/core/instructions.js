// Handlungsanweisungen in Werkersprache.
import { mm, deg, fmtNum, clockOf } from './format.js';

const at = (a) => {
  const c = clockOf(a);
  return c ? `${deg(a)} (${c})` : deg(a);
};

const TINY = 0.0005; // mm – darunter keine Aktion nötig

/** Schiebe-Schritt: Aufteilung auf die 4 Backen (gegenüberliegende Backe lösen, Backe zustellen) */
function jawShiftStep(res, ref, title, extraTip = '') {
  const j = res.jaws;
  const sign = ref.sigma > 0 ? '−' : '+';
  const items = [];
  for (const p of j.pushes) {
    if (p.amount < TINY / 2) continue;
    const opp = j.jaws.find((x) => x.action === 'release' && Math.abs(((x.angle - p.angle + 540) % 360) - 180) < 1e-6);
    if (opp) items.push({ up: false, text: `Backe ${at(opp.angle)}: um ${mm(opp.amount)} mm lösen` });
    items.push({ up: true, text: `Backe ${at(p.angle)}: zustellen um ${mm(p.amount)} mm – Messuhr zeigt danach ${sign}${mm(p.amount)} mm` });
  }
  const others = j.jaws.filter((x) => x.action === 'none').map((x) => deg(x.angle));
  return {
    title,
    lines: [
      `Messuhr an ${ref.zLabel ? ref.zLabel : `${ref.name} (z = ${fmtNum(ref.z, 0)} mm`}${ref.zLabel ? ' (' : ', '}${ref.sigma > 0 ? 'außen' : 'innen'}).`,
      'Je Backe: Backe zur Messuhr drehen, Messuhr auf 0 stellen, erst die gegenüberliegende Backe lösen, dann zustellen.',
    ],
    items,
    big: j.pushes.filter((p) => p.amount >= TINY / 2).map((p) => `${deg(p.angle)}: ${mm(p.amount)}`).join('  ·  '),
    tip: `Gesamt ${mm(res.sAbs)} mm, Bauteil wandert Richtung ${deg(res.moveAngle)}. Die beiden Backenachsen beeinflussen sich nicht gegenseitig.${others.length ? ` Backe ${others.join(' / ')} bleibt.` : ''}${extraTip}`,
  };
}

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
  if (doShift) steps.push(jawShiftStep(res, ref, `${doTilt ? '2' : '1'}. Schieben mit Backen`, doTilt ? ' Erst kippen, dann schieben.' : ''));
  const n = steps.length + (doTilt || doShift ? 1 : 0);
  if (doTilt || doShift) {
    steps.push({
      title: `${n}. Kontrollmessung`,
      lines: valid.map((p) => `${p.name}: erwarteter Rundlauf ${mm(p.tirAfter)} mm (vorher ${mm(p.tirMeasured)} mm)`),
      tip: runoutRestTip(res, valid),
    });
  }
  res.notes.forEach((nt) => steps.unshift({ title: 'Hinweis', lines: [nt], note: true }));
  return steps;
}

/** Hinweis zum Rest nach dem Ausrichten: Krümmung (Achse nicht gerade) oder Formfehler (Unrundheit) */
function runoutRestTip(res, valid) {
  if (!valid.length) return null;
  const worst = valid.reduce((a, b) => (b.tirAfter > a.tirAfter ? b : a));
  const tips = [];
  if (worst.tirAfter > 0.005) {
    // Rest einer Ebene ≈ Formfehler + 2 × Restversatz der Achse
    if (valid.length > 1 && 2 * worst.eccAfter > worst.form) {
      tips.push(`Der verbleibende Rundlauf kommt überwiegend aus der Krümmung der Achse (größter Restversatz ${mm(worst.eccAfter)} mm bei ${worst.name}) und lässt sich durch Ausrichten nicht verbessern.`);
    } else if (valid.some((p) => p.form > 0.5 * p.tirMeasured && p.form > 0.005)) {
      tips.push('Der verbleibende Rundlauf ist überwiegend Formfehler (Unrundheit) und lässt sich durch Ausrichten nicht verbessern.');
    }
  }
  const worse = valid.filter((p) => p.tirAfter > p.tirMeasured + 0.005);
  if (valid.length > 1 && worse.length) {
    tips.push(`An ${worse.length} von ${valid.length} Messhöhen wird der Rundlauf größer (${worse.map((p) => p.name).join(', ')}) – der Best Fit gleicht über die ganze Länge aus.`
      + (res.criterion !== 'minimax' ? ' Mit dem Kriterium „Minimax“ wird stattdessen der größte Rundlauf möglichst klein.' : ''));
  }
  return tips.length ? tips.join(' ') : null;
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

export function combinedInstructions(res) {
  if (!res || !res.ok) return [];
  const steps = [];
  const validP = res.planes.filter((p) => p.valid);
  const validR = res.rings.filter((r) => r.after);
  const zRef = Math.max(res.zTop, ...validR.map((r) => r.R * 2), 1);
  const doTilt = res.strategy !== 'shift' && res.gAbs * zRef >= TINY;
  const doShift = res.strategy !== 'tilt' && res.sAbs >= TINY;
  res.notes.forEach((nt) => steps.push({ title: 'Hinweis', lines: [nt], note: true }));
  if (res.conflictPerMeter !== null && res.conflictPerMeter * zRef / 1000 >= TINY) {
    steps.push({
      title: 'Achtung: Fläche nicht rechtwinklig zur Achse',
      note: true,
      lines: [
        `Planfläche und Bauteilachse weichen um ${fmtNum(res.conflictPerMeter, 3)} mm/m von 90° ab. Rundlauf und Planlauf lassen sich deshalb nicht gleichzeitig auf null bringen.`,
        `Berechnet ist ein Kompromiss (${res.priority === 'runout' ? 'Rundlauf vorrangig' : res.priority === 'face' ? 'Planlauf vorrangig' : 'ausgewogen'}). Priorität unter „Voreinstellungen“ änderbar.`,
      ],
    });
  }
  if (!doTilt && !doShift) steps.push({ title: 'Kein Ausrichten nötig', lines: ['Schiebeweg und Kippung sind vernachlässigbar.'] });
  let n = 1;
  if (doTilt) {
    const lines = [];
    if (res.axisBefore) lines.push(`Achse: ${fmtNum(res.axisBefore.perMeter, 3)} mm/m → nachher ${fmtNum(res.axisAfter.perMeter, 3)} mm/m`);
    if (res.faceBefore) lines.push(`Planfläche: ${fmtNum(res.faceBefore.perMeter, 3)} mm/m (hoch bei ${at(res.faceBefore.highAngle)}) → nachher ${fmtNum(res.faceAfter.perMeter, 3)} mm/m`);
    const sub = supportSteps(res.supports);
    lines.push(sub.length ? 'Auflagepunkte verstellen:' : `Auf der Seite ${at(res.tAngle)} anheben bzw. gegenüber absenken (${fmtNum(res.tPerMeter, 3)} mm/m).`);
    steps.push({
      title: `${n++}. Kippen`, lines, items: sub,
      tip: 'Kontrolle: Messuhr senkrecht auf das Bauteil über dem Auflagepunkt setzen, auf 0 stellen und um den angegebenen Wert verstellen.',
      warn: res.supports && res.supports.note ? res.supports.note : null,
    });
  }
  if (doShift) {
    const ref = [...validP].sort((a, b) => a.z - b.z)[0];
    steps.push(jawShiftStep(res, ref, `${n++}. Schieben mit Backen`, ` Schieben ändert den Planlauf nicht.${doTilt ? ' Erst kippen, dann schieben.' : ''}`));
  }
  if (doTilt || doShift) {
    steps.push({
      title: `${n}. Kontrollmessung`,
      lines: [
        ...validP.map((p) => `Rundlauf ${p.name}: erwartet ${mm(p.tirAfter)} mm (vorher ${mm(p.tirMeasured)} mm)`),
        ...validR.map((r) => `Planlauf ${r.name} (Ø ${fmtNum(r.R * 2, 0)}): erwartet ${mm(r.tirAfter)} mm (vorher ${mm(r.tirBefore)} mm)`),
      ],
    });
  }
  return steps;
}
