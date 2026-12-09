// Rundlauf-Rechner: 1 bis 15 Messebenen, Best Fit über Schieben/Kippen.
import { h, clear, segmented, icon, debounce, toast, ask } from '../ui/dom.js';
import { numField, Keypad } from '../ui/numfield.js';
import { measureCard, updateCard, newPlane, nextId } from '../ui/measureCards.js';
export { newPlane };
import { vizPanel } from '../ui/vizpanel.js';
import { exportPdf, readKpis, readTable, svgToImage } from '../ui/pdf.js';
import { jawSelector } from '../ui/jawSelector.js';
import { supportsEditor, supportsResult, defaultSupportState } from '../ui/supportsEditor.js';
import { computeRunout, defaultSupportRadius, RUNOUT_STRATEGIES } from '../core/runout.js';
import { runoutInstructions } from '../core/instructions.js';
import { evenAngles, DEG } from '../core/math.js';
import { mm, deg, fmtNum, UNITS, parseNum } from '../core/format.js';
import { getSettings, setSettings, loadDraft, saveDraft, clearDraft, saveProtocol } from '../core/store.js';
import { polarChart, unrolledChart, axisCharts } from '../viz/charts.js';
import { pageHeader, actionBtn, card, foldCard, metaCard, instructionsView, kpi, beforeAfter, tolBadge, printHeader } from './common.js';

export const MAX_PLANES = 15;

export function newRunoutState(n) {
  const cnt = getSettings().defaultPoints || 8;
  const step = n > 5 ? 250 : 200;
  return {
    kind: 'runout',
    n,
    meta: {},
    planes: Array.from({ length: n }, (_, i) => newPlane(i, cnt, n === 1 ? 100 : 50 + i * step)),
    strategy: n >= 2 ? 'shiftTilt' : 'shift',
    criterion: 'lsq',
    tol: null,
    supports: defaultSupportState(getSettings().defaultSupports || '3'),
  };
}

function exampleFill(st) {
  const s = { x: 0.035, y: -0.022 }, t = { x: 0.00007, y: 0.00004 };
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  st.planes.forEach((p) => {
    const sig = p.mode === 'innen' ? -1 : 1;
    const d = { x: s.x + t.x * p.z, y: s.y + t.y * p.z };
    p.values = p.angles.map((phi) => {
      const v = 0.05 + sig * (d.x * Math.cos(phi * DEG) + d.y * Math.sin(phi * DEG)) + 0.004 * Math.cos(2 * phi * DEG + p.z / 300) + 0.003 * rnd();
      return Math.round(v * 500) / 500; // auf 0,002 gerundet wie abgelesen
    });
  });
  if (!st.meta.bauteil) st.meta.bauteil = st.planes.length > 2 ? 'Beispiel Rohr' : 'Beispiel Welle';
}

