// Minimaler DOM-Helfer
import { spring } from './spring.js';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const svgNS = 'http://www.w3.org/2000/svg';
export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function debounce(fn, ms = 60) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

/** Segment-Umschalter */
export function segmented(options, value, onChange, { small = false } = {}) {
  const wrap = h('div', { class: 'seg' + (small ? ' seg-sm' : ''), role: 'radiogroup' });
  for (const [val, label] of options) {
    const b = h('button', {
      type: 'button', class: 'seg-btn' + (val === value ? ' on' : ''), role: 'radio', 'aria-checked': String(val === value),
      onclick: () => {
        wrap.querySelectorAll('.seg-btn').forEach((x) => { x.classList.remove('on'); x.setAttribute('aria-checked', 'false'); });
        b.classList.add('on');
        b.setAttribute('aria-checked', 'true');
        onChange(val);
      },
    }, label);
    wrap.appendChild(b);
  }
  return wrap;
}

// Ein einziger Toast, der wiederverwendet wird: neue Meldungen ersetzen die alte (kein Stapeln),
// Ein-/Ausblenden als Feder, unterbrechbar; Antippen blendet sofort aus.
let toastEl = null, toastSpring = null, toastTimer = 0;
const TOAST_OFF = 64; // px unterhalb der Ruhelage = unsichtbar
export function toast(msg, ms = 2200) {
  if (!toastEl) {
    toastEl = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite', onpointerdown: () => hideToast() });
    document.body.appendChild(toastEl);
    toastSpring = spring(TOAST_OFF, (y) => {
      toastEl.style.transform = `translate3d(-50%, ${y}px, 0)`;
      toastEl.style.opacity = String(Math.max(0, Math.min(1, 1 - y / TOAST_OFF)));
      toastEl.style.visibility = y >= TOAST_OFF - 0.5 ? 'hidden' : 'visible';
    }, { response: 0.42, dampingRatio: 0.78 });
    toastSpring.set(TOAST_OFF);
  }
  const visible = toastSpring.target === 0 && toastSpring.value < TOAST_OFF / 2;
  toastEl.textContent = msg;
  // schon sichtbar: kleiner Stups nach oben als Rückmeldung "neue Meldung", sonst von unten einfedern
  toastSpring.to(0, visible ? { velocity: -260 } : {});
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms);
}
function hideToast() {
  clearTimeout(toastTimer);
  if (toastSpring) toastSpring.to(TOAST_OFF, { response: 0.32, dampingRatio: 1 });
}

export function icon(name) {
  const paths = {
    back: 'M15 18l-6-6 6-6',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    save: 'M5 3h11l3 3v15H5zM8 3v6h8V3M8 21v-7h8v7',
    print: 'M6 9V3h12v6M6 18H4v-8h16v8h-2M8 14h8v7H8z',
    reset: 'M4 4v6h6M20 20v-6h-6M5 15a8 8 0 0 0 14 2M19 9A8 8 0 0 0 5 7',
    demo: 'M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    folder: 'M3 6h6l2 2h10v11H3z',
    help: 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
    home: 'M3 11l9-8 9 8M5 10v10h14V10',
    play: 'M7 4l13 8-13 8z',
    pdf: 'M6 2h9l5 5v15H6zM14 2v6h6M9 13h6M9 17h6M9 9h2',
    keypad: 'M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM10 16h4v4h-4z',
  };
  const el = document.createElementNS(svgNS, 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('class', 'ico');
  el.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(svgNS, 'path');
  p.setAttribute('d', paths[name] || '');
  el.appendChild(p);
  return el;
}

/** Eigener Dialog statt confirm()/prompt() – funktioniert auch in Kiosk-Browsern und eingebettet. */
export function ask(message, { input = null, ok = 'OK', cancel = 'Abbrechen', danger = false } = {}) {
  return new Promise((resolve) => {
    const field = input !== null ? h('input', { type: 'text', class: 'txt', value: input }) : null;
    let closed = false;
    const close = (v) => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      back.style.pointerEvents = 'none';
      resolve(v); // Ergebnis sofort – die Ausblend-Animation hält nichts auf
      sp.to(0, { response: 0.25, dampingRatio: 1, onDone: () => back.remove() });
    };
    const onKey = (e) => { if (e.key === 'Escape') close(null); if (e.key === 'Enter') close(field ? field.value : true); };
    const dlg = h('div', { class: 'dlg', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'dlg-msg' }, message),
      field,
      h('div', { class: 'row gap dlg-btns' },
        h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, cancel),
        h('button', { type: 'button', class: 'btn ' + (danger ? 'btn-danger' : 'btn-accent'), onclick: () => close(field ? field.value : true) }, ok),
      ));
    const back = h('div', { class: 'dlg-back', onclick: (e) => { if (e.target === back) close(null); } }, dlg);
    // p = 0 … 100 (Fortschritt), Dialog wächst leicht aus 94 % und blendet mit dem Hintergrund ein
    const sp = spring(0, (p) => {
      const f = Math.max(0, p / 100);
      back.style.opacity = String(Math.min(1, f));
      dlg.style.transform = `scale(${0.94 + 0.06 * f})`;
    }, { response: 0.36, dampingRatio: 0.8 });
    sp.set(0);
    document.body.appendChild(back);
    document.addEventListener('keydown', onKey);
    sp.to(100);
    setTimeout(() => (field ? (field.focus(), field.select()) : back.querySelector('.btn-accent, .btn-danger').focus()), 30);
  });
}
