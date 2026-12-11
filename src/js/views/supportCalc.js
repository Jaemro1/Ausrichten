// Auflagepunkte-Rechner: bekannte Neigung -> Verstellung an 2, 3, 4 … Auflagepunkten
import { h, clear, segmented, debounce, toast } from '../ui/dom.js';
import { numField, Keypad } from '../ui/numfield.js';
import { supportsEditor, supportsResult, defaultSupportState } from '../ui/supportsEditor.js';
import { computeSupports } from '../core/supports.js';
import { DEG } from '../core/math.js';
import { mm, deg, fmtNum } from '../core/format.js';
import { loadDraft, saveDraft } from '../core/store.js';
import { faceSection } from '../viz/charts.js';
import { pageHeader, card, kpi, actionBtn } from './common.js';
import { exportPdf, readKpis, readTable, svgToImage } from '../ui/pdf.js';

function newState() {
  return { what: 'face', input: 'diff', diff: null, dist: 1000, slope: null, angle: 0, partDia: 1000, supports: defaultSupportState('3') };
}

export function supportCalcView(root) {
  let st = loadDraft('support') || newState();
  const persist = debounce(() => saveDraft('support', st), 300);
  const left = h('div', { class: 'col-in', 'data-fieldscope': '' });
  const out = h('div', { class: 'col-out' });

  function render() {
    clear(left);
    left.append(
      card('Was ist bekannt?',
        h('div', { class: 'field' }, h('span', {}, 'Art der Schieflage'),
          segmented([['face', 'Fläche ist hoch bei …'], ['axis', 'Achse neigt sich nach …']], st.what, (v) => { st.what = v; update(); }, { small: true })),
        h('div', { class: 'field' }, h('span', {}, 'Angabe als'),
          segmented([['diff', 'Messuhr-Differenz'], ['slope', 'mm/m']], st.input, (v) => { st.input = v; render(); update(); }, { small: true })),
        st.input === 'diff'
          ? h('div', { class: 'grid2' },
            h('label', { class: 'field' }, h('span', {}, 'Differenz Messuhr [mm]'), numField({ kind: 'dev', value: st.diff, label: 'Differenz Messuhr', placeholder: 'z. B. 0,05', onChange: (v) => { st.diff = v; update(); } })),
            h('label', { class: 'field' }, h('span', {}, 'über Strecke [mm]'), numField({ kind: 'mm', value: st.dist, label: 'Strecke', onChange: (v) => { st.dist = v; update(); } })))
          : h('label', { class: 'field' }, h('span', {}, 'Neigung [mm/m]'), numField({ kind: 'smm', value: st.slope, label: 'Neigung mm/m', placeholder: 'z. B. 0,04', onChange: (v) => { st.slope = v; update(); } })),
        h('div', { class: 'grid2' },
          h('label', { class: 'field' }, h('span', {}, st.what === 'face' ? 'Hochpunkt bei [°]' : 'neigt Richtung [°]'), numField({ kind: 'angle', value: st.angle, label: 'Winkel', onChange: (v) => { st.angle = v ?? 0; update(); } })),
          h('label', { class: 'field' }, h('span', {}, 'Bauteil-Ø [mm] (Grafik)'), numField({ kind: 'mm', value: st.partDia, label: 'Bauteil-Ø', onChange: (v) => { st.partDia = v; update(); } })),
        ),
        h('div', { class: 'hint' }, st.input === 'diff'
          ? 'Beispiel: Messuhr zeigt am Hochpunkt 0,05 mm mehr als am gegenüberliegenden Punkt, Abstand der Punkte 800 mm.'
          : 'Neigung in mm pro Meter (= µm pro mm).'),
      ),
      card('Auflagepunkte', supportsEditor(st.supports, update, { autoRadius: () => Math.round((st.partDia || 1000) * 0.4) }).el),
    );
  }

  function update() {
    persist();
    clear(out);
    const mag = st.input === 'diff'
      ? (Number.isFinite(st.diff) && st.dist > 0 ? st.diff / st.dist : null)
      : (Number.isFinite(st.slope) ? st.slope / 1000 : null);
    if (!Number.isFinite(mag) || mag === 0) {
      out.append(card('Ergebnis', h('div', { class: 'empty' }, 'Neigung eingeben.')));
      return;
    }
    const dir = { x: Math.cos(st.angle * DEG), y: Math.sin(st.angle * DEG) };
    // Fläche hoch bei angle -> Auflageebene mit Steigung -g;  Achse neigt nach angle -> +t
    const sgn = st.what === 'face' ? -1 : 1;
    const g = { x: sgn * mag * dir.x, y: sgn * mag * dir.y };
    const res = computeSupports(st.supports.list, g, { mode: st.supports.mode, defaultRadius: st.supports.radius || Math.round((st.partDia || 1000) * 0.4), pitch: st.supports.pitch });
    const faceHigh = st.what === 'face' ? st.angle : (st.angle + 180) % 360;
    out.append(
      card('Ergebnis', h('div', { class: 'kpis' },
        kpi('Neigung', `${fmtNum(Math.abs(mag) * 1000, 3)} mm/m`, st.what === 'face' ? `Fläche hoch bei ${deg(st.angle)}` : `Achse neigt nach ${deg(st.angle)}`, 'accent'),
        kpi('über Ø', `${mm(Math.abs(mag) * (st.partDia || 1000))} mm`, `Höhenunterschied über Ø ${fmtNum(st.partDia || 1000, 0)}`),
      )),
      card('Auflagepunkte – Verstellung', supportsResult(res)),
      card('Schnitt', h('div', { class: 'viz-2d' }, faceSection({ g: { x: -g.x, y: -g.y }, gAbs: Math.abs(mag), highAngle: faceHigh, partDia: st.partDia || 1000, supports: res }))),
    );
  }

  function pdfExport() {
    Keypad.close();
    const kp = out.querySelector('.kpis');
    if (!kp) { toast('Erst Neigung eingeben'); return; }
    const t = readTable(out.querySelector('table'));
    exportPdf({
      title: 'Auflagepunkte-Rechner', kind: 'Auflagepunkte', meta: {},
      kpis: readKpis(kp),
      tables: t ? [{ title: 'Auflagepunkte – Verstellung', ...t }] : [],
      figures: async () => {
        const svg = out.querySelector('.viz-2d svg');
        return svg ? [{ ...(await svgToImage(svg.cloneNode(true))), title: 'Schnitt', maxH: 300 }] : [];
      },
    });
  }

  root.append(
    pageHeader({ title: 'Auflagepunkte-Rechner', back: '#/plan', backLabel: 'Planlauf', crumbs: [{ label: 'Start', href: '#/' }, { label: 'Planlauf', href: '#/plan' }, { label: 'Auflagepunkte' }],
      actions: [actionBtn('reset', 'Neu', () => { st = newState(); render(); update(); }), actionBtn('pdf', 'PDF-Export', () => pdfExport())] }),
    h('div', { class: 'calc-grid' }, left, h('div', { class: 'col-out-wrap' }, out)),
  );
  render();
  update();
  return () => Keypad.close();
}
