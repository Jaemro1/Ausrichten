// Planlauf-Rechner: 1 bis 10 Messkreise, Best-Fit-Ebene, Korrektur über Auflagepunkte.
import { h, clear, segmented, icon, debounce, toast, ask } from '../ui/dom.js';
import { numField, Keypad } from '../ui/numfield.js';
import { measureCard, updateCard, newRing, nextId } from '../ui/measureCards.js';
import { vizPanel } from '../ui/vizpanel.js';
import { exportPdf, readKpis, readTable, svgToImage } from '../ui/pdf.js';
import { supportsEditor, supportsResult, defaultSupportState } from '../ui/supportsEditor.js';
import { computeFace } from '../core/face.js';
import { faceInstructions } from '../core/instructions.js';
import { evenAngles, DEG } from '../core/math.js';
import { mm, deg, fmtNum, UNITS, parseNum } from '../core/format.js';
import { getSettings, setSettings, loadDraft, saveDraft, clearDraft, saveProtocol } from '../core/store.js';
import { polarChart, unrolledChart, faceSection } from '../viz/charts.js';
import { pageHeader, actionBtn, card, foldCard, metaCard, instructionsView, kpi, beforeAfter, tolBadge, printHeader } from './common.js';

export const MAX_RINGS = 10;

export function newFaceState(n) {
  const cnt = getSettings().defaultPoints || 8;
  return {
    kind: 'face',
    n,
    meta: {},
    rings: Array.from({ length: n }, (_, i) => newRing(i, cnt, Math.max(200, 800 - i * 250))),
    criterion: 'lsq',
    tol: null,
    partDia: null,
    partH: null,
    supports: defaultSupportState(getSettings().defaultSupports || '3'),
  };
}

function exampleFill(st) {
  const g = { x: -0.00004, y: 0.00006 };
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  st.rings.forEach((r, i) => {
    const R = (r.dia || 600) / 2, sig = r.side === 'unten' ? -1 : 1;
    r.values = r.angles.map((phi) => {
      const v = sig * (0.02 * i + R * (g.x * Math.cos(phi * DEG) + g.y * Math.sin(phi * DEG)) + 0.003 * Math.cos(3 * phi * DEG) + 0.002 * rnd());
      return Math.round(v * 500) / 500;
    });
  });
  if (!st.meta.bauteil) st.meta.bauteil = 'Beispiel Flansch';
}

