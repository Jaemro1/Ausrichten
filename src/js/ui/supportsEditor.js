// Editor für Auflagepunkte + Ergebnis-Tabelle
import { h, s, clear, segmented, icon } from './dom.js';
import { numField } from './numfield.js';
import { SUPPORT_TEMPLATES, makeSupports, relabel } from '../core/supports.js';
import { mm, deg, fmtNum } from '../core/format.js';
import { screenDir } from '../viz/orient.js';

export function defaultSupportState(templateId = '3') {
  return { template: templateId, list: makeSupports(templateId), mode: 'shim', radius: null, pitch: null };
}

/**
 * @param {object} st Auflage-Zustand (wird direkt verändert)
 * @param {Function} onChange
 * @param {object} o { autoRadius: () => number }
 */
export function supportsEditor(st, onChange, o = {}) {
  const el = h('div', { class: 'sup-editor' });
  const render = () => {
    clear(el);
    const autoR = o.autoRadius ? o.autoRadius() : 250;
    const tplSel = h('div', { class: 'chips chips-sm' },
      SUPPORT_TEMPLATES.map((t) => h('button', {
        type: 'button', class: 'chip' + (st.template === t.id ? ' on' : ''),
        onclick: () => { st.template = t.id; st.list = makeSupports(t.id); render(); onChange(); },
      }, t.name)),
    );
    el.append(
      h('div', { class: 'field-label' }, 'Anordnung'), tplSel,
      h('div', { class: 'grid3' },
        h('label', { class: 'field' }, h('span', {}, 'Radius Auflagepunkte [mm]'),
          numField({ kind: 'mm', value: st.radius, placeholder: `auto ${fmtNum(autoR, 0)}`, label: 'Radius Auflagepunkte', onChange: (v) => { st.radius = v; onChange(); } })),
        h('label', { class: 'field' }, h('span', {}, 'Steigung Stellschraube [mm/U]'),
          numField({ kind: 'num', value: st.pitch, placeholder: 'optional, z. B. 1,5', label: 'Steigung Stellschraube', onChange: (v) => { st.pitch = v; onChange(); } })),
        h('div', { class: 'field' }, h('span', {}, 'Verstellung'),
          segmented([['shim', 'Nur unterlegen'], ['sym', '± um Mitte']], st.mode, (v) => { st.mode = v; onChange(); }, { small: true })),
      ),
    );
    const hd = (long, short, cls = '') => h('span', { class: cls }, h('span', { class: 'hd-l' }, long), h('span', { class: 'hd-s' }, short));
    // Tabelle: Spaltenköpfe einmal oben, Zeilen nur mit Eingabefeldern (passt auch auf schmale Displays)
    const rows = h('div', { class: 'sup-rows' },
      h('div', { class: 'sup-row sup-head', 'aria-hidden': 'true' },
        hd('Punkt', 'Pkt.'), hd('Winkel [°]', 'Winkel °'), hd('Radius [mm]', 'Radius'), hd('verstellbar', 'verst.', 'sup-h-adj'), h('span', {}, '')));
    st.list.forEach((p, i) => {
      rows.appendChild(h('div', { class: 'sup-row' },
        h('span', { class: 'sup-lbl' }, p.label),
        numField({ kind: 'angle', value: p.angle, label: `Auflage ${p.label} Winkel`, onChange: (v) => { if (Number.isFinite(v)) { p.angle = v; drawMini(); onChange(); } } }),
        numField({ kind: 'mm', value: p.radius, placeholder: `${fmtNum(st.radius || autoR, 0)}`, label: `Auflage ${p.label} Radius`, onChange: (v) => { p.radius = v; onChange(); } }),
        h('label', { class: 'chk sup-chk', title: 'verstellbar' }, h('input', { type: 'checkbox', checked: p.adjustable, 'aria-label': `Auflage ${p.label} verstellbar`, onchange: (e) => { p.adjustable = e.target.checked; st.template = 'custom'; drawMini(); onChange(); } })),
        h('button', { type: 'button', class: 'btn btn-icon', title: 'Entfernen', disabled: st.list.length <= 2,
          onclick: () => { st.list.splice(i, 1); st.list = relabel(st.list); st.template = 'custom'; render(); onChange(); } }, icon('trash')),
      ));
    });
    const mini = h('div', { class: 'sup-mini' });
    const drawMini = () => { clear(mini); mini.appendChild(supportMini(st.list)); };
    drawMini();
    el.append(
      h('div', { class: 'sup-wrap' }, rows, mini),
      h('button', { type: 'button', class: 'btn', disabled: st.list.length >= 12,
        onclick: () => {
          const last = st.list[st.list.length - 1];
          st.list.push({ label: '', angle: last ? (last.angle + 30) % 360 : 0, radius: null, adjustable: true });
          st.list = relabel(st.list);
          st.template = 'custom';
          render();
          onChange();
        } }, icon('plus'), 'Auflagepunkt'),
    );
  };
  render();
  return { el, render };
}

