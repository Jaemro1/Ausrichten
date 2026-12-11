// Unterbrechbare Feder-Animationen (Fluid Interfaces).
//
// Feder über Ansprechzeit (response, s) und Dämpfungsgrad (dampingRatio) beschrieben – wie bei SwiftUI:
//   Steifigkeit k = (2π / response)², Dämpfung c = 4π · ζ / response, Masse 1.
// Eine laufende Feder kann jederzeit ein neues Ziel bekommen; Position und Geschwindigkeit bleiben erhalten.
// Bei prefers-reduced-motion springen Federn direkt ins Ziel.

const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reducedMotion = () => !!(mq && mq.matches);

/** Endpunkt einer Wurfbewegung (Momentum-Projektion wie UIScrollView). velocity in px/s. */
export function project(velocity, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Gummiband: über die Grenze hinaus wird die Bewegung zunehmend gebremst (wie iOS). */
export function rubberband(overshoot, dimension, c = 0.55) {
  const s = Math.sign(overshoot), x = Math.abs(overshoot);
  return s * (1 - 1 / ((x * c) / dimension + 1)) * dimension;
}

/** Geschwindigkeit aus den letzten Zeigerpositionen (px/s), robust gegen einzelne Ausreißer. */
export function velocityTracker() {
  let samples = [];
  return {
    reset() { samples = []; },
    add(v, t = performance.now()) {
      samples.push({ v, t });
      while (samples.length > 2 && t - samples[0].t > 100) samples.shift();
    },
    get(now = performance.now()) {
      if (samples.length < 2) return 0;
      if (now - samples[samples.length - 1].t > 60) return 0; // Finger angehalten -> kein Schwung
      const a = samples[0], b = samples[samples.length - 1];
      const dt = (b.t - a.t) / 1000;
      return dt > 0 ? (b.v - a.v) / dt : 0;
    },
  };
}

/**
 * @param {number} value Startwert
 * @param {(v:number)=>void} onUpdate wird pro Frame aufgerufen
 * @param {object} cfg { response = 0.4, dampingRatio = 0.85 }
 */
export function spring(value, onUpdate, cfg = {}) {
  let x = value, v = 0, target = value, raf = 0, last = 0, done = null;
  let k, c;
  const setCfg = ({ response = 0.4, dampingRatio = 0.85 } = {}) => {
    k = (2 * Math.PI / response) ** 2;
    c = (4 * Math.PI * dampingRatio) / response;
  };
  setCfg(cfg);

  const settle = () => {
    x = target; v = 0; raf = 0;
    onUpdate(x);
    const d = done; done = null;
    if (d) d();
  };
  const frame = (now) => {
    let dt = Math.min(0.064, (now - last) / 1000); // Tab im Hintergrund: keine Riesensprünge
    last = now;
    // halb-implizites Euler in kleinen Teilschritten -> stabil auch bei hoher Steifigkeit
    const n = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = -k * (x - target) - c * v;
      v += a * h;
      x += v * h;
    }
    if (Math.abs(v) < 0.5 && Math.abs(x - target) < 0.3) return settle();
    onUpdate(x);
    raf = requestAnimationFrame(frame);
  };

  return {
    get value() { return x; },
    get velocity() { return v; },
    get target() { return target; },
    get running() { return raf !== 0; },
    /** Neues Ziel – unterbricht eine laufende Bewegung nahtlos. velocity (px/s) optional übernehmen. */
    to(t, { velocity, response, dampingRatio, onDone } = {}) {
      setCfg({ response: response ?? cfg.response, dampingRatio: dampingRatio ?? cfg.dampingRatio });
      target = t;
      if (velocity !== undefined) v = velocity;
      done = onDone || null;
      if (reducedMotion()) { if (raf) cancelAnimationFrame(raf); return settle(); }
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    },
    /** Sofort setzen (z. B. beim direkten Ziehen) – stoppt die Feder. */
    set(t) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0; x = t; target = t; v = 0; done = null;
      onUpdate(x);
    },
    stop() { if (raf) cancelAnimationFrame(raf); raf = 0; v = 0; done = null; },
  };
}

/**
 * Sofortiges Drück-Feedback für Tasten/Buttons: Klasse 'pressed' bei pointerdown (ohne Verzögerung),
 * entfernt bei Loslassen, Abbrechen oder wenn der Finger die Taste verlässt.
 */
export function pressable(el) {
  const up = () => el.classList.remove('pressed');
  el.addEventListener('pointerdown', () => el.classList.add('pressed'));
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', up);
  return el;
}
