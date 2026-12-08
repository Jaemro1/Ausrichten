// Werkerfreundliche Zahleneingabe mit eigener Bildschirmtastatur.
import { h } from './dom.js';
import { parseNum, toUnitText, fromUnitText, fmtNum, UNITS } from '../core/format.js';
import { getSettings } from '../core/store.js';

const KINDS = {
  dev: { unit: () => UNITS[getSettings().unit].label, step: () => UNITS[getSettings().unit].step, signed: true },
  mm: { unit: () => 'mm', step: () => 1, signed: false },
  smm: { unit: () => 'mm', step: () => 0.01, signed: true },
  angle: { unit: () => '°', step: () => 1, signed: true },
  int: { unit: () => '', step: () => 1, signed: false },
  num: { unit: () => '', step: () => 0.1, signed: false },
};

export function keypadActive() {
  const k = getSettings().keypad;
  if (k === 'on') return true;
  if (k === 'off') return false;
  return window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
}

function valueToText(kind, v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  if (kind === 'dev') return toUnitText(v, getSettings().unit);
  if (kind === 'int') return String(Math.round(v));
  return fmtNum(v, 4, { trim: true });
}
function textToValue(kind, text) {
  if (kind === 'dev') return fromUnitText(text, getSettings().unit);
  const v = parseNum(text);
  if (kind === 'int' && Number.isFinite(v)) return Math.round(v);
  return v;
}

/**
 * @param {object} o { kind, value, onChange, label, placeholder, cls, min, max }
 */
export function numField(o) {
  const kind = o.kind || 'num';
  const K = KINDS[kind];
  const input = h('input', {
    type: 'text',
    class: 'num ' + (o.cls || ''),
    value: valueToText(kind, o.value),
    placeholder: o.placeholder ?? '',
    autocomplete: 'off',
    spellcheck: 'false',
    inputmode: keypadActive() ? 'none' : 'decimal',
    'aria-label': o.label || '',
  });
  input.dataset.label = o.label || '';
  input.dataset.kind = kind;
  input._signed = K.signed;
  input._unit = K.unit;
  input._step = K.step;

  const commit = () => {
    const v = textToValue(kind, input.value);
    const bad = Number.isNaN(v) || (Number.isFinite(v) && ((o.min !== undefined && v < o.min) || (o.max !== undefined && v > o.max)));
    input.classList.toggle('bad', bad);
    input.classList.toggle('filled', v !== null && !bad);
    if (!bad) o.onChange && o.onChange(v);
  };
  input.addEventListener('input', commit);
  input.addEventListener('focus', () => {
    input.inputMode = keypadActive() ? 'none' : 'decimal';
    if (keypadActive()) Keypad.open(input);
    setTimeout(() => input.select(), 0);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      focusNext(input, e.shiftKey ? -1 : 1);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      stepValue(input, e.key === 'ArrowUp' ? 1 : -1);
    }
  });
  input._refresh = (v) => {
    input.value = valueToText(kind, v);
    input.classList.toggle('filled', input.value !== '');
    input.classList.remove('bad');
  };
  input.classList.toggle('filled', input.value !== '');
  return input;
}