export function runoutCalcView(root, params) {
  const n = Math.min(MAX_PLANES, Math.max(1, params.n || 1));
  let restored = false;
  let st;
  if (params.state) st = structuredClone(params.state);
  else {
    const d = loadDraft('runout');
    if (d && d.n === n && d.planes && d.planes.length) { st = d; restored = d.planes.some((p) => p.values.some((v) => v !== null)); }
    else st = newRunoutState(n);
  }
  st.planes.forEach((p) => (p.id = nextId()));

  let res = null;
  let selPlane = 0;
  const persist = debounce(() => saveDraft('runout', st), 400);

  const left = h('div', { class: 'col-in', 'data-fieldscope': '' });
  const right = h('div', { class: 'col-out' });
  const kpiBox = h('div', { class: 'kpis' });
  const instrBox = h('div');
  // Auf/Zu-Zustand der aufklappbaren Karten bleibt beim Neuaufbau erhalten
  const ui = { preset: { open: false }, todo: { open: false } };
  const presetSummary = () => [RUNOUT_STRATEGIES[st.strategy], st.criterion === 'minimax' ? 'Minimax' : 'Gauß', UNITS[getSettings().unit].label, Number.isFinite(st.tol) ? `Tol. ${mm(st.tol)}` : null].filter(Boolean).join(' · ');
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
  const tog = (p) => (phi) => { const c = cards.get(st.planes[p.idx]?.id); if (c) c.toggle(phi); };

  const title = n === 1 ? 'Rundlauf – 1 Ebene' : n > 5 ? 'Rundlauf – Rohr / Mehrere Ebenen' : `Rundlauf – ${n} Ebenen`;

  // ---------- Grafik
  const legend = () => h('div', { class: 'legend' },
    h('span', { class: 'k k-meas' }, 'Messwerte'), h('span', { class: 'k k-fit' }, 'Best Fit'), h('span', { class: 'k k-after' }, 'nach Korrektur'));
  const planeChips = (onPick) => {
    const valid = res && res.ok ? res.planes.filter((p) => p.valid) : [];
    if (valid.length <= 1) return null;
    return h('div', { class: 'chips' }, valid.map((p) => h('button', {
      type: 'button', class: 'chip' + (p.idx === selPlane ? ' on' : ''), onclick: () => { selPlane = p.idx; onPick(); },
    }, p.name)));
  };
  const curPlane = () => {
    if (!res || !res.ok) return null;
    return res.planes[selPlane] && res.planes[selPlane].valid ? res.planes[selPlane] : res.planes.find((p) => p.valid);
  };
  const viz = vizPanel({
    title: 'Grafik',
    model3d: () => (res && res.ok ? { type: 'runout', ...res } : null),
    tabs: [
      { id: '3d', label: '3D' },
      {
        id: 'polar', label: 'Polar', render: (c) => {
          const p = curPlane();
          if (!p) return c.appendChild(h('div', { class: 'empty' }, 'Noch keine auswertbaren Messwerte.'));
          c.append(planeChips(() => viz.refresh()) || '', h('div', { class: 'polar-wrap' },
            polarChart({ points: p.points, excluded: p.excluded, onToggle: tog(p), fitted: p.fit.fitted, c: p.fit.c, after: p.after, cAfter: p.fit.c, high: p.fit.highDeg,
              jaws: res.strategy !== 'tilt' ? res.jaws : null }),
            h('div', { class: 'polar-info' },
              h('h4', {}, `${p.name} · z = ${fmtNum(p.z, 0)} mm · ${p.mode === 'innen' ? 'innen' : 'außen'}`),
              kpi('Rundlauf gemessen', `${mm(p.tirMeasured)} mm`),
              kpi('Exzentrizität e', `${mm(p.ecc)} mm`, `Mittelpunkt versetzt Richtung ${deg(p.offsetAngle)}`),
              kpi('Hochpunkt Messuhr', deg(p.fit.highDeg)),
              kpi('Formfehler', `${mm(p.form)} mm`, 'nicht ausrichtbar'),
              kpi('nach Korrektur', `${mm(p.tirAfter)} mm`, null, 'good'),
              legend(),
            )));
        },
      },
      {
        id: 'unrolled', label: 'Abwicklung', render: (c) => {
          const p = curPlane();
          if (!p) return c.appendChild(h('div', { class: 'empty' }, 'Noch keine auswertbaren Messwerte.'));
          c.append(planeChips(() => viz.refresh()) || '', unrolledChart({ points: p.points, excluded: p.excluded, onToggle: tog(p), fitted: p.fit.fitted, after: p.after, high: p.fit.highDeg }), legend());
        },
      },
      {
        id: 'axis', label: 'Achsverlauf', render: (c) => {
          if (!res || !res.ok || res.planes.filter((p) => p.valid).length < 2) return c.appendChild(h('div', { class: 'empty' }, 'Achsverlauf braucht mindestens 2 ausgewertete Ebenen.'));
          c.append(axisCharts({ planes: res.planes, s: res.s, t: res.t, zTop: res.zTop, dirAngle: Math.round(res.tAbs > 0 ? res.tAngle : res.sAngle) }),
            h('div', { class: 'legend' }, h('span', { class: 'k k-meas' }, 'Mittelpunkt je Ebene (Ist)'), h('span', { class: 'k k-fit' }, 'Best-Fit-Achse'), h('span', { class: 'k k-after' }, 'Rest nach Korrektur'), h('span', { class: 'k k-axis' }, 'Tischachse')));
        },
      },
    ],
  });
  const vizRefresh = debounce(() => viz.refresh(), 120);

  // ---------- Eingaben
  function renderInputs() {
    clear(left);
    cards.clear();
    if (restored) {
      left.appendChild(h('div', { class: 'banner' }, 'Letzte Eingaben wiederhergestellt.',
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { st = newRunoutState(n); restored = false; changed(true); } }, 'Neu beginnen')));
    }
    left.appendChild(metaCard(st.meta, () => persist()));
    const unitSeg = segmented(Object.entries(UNITS).map(([k, u]) => [k, u.label]), getSettings().unit, (v) => { setSettings({ unit: v }); renderInputs(); }, { small: true });
    left.appendChild(foldCard('Voreinstellungen', presetSummary(), ui.preset,
      h('div', { class: 'grid2' },
        h('div', { class: 'field span2' }, h('span', {}, 'Korrektur'),
          segmented(Object.entries(RUNOUT_STRATEGIES), st.strategy, (v) => { st.strategy = v; changed(true); }, { small: true })),
        st.strategy !== 'tilt' ? h('div', { class: 'field span2' }, h('span', {}, 'Backen zum Schieben (4 Stück)'), jawSelector(() => changed())) : null,
        h('div', { class: 'field' }, h('span', {}, 'Best-Fit-Kriterium'),
          segmented([['lsq', 'Gauß'], ['minimax', 'Minimax']], st.criterion, (v) => { st.criterion = v; changed(); }, { small: true })),
        h('div', { class: 'field' }, h('span', {}, 'Eingabe Messwerte in'), unitSeg),
        h('label', { class: 'field' }, h('span', {}, 'Toleranz Rundlauf [mm] (optional)'),
          numField({ kind: 'smm', value: st.tol, placeholder: 'z. B. 0,02', label: 'Toleranz Rundlauf', onChange: (v) => { st.tol = v; changed(); } })),
      ),
      h('div', { class: 'hint' }, st.criterion === 'minimax'
        ? 'Minimax: macht den größten Rundlauf aller Ebenen so klein wie möglich.'
        : 'Gauß: mittelt alle Ebenen (kleinste Fehlerquadrate) – robust und üblich.'),
    ));

    st.planes.forEach((p, i) => left.appendChild(planeCard(p, i)));

    if (st.planes.length < MAX_PLANES) {
      left.appendChild(h('button', {
        type: 'button', class: 'btn btn-wide',
        onclick: () => {
          const last = st.planes[st.planes.length - 1];
          const prev = st.planes[st.planes.length - 2];
          const dz = last && prev ? last.z - prev.z : 200;
          const np = newPlane(st.planes.length, last ? last.count : 8, last ? last.z + (dz || 200) : 100);
          if (last) { np.dia = last.dia; np.mode = last.mode; np.angles = [...last.angles]; np.values = new Array(np.angles.length).fill(null); }
          st.planes.push(np);
          st.n = st.n; // Route bleibt gleich
          changed(true);
          setTimeout(() => left.querySelector(`[data-plane="${np.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
        },
      }, icon('plus'), `Messebene hinzufügen (${st.planes.length}/${MAX_PLANES})`));
    }

    if (st.strategy !== 'shift' && st.planes.length > 0) {
      left.appendChild(card('Auflagepunkte (zum Kippen)',
        h('div', { class: 'hint' }, 'Wo liegt das Bauteil auf dem Drehtisch auf bzw. wo kann es angehoben werden (Keile, Stellschrauben, Unterlagen)?'),
        supportsEditor(st.supports, () => changed(), { autoRadius: () => defaultSupportRadius(st.planes) }).el,
      ));
    }
  }

  function planeCard(p, i) {
    const c = measureCard(p, {
      kind: 'runout', changed,
      onRemove: st.planes.length > 1 ? () => { st.planes.splice(i, 1); renumber(); changed(true); } : null,
    });
    cards.set(p.id, c);
    return c.el;
  }

  function renumber() {
    st.planes.forEach((p, i) => { if (/^Ebene \d+$/.test(p.name)) p.name = `Ebene ${i + 1}`; });
  }

  // ---------- Ergebnisse
  function updateResults() {
    res = computeRunout({ ...st, jawOffset: getSettings().jawOffset, supports: st.strategy === 'shift' ? null : st.supports });
    clear(kpiBox); clear(instrBox); clear(supBox); clear(tableBox);
    st.planes.forEach((p, i) => updateCard(cards.get(p.id), p, res.planes[i], 'runout'));
    if (!res.ok) {
      kpiBox.appendChild(h('div', { class: 'empty' }, res.message));
      updateSummaries(null);
      vizRefresh();
      return;
    }
    kpiBox.append(
      kpi('Rundlauf max.', beforeAfter(res.maxTirBefore, res.maxTirAfter, st.tol), res.planes.filter((p) => p.valid).length > 1 ? 'größter Rundlauf aller Messebenen · Rest = Formfehler, durch Ausrichten nicht zu beheben' : 'Rest = Formfehler, durch Ausrichten nicht zu beheben', 'wide'),
      res.strategy !== 'tilt' && res.jaws ? kpi('Schieben (Backen)', res.jaws.pushes.length ? res.jaws.pushes.flatMap((p) => [h('span', { class: 'nw' }, `${deg(p.angle)}: ${mm(p.amount)}`), ' ']) : '–', `gesamt ${mm(res.sAbs)} mm Richtung ${deg(res.moveAngle)}`, 'accent') : null,
      res.strategy !== 'shift' ? kpi('Kippen', `${fmtNum(res.tPerMeter, 3)} mm/m`, `neigt Richtung ${deg(res.tAngle)}`, 'accent') : null,
    );
    const steps = runoutInstructions(res);
    instrBox.appendChild(instructionsView(steps));
    updateSummaries(steps);
    if (res.supports && res.strategy !== 'shift') supBox.appendChild(card('Auflagepunkte – Verstellung', supportsResult(res.supports)));

    const rows = res.planes.map((p) => h('tr', { class: p.valid ? '' : 'muted' },
      h('td', { class: 'b' }, p.name), h('td', {}, fmtNum(p.z, 0)), h('td', {}, p.mode === 'innen' ? 'innen' : 'außen'),
      h('td', {}, p.valid ? mm(p.tirMeasured) : '–'), h('td', {}, p.valid ? mm(p.ecc) : '–'), h('td', {}, p.valid ? deg(p.fit.highDeg) : '–'),
      h('td', {}, p.valid ? mm(p.form) : '–'), h('td', { class: 'b good' }, p.valid ? mm(p.tirAfter) : '–'), h('td', {}, p.valid ? tolBadge(p.tirAfter, st.tol) : ''),
    ));
    tableBox.appendChild(h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, ['Ebene', 'z', 'Messung', 'RL vorher', 'e', 'Hochpunkt', 'Form', 'RL nachher', ''].map((x) => h('th', {}, x)))),
      h('tbody', {}, rows)));
    vizRefresh();
  }

  const updDeb = debounce(updateResults, 60);
  function changed(structural = false) {
    persist();
    if (structural) { renderInputs(); updateResults(); } else updDeb();
  }

  // ---------- Aktionen
  const actions = [
    actionBtn('demo', 'Beispiel', () => { exampleFill(st); changed(true); toast('Beispielwerte geladen'); }),
    actionBtn('reset', 'Neu', async () => { if (await ask('Alle Eingaben löschen und neu beginnen?', { ok: 'Löschen', danger: true })) { st = newRunoutState(n); clearDraft('runout'); restored = false; changed(true); } }),
    actionBtn('save', 'Speichern', async () => {
      const name = await ask('Name für das Protokoll:', { input: st.meta.bauteil || st.meta.auftrag || `Rundlauf ${new Date().toLocaleDateString('de-DE')}`, ok: 'Speichern' });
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
      title, kind: 'Rundlauf', meta: st.meta,
      kpis: readKpis(kpiBox),
      steps: runoutInstructions(res),
      tables: [sup && { title: 'Auflagepunkte – Verstellung', ...sup }, { title: 'Übersicht Ebenen', ...readTable(tableBox.querySelector('table')) }].filter(Boolean),
      figures: async () => {
        const list = [async () => {
          const s3 = await viz.snapshot3d({ width: 1500, height: 1000 });
          return s3 && { title: '3D-Ansicht – Abweichungen überhöht', img: s3, w: s3.width, h: s3.height, maxH: 340 };
        }];
        for (const p of res.planes.filter((x) => x.valid)) {
          list.push(async () => ({ ...(await svgToImage(polarChart({ points: p.points, excluded: p.excluded, fitted: p.fit.fitted, c: p.fit.c, after: p.after, cAfter: p.fit.c, high: p.fit.highDeg, jaws: res.strategy !== 'tilt' ? res.jaws : null }))),
            title: `${p.name} · z = ${fmtNum(p.z, 0)} mm – Polardiagramm`, maxH: 250, half: true }));
        }
        if (res.planes.filter((x) => x.valid).length >= 2) {
          list.push(async () => {
            const wrap = axisCharts({ planes: res.planes, s: res.s, t: res.t, zTop: res.zTop, dirAngle: Math.round(res.tAbs > 0 ? res.tAngle : res.sAngle) });
            const svgs = [...wrap.querySelectorAll(':scope > svg, :scope svg')].filter((x, i, a) => !a.some((y) => y !== x && y.contains(x)));
            const out = [];
            for (const [k, svg] of svgs.entries()) out.push({ ...(await svgToImage(svg)), title: k < svgs.length - 1 ? `Achsverlauf – Seitenansicht ${k + 1}` : 'Achsverlauf – Draufsicht', maxH: 260, half: true });
            return out;
          });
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
    pageHeader({ title, back: '#/rund', backLabel: 'Rundlauf', crumbs: [{ label: 'Start', href: '#/' }, { label: 'Rundlauf', href: '#/rund' }, { label: title.replace('Rundlauf – ', '') }], actions }),
    ph,
    h('div', { class: 'calc-grid' },
      left,
      h('div', { class: 'col-out-wrap' }, right),
    ),
  );
  right.append(
    card('Ergebnis', kpiBox),
    supBox,
    viz.el,
    card('Übersicht Ebenen', tableBox),
    todoCard,
  );
  renderInputs();
  updateResults();

  return () => { viz.dispose(); Keypad.close(); window.removeEventListener('beforeprint', onBeforePrint); };
}
