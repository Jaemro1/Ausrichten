import { h, icon, clear } from '../ui/dom.js';
import { mm } from '../core/format.js';

export function pageHeader({ title, back, backLabel = 'Zurück', crumbs = [], actions = [] }) {
  return h('header', { class: 'page-head' },
    h('div', { class: 'row gap' },
      back ? h('a', { class: 'btn btn-back', href: back }, icon('back'), backLabel) : null,
      h('div', {},
        crumbs.length ? h('div', { class: 'crumbs' }, crumbs.map((c, i) => [i ? h('span', { class: 'sep' }, '›') : null, c.href ? h('a', { href: c.href }, c.label) : h('span', {}, c.label)])) : null,
        h('h1', {}, title),
      ),
    ),
    actions.length ? h('div', { class: 'row gap wrap actions' }, actions) : null,
  );
}

export function actionBtn(ic, label, onclick, cls = '') {
  return h('button', { type: 'button', class: 'btn ' + cls, onclick, title: label }, icon(ic), h('span', { class: 'btn-txt' }, label));
}

export function card(title, ...children) {
  return h('section', { class: 'card' }, title ? h('div', { class: 'card-head' }, typeof title === 'string' ? h('h3', {}, title) : title) : null, ...children);
}

/**
 * Aufklappbare Karte (wie „Bauteil & Auftrag“). Der Auf/Zu-Zustand bleibt erhalten, auch wenn die Karte neu
 * aufgebaut wird: state = { open: boolean } vom Aufrufer.
 */
export function foldCard(title, summary, state, ...children) {
  const det = h('details', { class: 'card meta-card fold-card' },
    h('summary', {}, h('h3', {}, title), summary ? h('span', { class: 'muted small fold-sum' }, summary) : null),
    ...children);
  det.open = !!state.open;
  det.addEventListener('toggle', () => { state.open = det.open; });
  return det;
}

export function tile({ href, title, sub, art, disabled = false, badge }) {
  return h(disabled ? 'div' : 'a', { class: 'tile' + (disabled ? ' disabled' : ''), href: disabled ? null : href },
    art ? h('div', { class: 'tile-art', html: art }) : null,
    h('div', { class: 'tile-txt' }, h('div', { class: 'tile-title' }, title), sub ? h('div', { class: 'tile-sub' }, sub) : null),
    badge ? h('span', { class: 'badge' }, badge) : null,
  );
}

export function metaCard(meta, onChange) {
  const f = (key, label, ph) =>
    h('label', { class: 'field' }, h('span', {}, label),
      h('input', { type: 'text', class: 'txt', value: meta[key] || '', placeholder: ph || '', oninput: (e) => { meta[key] = e.target.value; onChange(); } }));
  const det = h('details', { class: 'card meta-card' },
    h('summary', {}, h('h3', {}, 'Bauteil & Auftrag'), h('span', { class: 'muted small' }, [meta.auftrag, meta.bauteil].filter(Boolean).join(' · ') || 'optional – für Protokoll / PDF')),
    h('div', { class: 'grid2' },
      f('auftrag', 'Auftrag / FA-Nr.'), f('bauteil', 'Bauteil / Zeichnung'),
      f('maschine', 'Maschine'), f('werker', 'Werker'),
    ),
    h('label', { class: 'field' }, h('span', {}, 'Notiz'),
      h('textarea', { class: 'txt', rows: 2, oninput: (e) => { meta.notiz = e.target.value; onChange(); } }, meta.notiz || '')),
  );
  return det;
}

/** Schritt-für-Schritt-Anweisungen */
export function instructionsView(steps) {
  if (!steps.length) return h('div', { class: 'empty' }, 'Messwerte eingeben – die Anweisung erscheint hier automatisch.');
  return h('ol', { class: 'steps' }, steps.map((st) =>
    h('li', { class: 'step' + (st.note ? ' step-note' : '') },
      h('div', { class: 'step-title' }, st.title, st.big ? h('span', { class: 'step-big' }, st.big) : null),
      st.lines.map((l) => h('div', { class: 'step-line' }, l)),
      st.items && st.items.length ? h('ul', { class: 'step-items' }, st.items.map((it) => h('li', { class: it.up === true ? 'up' : it.up === false ? 'down' : '' }, it.text))) : null,
      st.warn ? h('div', { class: 'note warn' }, st.warn) : null,
      st.tip ? h('div', { class: 'step-tip' }, st.tip) : null,
    )));
}

export function kpi(label, value, sub, cls = '') {
  return h('div', { class: 'kpi ' + cls }, h('div', { class: 'kpi-l' }, label), h('div', { class: 'kpi-v' }, value), sub ? h('div', { class: 'kpi-s' }, sub) : null);
}

export function tolBadge(v, tol) {
  if (!Number.isFinite(tol) || tol <= 0 || !Number.isFinite(v)) return null;
  return h('span', { class: 'tol ' + (v <= tol ? 'ok' : 'nok') }, v <= tol ? 'i.O.' : 'n.i.O.');
}

export function beforeAfter(before, after, tol) {
  // Beschriftet, damit sofort klar ist: links jetzt gemessen, rechts nach dem Ausrichten erwartet
  return h('div', { class: 'ba' },
    h('div', { class: 'ba-col' }, h('span', { class: 'ba-cap' }, 'jetzt gemessen'), h('span', { class: 'ba-before' }, mm(before), h('small', { class: 'ba-unit' }, ' mm'))),
    h('span', { class: 'ba-arrow' }, '→'),
    h('div', { class: 'ba-col' }, h('span', { class: 'ba-cap' }, 'nach dem Ausrichten'), h('span', { class: 'ba-after' }, mm(after), h('small', { class: 'ba-unit' }, ' mm'))),
    tolBadge(after, tol),
  );
}

export function printHeader(title, meta) {
  const parts = [
    ['Auftrag', meta.auftrag], ['Bauteil', meta.bauteil], ['Maschine', meta.maschine], ['Werker', meta.werker],
    ['Datum', new Date().toLocaleString('de-DE')],
  ].filter((x) => x[1]);
  return h('div', { class: 'print-only print-head' },
    h('h2', {}, title),
    h('div', { class: 'print-meta' }, parts.map(([k, v]) => h('span', {}, h('b', {}, k + ': '), v))),
    meta.notiz ? h('div', { class: 'print-note' }, meta.notiz) : null,
  );
}

export { clear };
