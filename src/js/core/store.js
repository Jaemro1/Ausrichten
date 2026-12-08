// Einstellungen und gespeicherte Protokolle (localStorage).

const SETTINGS_KEY = 'ausrichten.settings.v1';
const PROTO_KEY = 'ausrichten.protocols.v1';
const DRAFT_KEY = 'ausrichten.draft.v1.';

export const DEFAULT_SETTINGS = {
  unit: 'mm', // mm | hundredth | um
  decimals: 3,
  clockwise: false, // Winkelrichtung in der Draufsicht: gegen Uhrzeigersinn (C+)
  zeroAt: 'right', // 0° bei 3 Uhr; top | right | bottom | left
  jawOffset: 0, // Backen bei 0/90/180/270 (45 -> 45/135/225/315)
  orientVersion: 2,
  keypad: 'auto', // auto | on | off
  defaultPoints: 8,
  defaultSupports: '3',
  theme: 'dark',
};

function read(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}
function write(key, v) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* Speicher voll oder gesperrt */
  }
}

const listeners = new Set();
let settings = (() => {
  const stored = read(SETTINGS_KEY, {});
  // Migration: Werkstatt-Standard 0° rechts (3 Uhr), gegen Uhrzeigersinn
  if ((stored.orientVersion || 1) < 2) {
    delete stored.clockwise;
    delete stored.zeroAt;
    stored.orientVersion = 2;
  }
  return { ...DEFAULT_SETTINGS, ...stored };
})();

export const getSettings = () => settings;
export function setSettings(patch) {
  settings = { ...settings, ...patch };
  write(SETTINGS_KEY, settings);
  listeners.forEach((fn) => fn(settings));
}
export function onSettings(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function listProtocols() {
  return read(PROTO_KEY, []).sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
}
export function saveProtocol(state, name) {
  const list = read(PROTO_KEY, []);
  const id = state.protocolId || `p${Date.now().toString(36)}`;
  const entry = { id, name: name || state.meta?.bauteil || 'Messung', kind: state.kind, savedAt: new Date().toISOString(), state: { ...state, protocolId: id } };
  const i = list.findIndex((x) => x.id === id);
  if (i >= 0) list[i] = entry; else list.push(entry);
  write(PROTO_KEY, list);
  return entry;
}
export function getProtocol(id) {
  return read(PROTO_KEY, []).find((x) => x.id === id) || null;
}
export function deleteProtocol(id) {
  write(PROTO_KEY, read(PROTO_KEY, []).filter((x) => x.id !== id));
}
export function importProtocols(arr) {
  const list = read(PROTO_KEY, []);
  for (const e of arr) if (e && e.id && e.state && !list.some((x) => x.id === e.id)) list.push(e);
  write(PROTO_KEY, list);
}

export const loadDraft = (key) => read(DRAFT_KEY + key, null);
export const saveDraft = (key, state) => write(DRAFT_KEY + key, state);
export const clearDraft = (key) => {
  try { localStorage.removeItem(DRAFT_KEY + key); } catch { /* */ }
};
