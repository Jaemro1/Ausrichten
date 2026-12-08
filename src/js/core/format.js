import { getSettings } from './store.js';

// Zahlen lesen/schreiben (deutsches Komma), Einheiten für Messuhrwerte.

export const UNITS = {
  mm: { label: 'mm', factor: 1, decimals: 3, step: 0.01, hint: 'z. B. 0,11' },
  hundredth: { label: '1/100 mm', factor: 100, decimals: 1, step: 1, hint: 'z. B. 11 = 0,11 mm' },
  um: { label: 'µm', factor: 1000, decimals: 0, step: 1, hint: 'z. B. 110 = 0,11 mm' },
};

/** Text -> Zahl. Akzeptiert "0,11", ".11", ",11", "-0.05", "−5", "+3". Leer -> null, ungültig -> NaN */
export function parseNum(text) {
  if (text === null || text === undefined) return null;
  let s = String(text).trim().replace(/\s+/g, '').replace(/[−–]/g, '-');
  if (s === '' || s === '-' || s === '+') return null;
  s = s.replace(',', '.');
  if (/^[+-]?\.\d+$/.test(s)) s = s.replace('.', '0.');
  if (!/^[+-]?\d+(\.\d*)?$/.test(s)) return NaN;
  return parseFloat(s);
}

export function fmtNum(v, decimals = 3, { sign = false, trim = false } = {}) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  let r = Math.abs(v) < 0.5 * 10 ** -decimals ? 0 : v;
  let s = r.toFixed(decimals);
  if (trim && s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  s = s.replace('.', ',').replace('-', '−');
  if (sign && r > 0) s = '+' + s;
  return s;
}

/** Ergebnis in mm formatieren */
export const mm = (v, opts = {}) => fmtNum(v, opts.decimals ?? 3, opts);

export const deg = (a, decimals = 0) => `${fmtNum(a, decimals, { trim: true })}°`;

/** mm-Wert -> Text in Eingabeeinheit */
export function toUnitText(vmm, unitKey) {
  if (vmm === null || vmm === undefined || !Number.isFinite(vmm)) return '';
  const u = UNITS[unitKey] || UNITS.mm;
  const v = vmm * u.factor;
  return fmtNum(v, u.decimals + 1, { trim: true });
}

/** Text in Eingabeeinheit -> mm */
export function fromUnitText(text, unitKey) {
  const v = parseNum(text);
  if (v === null || Number.isNaN(v)) return v;
  return v / (UNITS[unitKey] || UNITS.mm).factor;
}

const OFFS = { top: 0, right: 90, bottom: 180, left: 270 };
/** Uhrzeit-Angabe zum Winkel als Merkhilfe – passend zur eingestellten Lage von 0° und Drehrichtung */
export function clockOf(angle) {
  const st = getSettings();
  const psi = (OFFS[st.zeroAt] ?? 90) + (st.clockwise ? 1 : -1) * angle; // im Uhrzeigersinn ab 12 Uhr
  const h = ((Math.round(psi / 30) % 12) + 12) % 12;
  return `${h === 0 ? 12 : h} Uhr`;
}
