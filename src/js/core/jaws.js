// Schieben mit 4 Backen (Standard bei 0°, 90°, 180°, 270°; Startwinkel einstellbar, z. B. 45°).
//
// Eine Backe bei Winkel a drückt radial zur Tischmitte und bewegt das Bauteil in Richtung -u(a).
// Gesucht ist die Bewegung -s (s = Versatz des Bauteilmittelpunkts). Zerlegung auf die beiden Backenachsen:
//   s = (s·u(a0)) u(a0) + (s·u(a0+90)) u(a0+90)
// Positiver Anteil -> Backe bei a zustellen, die gegenüberliegende Backe (a+180) um denselben Betrag lösen.
// Negativer Anteil -> umgekehrt.

import { DEG, normAngle } from './math.js';

export const JAW_PRESETS = [
  [0, '0° / 90° / 180° / 270°'],
  [45, '45° / 135° / 225° / 315°'],
];

export function jawAngles(offset = 0) {
  return [0, 1, 2, 3].map((k) => normAngle(offset + 90 * k));
}

/**
 * @param {{x:number,y:number}} s Versatz, der weggeschoben werden soll
 * @param {number} offset Winkel der ersten Backe
 * @returns {{ jaws: Array<{angle, amount, action:'push'|'release'|'none'}>, pushes: Array, total }}
 */
export function computeJaws(s, offset = 0) {
  const angles = jawAngles(offset);
  const jaws = angles.map((angle) => ({ angle, amount: 0, action: 'none' }));
  for (let k = 0; k < 2; k++) {
    const a = angles[k];
    const comp = s.x * Math.cos(a * DEG) + s.y * Math.sin(a * DEG);
    const amt = Math.abs(comp) < 5e-7 ? 0 : Math.abs(comp);
    if (amt === 0) continue;
    const pushIdx = comp > 0 ? k : k + 2;
    const relIdx = comp > 0 ? k + 2 : k;
    jaws[pushIdx].amount = amt; jaws[pushIdx].action = 'push';
    jaws[relIdx].amount = amt; jaws[relIdx].action = 'release';
  }
  const pushes = jaws.filter((j) => j.action === 'push').sort((a, b) => b.amount - a.amount);
  return { offset: normAngle(offset), jaws, pushes, total: Math.hypot(s.x, s.y) };
}