export function faceCalcView(root, params) {
  const n = Math.min(MAX_RINGS, Math.max(1, params.n || 1));
  let restored = false;
  let st;
  if (params.state) st = structuredClone(params.state);
  else {
    const d = loadDraft('face');
    if (d && d.n === n && d.rings && d.rings.length) { st = d; restored = d.rings.some((r) => r.values.some((v) => v !== null)); }
    else st = newFaceState(n);
  }
  st.rings.forEach((r) => (r.id = nextId()));

  let res = null;
  let sel = 0;
  const persist = debounce(() => saveDraft('face', st), 400);
  const left = h('div', { class: 'col-in', 'data-fieldscope': '' });
  const right = h('div', { class: 'col-out' });
  const kpiBox = h('div', { class: 'kpis' });
  const instrBox = h('div');
  // Auf/Zu-Zustand der aufklappbaren Karten bleibt beim Neuaufbau erhalten
  const ui = { preset: { open: false }, todo: { open: false } };
  const presetSummary = () => [st.criterion === 'minimax' ? 'Minimax' : 'Gauß', UNITS[getSettings().unit].label, Number.isFinite(st.tol) ? `Tol. ${mm(st.tol)}` : null].filter(Boolean).join(' · ');
  const todoSum = h('span', { class: 'muted small fold-sum' }, '');
  const todoCard = foldCard('Was ist zu tun?', null, ui.todo, instrBox);
  todoCard.querySelector('summary').appendChild(todoSum);
  const updateSummaries = (steps) => {
    const ps = left.querySelector('.fold-card .fold-sum');
    if (ps) ps.textContent = presetSummary();
    const first = steps && steps.find((x) => !x.note);
    todoSum.textContent = !steps || !steps.length ? 'erscheint nach der Eingabe'
      : `${steps.length} Schritt${steps.length === 1 ? '' : 'e'}` + (first ? ` · ${first.title}${first.big ? ': ' + first.big : ''}` : '');
  };
  const supBox = h('div');
  const tableBox = h('div', { class: 'table-wrap' });
  const cards = new Map();
  const tog = (r) => (phi) => { const c = cards.get(st.rings[r.idx]?.id); if (c) c.toggle(phi); };
  const title = n === 1 ? 'Planlauf – 1 Messkreis' : n > 2 ? 'Planlauf – Mehrere Messkreise' : 'Planlauf – 2 Messkreise';

  const autoSupR = () => {
    const ds = st.rings.map((r) => r.dia).filter((d) => d > 0);
    return ds.length ? Math.round(Math.max(...ds) / 2 * 0.85) : 250;
  };

  const legend = () => h('div', { class: 'legend' },
    h('span', { class: 'k k-meas' }, 'Messwerte'), h('span', { class: 'k k-fit' }, 'Best Fit (Schieflage)'), h('span', { class: 'k k-after' }, 'nach Korrektur'));
  const chips = (onPick) => {
    const valid = res && res.ok ? res.rings.filter((r) => r.valid && r.after) : [];
    if (valid.length <= 1) return '';
    return h('div', { class: 'chips' }, valid.map((r) => h('button', { type: 'button', class: 'chip' + (r.idx === sel ? ' on' : ''), onclick: () => { sel = r.idx; onPick(); } }, r.name)));
  };
  const cur = () => {
    if (!res || !res.ok) return null;
    const r = res.rings[sel];
    return r && r.valid && r.after ? r : res.rings.find((x) => x.valid && x.after);
  };
  // Fit-Kurve eines Rings aus der gemeinsamen Ebene
  const ringFit = (r) => (phi) => r.sigma * (r.c + r.R * (res.g.x * Math.cos(phi * DEG) + res.g.y * Math.sin(phi * DEG)));

  const viz = vizPanel({
    title: 'Grafik',
    model3d: () => (res && res.ok ? { type: 'face', ...res, partDia: st.partDia, partH: st.partH } : null),
    tabs: [
      { id: '3d', label: '3D' },
      {
        id: 'polar', label: 'Polar', render: (c) => {
          const r = cur();
          if (!r) return c.appendChild(h('div', { class: 'empty' }, 'Noch keine auswertbaren Messwerte.'));
          const f = ringFit(r);
          c.append(chips(() => viz.refresh()), h('div', { class: 'polar-wrap' },
            polarChart({ points: r.points, excluded: r.excluded, onToggle: tog(r), fitted: f, c: r.sigma * r.c, after: r.after, cAfter: r.sigma * r.c, high: r.sigma > 0 ? res.highAngle : res.lowAngle }),
            h('div', { class: 'polar-info' },
              h('h4', {}, `${r.name} · Ø ${fmtNum(r.R * 2, 0)} mm · Messuhr ${r.side === 'unten' ? 'von unten' : 'von oben'}`),
              kpi('Planlauf gemessen', `${mm(r.tirBefore)} mm`),
              kpi('davon Schieflage', `${mm(r.tiltPart)} mm`),
              kpi('Hochpunkt Fläche', deg(res.highAngle)),
              kpi('nach Korrektur', `${mm(r.tirAfter)} mm`, 'Rest = Form / Welligkeit', 'good'),
              legend(),
            )));
        },
      },
      {
        id: 'unrolled', label: 'Abwicklung', render: (c) => {
          const r = cur();
          if (!r) return c.appendChild(h('div', { class: 'empty' }, 'Noch keine auswertbaren Messwerte.'));
          c.append(chips(() => viz.refresh()), unrolledChart({ points: r.points, excluded: r.excluded, onToggle: tog(r), fitted: ringFit(r), after: r.after, high: r.sigma > 0 ? res.highAngle : res.lowAngle }), legend());
        },
      },
      {
        id: 'section', label: 'Schnitt', render: (c) => {
          if (!res || !res.ok) return c.appendChild(h('div', { class: 'empty' }, 'Noch keine auswertbaren Messwerte.'));
          const maxD = Math.max(...res.rings.filter((r) => r.R).map((r) => r.R * 2));
          c.append(faceSection({ g: res.g, gAbs: res.gAbs, highAngle: res.highAngle, partDia: st.partDia || maxD * 1.08, partH: st.partH, supports: res.supports }));
        },
      },
    ],
  });
  const vizRefresh = debounce(() => viz.refresh(), 120);

  function renderInputs() {
    clear(left);
    cards.clear();
    if (restored) {
      left.appendChild(h('div', { class: 'banner' }, 'Letzte Eingaben wiederhergestellt.',
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { st = newFaceState(n); restored = false; changed(true); } }, 'Neu beginnen')));
    }
    left.appendChild(metaCard(st.meta, () => persist()));
    left.appendChild(foldCard('Voreinstellungen', presetSummary(), ui.preset,
      h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('span', {}, 'Best-Fit-Kriterium'),
          segmented([['lsq', 'Gauß'], ['minimax', 'Minimax']], st.criterion, (v) => { st.criterion = v; changed(); }, { small: true })),
        h('div', { class: 'field' }, h('span', {}, 'Eingabe Messwerte in'),
          segmented(Object.entries(UNITS).map(([k, u]) => [k, u.label]), getSettings().unit, (v) => { setSettings({ unit: v }); renderInputs(); }, { small: true })),
        h('label', { class: 'field' }, h('span', {}, 'Toleranz Planlauf [mm] (optional)'),
          numField({ kind: 'smm', value: st.tol, placeholder: 'z. B. 0,02', label: 'Toleranz Planlauf', onChange: (v) => { st.tol = v; changed(); } })),
        h('div', { class: 'grid2 tight' },
          h('label', { class: 'field' }, h('span', {}, 'Bauteil-Ø [mm]'), numField({ kind: 'mm', value: st.partDia, placeholder: 'für 3D', label: 'Bauteil-Durchmesser', onChange: (v) => { st.partDia = v; changed(); } })),
          h('label', { class: 'field' }, h('span', {}, 'Höhe [mm]'), numField({ kind: 'mm', value: st.partH, placeholder: 'für 3D', label: 'Bauteil-Höhe', onChange: (v) => { st.partH = v; changed(); } })),
        ),
      ),
    ));
    st.rings.forEach((r, i) => left.appendChild(ringCard(r, i)));
    if (st.rings.length < MAX_RINGS) {
      left.appendChild(h('button', {
        type: 'button', class: 'btn btn-wide',
        onclick: () => {
          const last = st.rings[st.rings.length - 1];
          const nr = newRing(st.rings.length, last ? last.count : 8, last ? Math.max(100, (last.dia || 600) - 150) : 600);
          if (last) { nr.angles = [...last.angles]; nr.values = new Array(nr.angles.length).fill(null); }
          st.rings.push(nr);
          changed(true);
        },
      }, icon('plus'), `Messkreis hinzufügen (${st.rings.length}/${MAX_RINGS})`));
    }
    left.appendChild(card('Auflagepunkte',
      h('div', { class: 'hint' }, 'Wo liegt das Bauteil auf? Daraus wird berechnet, wie viel an jedem Punkt unterlegt bzw. verstellt werden muss.'),
      supportsEditor(st.supports, () => changed(), { autoRadius: autoSupR }).el,
    ));
  }

  function ringCard(r, i) {
    const c = measureCard(r, {
      kind: 'face', changed,
      onRemove: st.rings.length > 1 ? () => { st.rings.splice(i, 1); st.rings.forEach((x, k) => { if (/^Planlauf \d+$/.test(x.name)) x.name = `Planlauf ${k + 1}`; }); changed(true); } : null,
    });
    cards.set(r.id, c);
    return c.el;
  }

  function updateResults() {
    res = computeFace(st);
    clear(kpiBox); clear(instrBox); clear(supBox); clear(tableBox);
    st.rings.forEach((r, i) => updateCard(cards.get(r.id), r, res.rings[i], 'face'));
    if (!res.ok) {
      kpiBox.appendChild(h('div', { class: 'empty' }, res.message));
      updateSummaries(null);
      vizRefresh();
      return;
    }
    kpiBox.append(
      kpi('Planlauf max.', beforeAfter(res.maxTirBefore, res.maxTirAfter, st.tol), 'größter Planlauf aller Messkreise · Rest = Form / Welligkeit, durch Ausrichten nicht zu beheben', 'wide'),
      kpi('Neigung', `${fmtNum(res.gPerMeter, 3)} mm/m`, `Hochpunkt bei ${deg(res.highAngle)}`, 'accent'),
    );
    const steps = faceInstructions(res);
    instrBox.appendChild(instructionsView(steps));
    updateSummaries(steps);
    if (res.supports) supBox.appendChild(card('Auflagepunkte – Verstellung', supportsResult(res.supports)));
    tableBox.appendChild(h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, ['Messkreis', 'Ø', 'Messuhr', 'PL vorher', 'Schieflage', 'Form', 'PL nachher', ''].map((x) => h('th', {}, x)))),
      h('tbody', {}, res.rings.map((r) => h('tr', { class: r.after ? '' : 'muted' },
        h('td', { class: 'b' }, r.name), h('td', {}, r.R ? fmtNum(r.R * 2, 0) : '–'), h('td', {}, r.side === 'unten' ? 'unten' : 'oben'),
        h('td', {}, r.after ? mm(r.tirBefore) : '–'), h('td', {}, r.after ? mm(r.tiltPart) : '–'), h('td', {}, r.fit ? mm(r.form) : '–'),
        h('td', { class: 'b good' }, r.after ? mm(r.tirAfter) : '–'), h('td', {}, r.after ? tolBadge(r.tirAfter, st.tol) : ''),
      )))));
    vizRefresh();
  }

  const updDeb = debounce(updateResults, 60);
  function changed(structural = false) {
    persist();
    if (structural) { renderInputs(); updateResults(); } else updDeb();
  }

  const actions = [
    actionBtn('demo', 'Beispiel', () => { exampleFill(st); changed(true); toast('Beispielwerte geladen'); }),
    actionBtn('reset', 'Neu', async () => { if (await ask('Alle Eingaben löschen und neu beginnen?', { ok: 'Löschen', danger: true })) { st = newFaceState(n); clearDraft('face'); restored = false; changed(true); } }),
    actionBtn('save', 'Speichern', async () => {
      const name = await ask('Name für das Protokoll:', { input: st.meta.bauteil || st.meta.auftrag || `Planlauf ${new Date().toLocaleDateString('de-DE')}`, ok: 'Speichern' });
      if (name === null) return;
      const e = saveProtocol(st, name);
      st.protocolId = e.id;
      toast('Gespeichert');
    }),
    actionBtn('pdf', 'PDF-Export', () => pdfExport()),
  ];
  function pdfExport() {
    Keypad.close();
    if (!res || !res.ok) { toast('Erst Messwerte eingeben'); return; }
    const sup = readTable(supBox.querySelector('table'));
    exportPdf({
      title, kind: 'Planlauf', meta: st.meta,
      kpis: readKpis(kpiBox),
      steps: faceInstructions(res),
      tables: [sup && { title: 'Auflagepunkte – Verstellung', ...sup }, { title: 'Übersicht Messkreise', ...readTable(tableBox.querySelector('table')) }].filter(Boolean),
      figures: async () => {
        const list = [async () => {
          const s3 = await viz.snapshot3d({ width: 1500, height: 1000 });
          return s3 && { title: '3D-Ansicht – Abweichungen überhöht', img: s3, w: s3.width, h: s3.height, maxH: 340 };
        }];
        for (const r of res.rings.filter((x) => x.valid && x.after && x.fit)) {
          list.push(async () => ({ ...(await svgToImage(polarChart({ points: r.points, excluded: r.excluded, fitted: ringFit(r), c: r.sigma * r.c, after: r.after, cAfter: r.sigma * r.c, high: r.sigma > 0 ? res.highAngle : res.lowAngle }))),
            title: `${r.name} · Ø ${fmtNum(r.R * 2, 0)} mm – Polardiagramm`, maxH: 250, half: true }));
        }
        return list;
      },
      afterFigures: () => viz.refreshTheme(),
    });
  }

  let ph = printHeader(title, st.meta);
  const onBeforePrint = () => { const n2 = printHeader(title, st.meta); ph.replaceWith(n2); ph = n2; };
  window.addEventListener('beforeprint', onBeforePrint);
  root.append(
    pageHeader({ title, back: '#/plan', backLabel: 'Planlauf', crumbs: [{ label: 'Start', href: '#/' }, { label: 'Planlauf', href: '#/plan' }, { label: title.replace('Planlauf – ', '') }], actions }),
    ph,
    h('div', { class: 'calc-grid' }, left, h('div', { class: 'col-out-wrap' }, right)),
  );
  right.append(card('Ergebnis', kpiBox), supBox, viz.el, card('Übersicht Messkreise', tableBox), todoCard);
  renderInputs();
  updateResults();
  return () => { viz.dispose(); Keypad.close(); window.removeEventListener('beforeprint', onBeforePrint); };
}
