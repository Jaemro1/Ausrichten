// Abbildung Bauteilwinkel -> Bildschirm (Draufsicht). y zeigt nach unten.
import { DEG } from '../core/math.js';
import { getSettings } from '../core/store.js';

const OFF = { top: 0, right: 90, bottom: 180, left: 270 };

export function orientation() {
  const st = getSettings();
  return { off: (OFF[st.zeroAt] ?? 0) * DEG, dir: st.clockwise ? 1 : -1 };
}

/** Einheitsvektor auf dem Bildschirm für Bauteilwinkel phi (Grad) */
export function screenDir(phi, o = orientation()) {
  const psi = o.off + o.dir * phi * DEG;
  return { x: Math.sin(psi), y: -Math.cos(psi) };
}

/** Vektor im Bauteilsystem (x = cos, y = sin) -> Bildschirmvektor */
export function vecToScreen(vx, vy, o = orientation()) {
  const so = Math.sin(o.off), co = Math.cos(o.off);
  return { x: so * vx + o.dir * co * vy, y: -(co * vx - o.dir * so * vy) };
}
