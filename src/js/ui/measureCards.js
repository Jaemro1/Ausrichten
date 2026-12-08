// Eingabekarten für eine Rundlauf-Messebene bzw. einen Planlauf-Messkreis (von allen Rechnern genutzt).
import { h, segmented, icon, toast } from './dom.js';
import { numField } from './numfield.js';
import { dialInput } from './dialinput.js';
import { evenAngles } from '../core/math.js';
import { fmtNum, parseNum, mm, deg } from '../core/format.js';
import { isOff, toggleOff, remapOff } from '../core/points.js';

export const POINT_CHOICES = [3, 4, 6, 8, 12, 16, 24];
let uid = 1;
export const nextId = () => uid++;

export function newPlane(i, count, z, name) {
  return { id: nextId(), name: name || `Ebene ${i + 1}`, z, dia: 500, mode: 'aussen', weight: 1, count, angles: evenAngles(count), values: new Array(count).fill(null) };
}
export function newRing(i, count, dia, name) {
  return { id: nextId(), name: name || `Planlauf ${i + 1}`, dia, side: 'oben', weight: 1, z: null, count, angles: evenAngles(count), values: new Array(count).fill(null) };
}

/**
 * @param {object} item Ebene oder Messkreis (wird direkt verändert)
 * @param {object} o { kind: 'runout'|'face', changed(structural), onRemove?, faceHeight? }
 */
export function measureCard(item, o) {
  const isFace = o.kind === 'face';
  const center = h('div', { class: 'dc' }, h('div', { class: 'dc-name' }, item.name), h('div', { class: 'dc-val' }, '–'), h('div', { class: 'dc-sub' }, ''));
  let dial;
  const toggle = (phi) => {
    const r = toggleOff(item, phi);
    if (!r.ok) { toast(r.reason); return false; }
    const k = item.angles.findIndex((a) => Math.abs(a - phi) < 1e-6);
    if (k >= 0) dial.setOff(k, r.off);
    toast(r.off ? `${deg(phi)} ausgeblendet – wird nicht berechnet` : `${deg(phi)} wieder berücksichtigt`, 1600);
    o.changed();
    return true;
  };
  dial = dialInput({
    angles: item.angles, values: item.values, label: item.name, center,
    isOff: (phi) => isOff(item, phi),
    onToggle: (k) => toggle(item.angles[k]),
    onChange: (k, v) => { item.values[k] = v; o.changed(); },
  });
  const minAngles = isFace ? 2 : 3;

  const setCount = (c) => {
    const old = new Map(item.angles.map((a, k) => [a, item.values[k]]));
    item.custom = false; item.count = c; item.angles = evenAngles(c); item.values = item.angles.map((a) => old.get(a) ?? null); remapOff(item, item.angles);
    o.changed(true);
  };
  const countChips = h('div', { class: 'chips chips-sm' },
    POINT_CHOICES.map((c) => h('button', { type: 'button', class: 'chip' + (item.count === c && !item.custom ? ' on' : ''), onclick: () => setCount(c) }, String(c))),
    h('button', { type: 'button', class: 'chip' + (item.custom ? ' on' : ''), onclick: () => { item.custom = true; o.changed(true); } }, 'frei'),
  );
  const customRow = item.custom ? h('label', { class: 'field' }, h('span', {}, 'Winkel frei (mit Leerzeichen oder ; trennen)'),
    h('input', { type: 'text', class: 'txt', value: item.angles.map((a) => fmtNum(a, 1, { trim: true })).join('  '),
      onchange: (e) => {
        const arr = e.target.value.split(/[\s;]+/).map((x) => parseNum(x)).filter((x) => Number.isFinite(x)).map((x) => ((x % 360) + 360) % 360);
        const uniq = [...new Set(arr)].sort((a, b) => a - b).slice(0, 36);
        if (uniq.length >= minAngles) {
          const old = new Map(item.angles.map((a, k) => [a, item.values[k]]));
          item.angles = uniq; item.values = uniq.map((a) => old.get(a) ?? null); item.count = uniq.length; remapOff(item, uniq);
          o.changed(true);
        } else toast(`Mindestens ${minAngles} verschiedene Winkel angeben`);
      } })) : null;

  const params = isFace
    ? h('div', { class: 'plane-params' },
      h('label', { class: 'field' }, h('span', {}, 'Mess-Ø [mm]'),
        numField({ kind: 'mm', value: item.dia, label: `${item.name} Messdurchmesser`, onChange: (v) => { item.dia = v; o.changed(); } })),
      o.faceHeight
        ? h('label', { class: 'field' }, h('span', {}, 'Höhe Fläche z [mm]'),
          numField({ kind: 'mm', value: item.z, placeholder: 'oben', label: `${item.name} Höhe`, onChange: (v) => { item.z = v; o.changed(); } }))
        : null,
      h('div', { class: 'field' }, h('span', {}, 'Messuhr'),
        segmented([['oben', 'von oben'], ['unten', 'von unten']], item.side, (v) => { item.side = v; o.changed(); }, { small: true })),
      h('label', { class: 'field field-xs' }, h('span', {}, 'Gewicht'),
        numField({ kind: 'num', value: item.weight, label: `${item.name} Gewicht`, onChange: (v) => { item.weight = v ?? 1; o.changed(); } })))
    : h('div', { class: 'plane-params' },
      h('label', { class: 'field' }, h('span', {}, 'Höhe z ab Auflage [mm]'),
        numField({ kind: 'mm', value: item.z, label: `${item.name} Höhe z`, onChange: (v) => { item.z = v ?? 0; o.changed(); } })),
      h('label', { class: 'field' }, h('span', {}, 'Ø [mm]'),
        numField({ kind: 'mm', value: item.dia, label: `${item.name} Durchmesser`, placeholder: 'für 3D', onChange: (v) => { item.dia = v; o.changed(); } })),
      h('div', { class: 'field' }, h('span', {}, 'Messung'),
        segmented([['aussen', 'Außen'], ['innen', 'Innen']], item.mode, (v) => { item.mode = v; o.changed(); }, { small: true })),
      h('label', { class: 'field field-xs' }, h('span', {}, 'Gewicht'),
        numField({ kind: 'num', value: item.weight, label: `${item.name} Gewicht`, onChange: (v) => { item.weight = v ?? 1; o.changed(); } })));

  const el = h('section', { class: 'card plane-card' + (isFace ? ' face-card' : ''), 'data-plane': String(item.id) },
    h('div', { class: 'card-head' },
      h('div', { class: 'row gap' },
        o.tag ? h('span', { class: 'kind-tag ' + (isFace ? 'kt-face' : 'kt-run') }, o.tag) : null,
        h('input', { type: 'text', class: 'txt title-input', value: item.name, oninput: (e) => { item.name = e.target.value; center.querySelector('.dc-name').textContent = item.name; o.changed(); } }),
      ),
      h('div', { class: 'row gap' },
        h('button', { type: 'button', class: 'btn btn-sm', title: 'Werte löschen', onclick: () => { item.values = item.values.map(() => null); item.off = []; o.changed(true); } }, icon('reset'), 'Leeren'),
        o.onRemove ? h('button', { type: 'button', class: 'btn btn-sm btn-icon', title: 'Entfernen', onclick: o.onRemove }, icon('trash')) : null,
      ),
    ),
    params,
    h('div', { class: 'field' }, h('span', {}, 'Messpunkte'), countChips),
    customRow,
    h('div', { class: 'dial-hint' }, 'Winkel antippen = Messpunkt ausblenden (z. B. Bohrung getroffen). Nochmal antippen = wieder berücksichtigen.'),
    dial.el,
  );
  return { el, center, dial, toggle };
}

