// Werkerfreundliche Zahleneingabe mit eigener Bildschirmtastatur.
import { h } from './dom.js';
import { parseNum, toUnitText, fromUnitText, fmtNum, UNITS } from '../core/format.js';
import { getSettings } from '../core/store.js';
import { spring, project, rubberband, velocityTracker, pressable, reducedMotion } from './spring.js';

const scrollBehavior = () => (reducedMotion() ? 'auto' : 'smooth');

const KINDS = {
  dev: { unit: () => UNITS[getSettings().unit].label, step: () => UNITS[getSettings().unit].step, signed: true },
  mm: { unit: () => 'mm', step: () => 1, signed: false },
  smm: { unit: () => 'mm', step: () => 0.01, signed: true },
  angle: { unit: () => '°', step: () => 1, signed: true },
  zmm: { unit: () => 'mm', step: () => 100, signed: true },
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
    if (!keypadActive()) next.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() }); // mit Tastatur: Keypad.open scrollt über die Tastatur
  } else {
    input.blur();
    Keypad.close();
  }
}

// ---------------------------------------------------------------------------
// Bildschirmtastatur – Bottom-Sheet mit Feder-Physik:
//  * Öffnen/Schließen als unterbrechbare Feder (auch mitten in der Bewegung umkehrbar)
//  * am Griff nach unten ziehen = schließen; folgt dem Finger 1:1, nach oben Gummiband
//  * beim Loslassen entscheidet der projizierte Endpunkt (Position + Schwung), die Geschwindigkeit wird übernommen
//  * Tasten reagieren sofort beim Aufsetzen; ⌫ und ±Schritt wiederholen beim Gedrückthalten
export const Keypad = (() => {
  let el, target, labelEl, valEl, unitEl, displayEl, sheetH = 320;
  let isOpen = false, drag = null;
  const OPEN = { response: 0.38, dampingRatio: 0.86 };
  const CLOSE = { response: 0.3, dampingRatio: 1 };
  const tracker = velocityTracker();
  let sy; // Feder: 0 = offen, sheetH = ganz unten

  function apply(y) {
    el.style.transform = `translate3d(0, ${y}px, 0)`;
    // Schatten und Glas blenden mit der Position aus – das Sheet "löst" sich vom Inhalt
    const p = Math.max(0, Math.min(1, 1 - y / sheetH));
    el.style.setProperty('--kp-p', p.toFixed(3));
    el.style.visibility = y >= sheetH - 0.5 && !isOpen ? 'hidden' : 'visible';
  }

  function measure() {
    sheetH = Math.ceil(el.getBoundingClientRect().height) + 24;
    document.documentElement.style.setProperty('--kp-h', `${sheetH - 24}px`);
  }

  function build() {
    const key = (label, act, cls = '', repeat = false) => {
      let t1 = 0, t2 = 0;
      const stop = () => { clearTimeout(t1); clearTimeout(t2); t1 = t2 = 0; };
      const b = pressable(h('button', {
        type: 'button', class: 'kp-key ' + cls,
        onpointerdown: (e) => {
          e.preventDefault();
          act();
          if (repeat) {
            let delay = 110;
            const tick = () => { act(); delay = Math.max(40, delay * 0.85); t2 = setTimeout(tick, delay); };
            t1 = setTimeout(tick, 420);
          }
        },
      }, label));
      ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => b.addEventListener(ev, stop));
      return b;
    };
    labelEl = h('div', { class: 'kp-label' });
    valEl = h('div', { class: 'kp-val' });
    unitEl = h('span', { class: 'kp-unit' });
    displayEl = h('div', { class: 'kp-display' }, valEl, unitEl);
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
    const head = h('div', { class: 'kp-head' },
      h('div', {}, labelEl, displayEl),
      pressable(h('button', { type: 'button', class: 'kp-close', onpointerdown: (e) => { e.preventDefault(); e.stopPropagation(); close(); } }, 'Fertig')),
    );
    const grab = h('div', { class: 'kp-drag', title: 'Nach unten ziehen zum Schließen' }, h('div', { class: 'kp-grabber' }), head);
    el = h('div', { class: 'keypad', 'aria-hidden': 'true' },
      grab,
      h('div', { class: 'kp-grid' },
        key('7', type('7')), key('8', type('8')), key('9', type('9')), key('⌫', back, 'kp-fn', true), key('+', step(1), 'kp-fn kp-step', true),
        key('4', type('4')), key('5', type('5')), key('6', type('6')), key('±', neg, 'kp-fn'), key('−', step(-1), 'kp-fn kp-step', true),
        key('1', type('1')), key('2', type('2')), key('3', type('3')), key('C', () => set('', 0), 'kp-fn'), key('0,0', type('0,0'), 'kp-fn kp-quick'),
        key('0', type('0'), 'kp-zero'), key(',', type(','), ''), key('◀', () => focusNext(target, -1), 'kp-fn'), key('Weiter ▶', () => focusNext(target, 1), 'kp-next'),
      ),
    );
    document.body.appendChild(el);
    measure();
    sy = spring(sheetH, apply, OPEN);
    sy.set(sheetH);

    // ---- Ziehen am Griff (direktes Tracking)
    grab.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      sy.stop(); // laufende Bewegung anhalten und genau dort weiterziehen
      drag = { id: e.pointerId, y0: e.clientY, p0: sy.value, moved: false };
      tracker.reset(); tracker.add(e.clientY);
      grab.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
    });
    grab.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      tracker.add(e.clientY);
      const raw = drag.p0 + (e.clientY - drag.y0);
      if (Math.abs(e.clientY - drag.y0) > 3) drag.moved = true;
      sy.set(raw < 0 ? rubberband(raw, sheetH) : raw); // nach oben über "offen" hinaus: Gummiband
    });
    const release = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (e.type === 'pointerup') tracker.add(e.clientY);
      const v = e.type === 'pointerup' ? tracker.get() : 0;
      const pos = sy.value;
      drag = null;
      el.classList.remove('dragging');
      // Ziel aus Endpunkt der Wurfbewegung: kurzer schneller Wisch reicht, langsames Ziehen braucht mehr als die Hälfte
      if (pos + project(v) > sheetH * 0.5) close({ velocity: v });
      else sy.to(0, { velocity: v, ...OPEN });
    };
    grab.addEventListener('pointerup', release);
    grab.addEventListener('pointercancel', release);
    window.addEventListener('resize', () => { if (!el) return; measure(); if (!isOpen) sy.set(sheetH); });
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
    const wasOpen = isOpen;
    isOpen = true;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
    document.body.classList.add('kp-open');
    if (!wasOpen || sy.target !== 0) {
      measure();
      sy.to(0, OPEN); // auch mitten im Schließen: Feder kehrt mit aktueller Geschwindigkeit um
    }
    requestAnimationFrame(() => revealAboveKeypad(input));
  }

  /** Aktives Feld in die Mitte des sichtbaren Bereichs ÜBER der Tastatur scrollen (nicht der ganzen Seite). */
  function revealAboveKeypad(input) {
    const r = input.getBoundingClientRect();
    const visible = window.innerHeight - (sheetH - 24);
    const want = visible / 2;
    const cur = r.top + r.height / 2;
    if (cur > 8 + r.height && cur < visible - r.height - 8) return; // schon gut sichtbar
    window.scrollBy({ top: cur - want, behavior: scrollBehavior() });
  }

  function close({ velocity } = {}) {
    if (!el || !isOpen) return;
    isOpen = false;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    if (target) {
      target.classList.remove('kp-target');
      target.blur();
    }
    target = null;
    // Platz unten erst freigeben, wenn das Sheet weg ist – sonst springt der Inhalt unter dem Sheet
    sy.to(sheetH, { velocity, ...CLOSE, onDone: () => { if (!isOpen) document.body.classList.remove('kp-open'); } });
  }

  document.addEventListener('pointerdown', (e) => {
    if (!el || !isOpen) return;
    if (el.contains(e.target) || (e.target.matches && e.target.matches('input.num'))) return;
    close();
  });

  return { open, close: () => close() };
})();
