// Messwerteingabe kreisförmig angeordnet – wie man von oben auf das Bauteil schaut.
import { h } from './dom.js';
import { numField } from './numfield.js';
import { screenDir } from '../viz/orient.js';
import { deg } from '../core/format.js';

let seqCounter = 0;

/**
 * @param {object} o { angles, values (mm|null), onChange(k, v), label, center (Element) }
 */
export function dialInput(o) {
  const n = o.angles.length;
  const circular = n <= 16;
  const fields = [];
  const base = (seqCounter += 100);
  const wrap = h('div', { class: circular ? 'dial' : 'dial-list' });
  if (circular) {
    const size = n > 12 ? 'dial-xl' : n > 8 ? 'dial-lg' : '';
    if (size) wrap.classList.add(size);
    wrap.appendChild(h('div', { class: 'dial-ring' }));
    wrap.appendChild(h('div', { class: 'dial-center' }, o.center || ''));
  }
  o.angles.forEach((phi, k) => {
    const f = numField({
      kind: 'dev',
      value: o.values[k],
      label: `${o.label || ''} · ${deg(phi)}`,
      placeholder: '',
      onChange: (v) => o.onChange(k, v),
    });
    f.dataset.seq = String(base + k);
    fields.push(f);
    const cell = h('label', { class: 'dial-cell' }, h('span', { class: 'dial-ang' }, deg(phi)), f);
    if (circular) {
      const d = screenDir(phi);
      cell.style.left = `${50 + d.x * 41}%`;
      cell.style.top = `${50 + d.y * 41}%`;
      const tick = h('div', { class: 'dial-tick' });
      tick.style.transform = `rotate(${Math.atan2(d.y, d.x)}rad)`;
      wrap.appendChild(tick);
    }
    wrap.appendChild(cell);
  });
  return {
    el: wrap,
    fields,
    mark(kHigh, kLow) {
      fields.forEach((f, k) => {
        f.parentElement.classList.toggle('hi', k === kHigh);
        f.parentElement.classList.toggle('lo', k === kLow);
      });
    },
    refresh(values) {
      fields.forEach((f, k) => f._refresh(values[k]));
    },
  };
}