const offTxt = (r) => (r.excluded && r.excluded.length ? ` · ${r.excluded.length} ausgeblendet` : '');

/** Kreismitte und Hoch/Tief-Markierung nach einer Auswertung aktualisieren */
export function updateCard(card, item, r, kind) {
  if (!card || !r) return;
  const c = card.center;
  const vals = item.values;
  let kh = -1, kl = -1;
  vals.forEach((v, k) => { if (v === null || v === undefined || isOff(item, item.angles[k])) return; if (kh < 0 || v > vals[kh]) kh = k; if (kl < 0 || v < vals[kl]) kl = k; });
  const n = r.points.length;
  if (kind === 'runout' && r.valid) {
    c.querySelector('.dc-val').textContent = mm(r.tirMeasured);
    c.querySelector('.dc-sub').textContent = `RL gemessen · e ${mm(r.ecc)} · hoch ${deg(r.fit.highDeg)}${offTxt(r)}`;
    c.classList.add('ok');
    card.dial.mark(kh, kl);
  } else if (kind === 'face' && n >= 2 && r.R) {
    const vs = r.points.map((p) => p.v);
    c.querySelector('.dc-val').textContent = mm(Math.max(...vs) - Math.min(...vs));
    c.querySelector('.dc-sub').textContent = (r.fit ? `PL gemessen · hoch ${deg(r.highAngle ?? r.fit.highDeg)}` : 'PL gemessen') + offTxt(r);
    c.classList.toggle('ok', !!r.valid);
    card.dial.mark(kh, kl);
  } else {
    c.querySelector('.dc-val').textContent = '–';
    c.querySelector('.dc-sub').textContent = kind === 'face' && !item.dia ? 'Mess-Ø fehlt' : `${n} von mind. 3 Werten`;
    c.classList.remove('ok');
    card.dial.mark(-1, -1);
  }
}