function supportMini(list, result) {
  const W = 150, C = W / 2, R = 52;
  const svg = s('svg', { viewBox: `0 0 ${W} ${W}`, class: 'chart sup-mini-svg' });
  svg.appendChild(s('circle', { cx: C, cy: C, r: R + 14, class: 'mini-table' }));
  svg.appendChild(s('circle', { cx: C, cy: C, r: R, class: 'mini-part' }));
  for (let a = 0; a < 360; a += 90) {
    const d = screenDir(a);
    svg.appendChild(s('text', { x: C + d.x * (R + 6), y: C + d.y * (R + 6) + 3, class: 'lbl small' }, `${a}°`));
  }
  list.forEach((p, i) => {
    const d = screenDir(p.angle);
    const it = result ? result.items[i] : null;
    const x = C + d.x * R * 0.78, y = C + d.y * R * 0.78;
    svg.appendChild(s('rect', { x: x - 7, y: y - 7, width: 14, height: 14, rx: 2, class: 'mini-sup' + (p.adjustable ? '' : ' fixed') + (it && it.dh > 0 ? ' up' : it && it.dh < 0 ? ' down' : '') }));
    svg.appendChild(s('text', { x, y: y + 4, class: 'lbl small dark' }, p.label));
  });
  return svg;
}

/** Ergebnis-Tabelle der Auflagepunkte */
export function supportsResult(res, { title = 'Auflagepunkte verstellen' } = {}) {
  if (!res) return null;
  const rows = res.items.map((it) =>
    h('tr', { class: it.dh > 0 ? 'up' : it.dh < 0 ? 'down' : '' },
      h('td', { class: 'b' }, it.label),
      h('td', {}, deg(it.angle)),
      h('td', {}, fmtNum(it.R, 0)),
      h('td', { class: 'b big' }, it.adjustable ? mm(it.dh, { sign: true }) : 'fest'),
      h('td', {}, !it.adjustable ? '' : it.dh > 0 ? 'anheben / unterlegen' : it.dh < 0 ? 'absenken' : 'bleibt'),
      h('td', {}, it.turns === null || !it.adjustable ? '' : `${fmtNum(it.turns, 2, { sign: true })} U (${fmtNum(it.turnDeg, 0, { sign: true })}°)`),
    ));
  const hasTurns = res.items.some((i) => i.turns !== null);
  return h('div', { class: 'sup-result' },
    h('div', { class: 'sup-result-grid' },
      h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Punkt'), h('th', {}, 'Winkel'), h('th', {}, 'Radius'), h('th', {}, 'Δh [mm]'), h('th', {}, 'Aktion'), hasTurns ? h('th', {}, 'Schraube') : null)),
        h('tbody', {}, rows),
      )),
      h('div', { class: 'sup-mini' }, supportMini(res.items, res)),
    ),
    res.note ? h('div', { class: 'note warn' }, res.note) : null,
    res.status === 'partial' ? h('div', { class: 'note' }, `Nicht korrigierbarer Rest: ${fmtNum(res.residual.abs * 1000, 3)} mm/m`) : null,
    res.rocking ? h('div', { class: 'note' }, 'Mehr als 3 Auflagepunkte: alle Punkte wie angegeben nachstellen, damit das Bauteil satt aufliegt und nicht kippelt.') : null,
  );
}

export { supportMini };
