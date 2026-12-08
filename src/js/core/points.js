// Messpunkte einer Ebene / eines Messkreises – mit ausgeblendeten Punkten (z. B. Bohrung getroffen).
// item.off = Liste der ausgeblendeten Winkel (Grad). Messwerte bleiben erhalten.

export const MIN_ACTIVE = 3;

const same = (a, b) => Math.abs(((a - b + 540) % 360) - 180) < 1e-6;

export function isOff(item, phi) {
  return Array.isArray(item.off) && item.off.some((a) => same(a, phi));
}

const filled = (v) => v !== null && v !== undefined && Number.isFinite(v);

/** aktive (berücksichtigte) Messpunkte */
export function activePoints(item) {
  const pts = [];
  item.angles.forEach((phi, k) => {
    if (filled(item.values[k]) && !isOff(item, phi)) pts.push({ phi, v: item.values[k] });
  });
  return pts;
}

/** ausgeblendete Messpunkte mit Wert */
export function excludedPoints(item) {
  const pts = [];
  item.angles.forEach((phi, k) => {
    if (filled(item.values[k]) && isOff(item, phi)) pts.push({ phi, v: item.values[k] });
  });
  return pts;
}

/**
 * Ausblenden/Einblenden umschalten. Gibt {ok, off, reason} zurück; bei ok wird item.off geändert.
 * Ausblenden nur, wenn danach noch mindestens MIN_ACTIVE gefüllte Punkte aktiv bleiben.
 */
export function toggleOff(item, phi) {
  const off = isOff(item, phi);
  if (off) {
    item.off = item.off.filter((a) => !same(a, phi));
    return { ok: true, off: false };
  }
  const k = item.angles.findIndex((a) => same(a, phi));
  const hasValue = k >= 0 && filled(item.values[k]);
  if (hasValue && activePoints(item).length <= MIN_ACTIVE) {
    return { ok: false, off: false, reason: `Mindestens ${MIN_ACTIVE} Messpunkte müssen berücksichtigt bleiben.` };
  }
  item.off = [...(item.off || []), phi];
  return { ok: true, off: true };
}

/** ausgeblendete Winkel auf neue Winkelteilung übertragen (nur Winkel, die es weiter gibt) */
export function remapOff(item, newAngles) {
  item.off = (item.off || []).filter((a) => newAngles.some((b) => same(a, b)));
}
