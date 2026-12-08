// Auswahl der Backenlage (4 Backen): 0/90/180/270, 45/135/225/315 oder freier Startwinkel
import { h, segmented } from './dom.js';
import { numField } from './numfield.js';
import { getSettings, setSettings } from '../core/store.js';
import { jawAngles } from '../core/jaws.js';
import { deg } from '../core/format.js';

export function jawSelector(onChange) {
  const off = getSettings().jawOffset ?? 0;
  const mode = off === 0 ? '0' : off === 45 ? '45' : 'free';
  const info = h('span', { class: 'muted small' }, jawAngles(off).map((a) => deg(a)).join(' · '));
  const set = (v) => {
    setSettings({ jawOffset: v });
    info.textContent = jawAngles(v).map((a) => deg(a)).join(' · ');
    onChange && onChange();
  };
  const free = numField({ kind: 'angle', value: mode === 'free' ? off : null, placeholder: 'z. B. 30', label: 'Backe 1 bei', onChange: (v) => { if (Number.isFinite(v)) set(((v % 90) + 90) % 90); } });
  free.classList.add('jaw-free');
  free.style.display = mode === 'free' ? '' : 'none';
  const seg = segmented([['0', '0° / 90° …'], ['45', '45° / 135° …'], ['free', 'frei']], mode, (v) => {
    free.style.display = v === 'free' ? '' : 'none';
    if (v === '0') set(0);
    else if (v === '45') set(45);
    else free.focus();
  }, { small: true });
  return h('div', { class: 'jaw-sel' }, h('div', { class: 'row gap wrap' }, seg, free), info);
}