function stepValue(input, dir) {
  const v = parseNum(input.value) || 0;
  const st = input._step();
  const dec = Math.max(0, -Math.floor(Math.log10(st)) + 1);
  const nv = Math.round((v + dir * st) / st) * st;
  input.value = fmtNum(nv, dec, { trim: true });
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

export function focusNext(input, dir = 1) {
  const scope = input.closest('[data-fieldscope]') || document;
  const all = [...scope.querySelectorAll('input.num:not([disabled])')].filter((x) => x.offsetParent !== null);
  const sorted = all.sort((a, b) => (Number(a.dataset.seq ?? 0) - Number(b.dataset.seq ?? 0)) || 0);
  const useSeq = all.some((x) => x.dataset.seq !== undefined);
  const list = useSeq ? sorted : all;
  const i = list.indexOf(input);
  const next = list[i + dir];
  if (next) {
    next.focus();
    next.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  } else {
    input.blur();
    Keypad.close();
  }
}

// ---------------------------------------------------------------------------
// Bildschirmtastatur
export const Keypad = (() => {
  let el, target, labelEl, valEl, unitEl;

  function build() {
    const key = (label, act, cls = '') =>
      h('button', {
        type: 'button', class: 'kp-key ' + cls,
        onpointerdown: (e) => { e.preventDefault(); act(); },
      }, label);
    labelEl = h('div', { class: 'kp-label' });
    valEl = h('div', { class: 'kp-val' });
    unitEl = h('span', { class: 'kp-unit' });
    const type = (ch) => () => {
      if (!target) return;
      const { selectionStart: a, selectionEnd: b, value } = target;
      const allSel = a === 0 && b === value.length && value.length > 0;
      let v = allSel ? '' : value.slice(0, a ?? value.length) + value.slice(b ?? value.length);
      const pos = allSel ? 0 : (a ?? value.length);
      if (ch === ',' && v.includes(',')) return;
      v = v.slice(0, pos) + ch + v.slice(pos);
      set(v, pos + ch.length);
    };
    const back = () => {
      if (!target) return;
      const { selectionStart: a, selectionEnd: b, value } = target;
      if (a !== b) set(value.slice(0, a) + value.slice(b), a);
      else if (a > 0) set(value.slice(0, a - 1) + value.slice(a), a - 1);
    };
    const neg = () => {
      if (!target) return;
      const v = target.value;
      set(v.startsWith('-') || v.startsWith('−') ? v.slice(1) : '-' + v, null);
    };
    const step = (d) => () => target && stepValue(target, d);
    el = h('div', { class: 'keypad', 'aria-hidden': 'true' },
      h('div', { class: 'kp-head' },
        h('div', {}, labelEl, h('div', { class: 'kp-display' }, valEl, unitEl)),
        h('button', { type: 'button', class: 'kp-close', onpointerdown: (e) => { e.preventDefault(); close(); } }, 'Fertig'),
      ),
      h('div', { class: 'kp-grid' },
        key('7', type('7')), key('8', type('8')), key('9', type('9')), key('⌫', back, 'kp-fn'), key('+', step(1), 'kp-fn kp-step'),
        key('4', type('4')), key('5', type('5')), key('6', type('6')), key('±', neg, 'kp-fn'), key('−', step(-1), 'kp-fn kp-step'),
        key('1', type('1')), key('2', type('2')), key('3', type('3')), key('C', () => set('', 0), 'kp-fn'), key('0,0', type('0,0'), 'kp-fn kp-quick'),
        key('0', type('0'), 'kp-zero'), key(',', type(','), ''), key('◀', () => focusNext(target, -1), 'kp-fn'), key('Weiter ▶', () => focusNext(target, 1), 'kp-next'),
      ),
    );
    document.body.appendChild(el);
  }

  function set(v, caret) {
    target.value = v;
    if (caret !== null) target.setSelectionRange?.(caret, caret);
    target.dispatchEvent(new Event('input', { bubbles: true }));
    show();
  }

  function show() {
    if (!target) return;
    labelEl.textContent = target.dataset.label || '';
    valEl.textContent = target.value || '–';
    unitEl.textContent = target._unit ? target._unit() : '';
    const quick = el.querySelector('.kp-quick');
    if (quick) quick.style.visibility = target.dataset.kind === 'dev' && getSettings().unit === 'mm' ? 'visible' : 'hidden';
    const stp = target._step ? target._step() : 1;
    const stTxt = fmtNum(stp, Math.max(0, -Math.floor(Math.log10(stp))), { trim: true });
    const [plus, minus] = el.querySelectorAll('.kp-step');
    plus.textContent = `+${stTxt}`;
    minus.textContent = `−${stTxt}`;
  }

  function open(input) {
    if (!el) build();
    if (target) target.classList.remove('kp-target');
    target = input;
    target.classList.add('kp-target');
    if (!target._kpBound) {
      target._kpBound = true;
      target.addEventListener('input', () => target === input && show());
    }
    show();
    el.classList.add('open');
    document.body.classList.add('kp-open');
    setTimeout(() => input.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
  }

  function close() {
    if (!el) return;
    el.classList.remove('open');
    document.body.classList.remove('kp-open');
    if (target) {
      target.classList.remove('kp-target');
      target.blur();
    }
    target = null;
  }

  document.addEventListener('pointerdown', (e) => {
    if (!el || !el.classList.contains('open')) return;
    if (el.contains(e.target) || (e.target.matches && e.target.matches('input.num'))) return;
    close();
  });

  return { open, close };
})();
