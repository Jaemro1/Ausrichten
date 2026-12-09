// Kombinierter Rechner: Rundlauf-Ebenen + Planlauf-Messkreise an einem Bauteil, gemeinsamer Best Fit.
import { h, clear, segmented, icon, debounce, toast, ask } from '../ui/dom.js';
import { numField, Keypad } from '../ui/numfield.js';
import { vizPanel } from '../ui/vizpanel.js';
import { exportPdf, readKpis, readTable, svgToImage } from '../ui/pdf.js';
import { jawSelector } from '../ui/jawSelector.js';
import { supportsEditor, supportsResult, defaultSupportState } from '../ui/supportsEditor.js';
import { measureCard, updateCard, newPlane, newRing, nextId } from '../ui/measureCards.js';
import { computeCombined, COMBINED_STRATEGIES, PRIORITIES } from '../core/combined.js';
import { combinedInstructions } from '../core/instructions.js';
import { DEG } from '../core/math.js';
import { mm, deg, fmtNum, UNITS } from '../core/format.js';
import { getSettings, setSettings, loadDraft, saveDraft, clearDraft, saveProtocol } from '../core/store.js';
import { polarChart, unrolledChart, axisCharts, faceSection } from '../viz/charts.js';
import { pageHeader, actionBtn, card, foldCard, metaCard, instructionsView, kpi, beforeAfter, tolBadge, printHeader } from './common.js';

export const MAX_PLANES = 15, MAX_RINGS = 6;
export const COMBINED_PRESETS = {
  '1-1': { planes: 1, rings: 1, title: '1 Rundlauf + 1 Planlauf' },
  '2-1': { planes: 2, rings: 1, title: '2 Rundläufe + 1 Planlauf' },
  '4-2': { planes: 4, rings: 2, title: 'Mehrere Rund- & Planläufe' },
};

export function newCombinedState(key) {
  const pr = COMBINED_PRESETS[key] || COMBINED_PRESETS['1-1'];
  const cnt = getSettings().defaultPoints || 8;
  return {
    kind: 'combined',
    key,
    meta: {},
    planes: Array.from({ length: pr.planes }, (_, i) => newPlane(i, cnt, pr.planes === 1 ? 100 : 50 + i * 200, `Rundlauf ${i + 1}`)),
    rings: Array.from({ length: pr.rings }, (_, i) => newRing(i, cnt, 800 - i * 300, `Planlauf ${i + 1}`)),
    strategy: 'shiftTilt',
    criterion: 'lsq',
    priority: 'balanced',
    tolRun: null,
    tolFace: null,
    supports: defaultSupportState(getSettings().defaultSupports || '3'),
  };
}

function exampleFill(st) {
  const s = { x: 0.03, y: -0.02 }, t = { x: 0.00008, y: -0.00003 };
  const gf = { x: -t.x + 0.00002, y: -t.y + 0.000015 }; // Fläche fast rechtwinklig zur Achse
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  const round = (v) => Math.round(v * 500) / 500;
  st.planes.forEach((p) => {
    const sig = p.mode === 'innen' ? -1 : 1;
    const d = { x: s.x + t.x * p.z, y: s.y + t.y * p.z };
    p.values = p.angles.map((phi) => round(0.05 + sig * (d.x * Math.cos(phi * DEG) + d.y * Math.sin(phi * DEG)) + 0.003 * Math.cos(2 * phi * DEG) + 0.002 * rnd()));
  });
  st.rings.forEach((r, i) => {
    const R = (r.dia || 600) / 2, sig = r.side === 'unten' ? -1 : 1;
    r.values = r.angles.map((phi) => round(sig * (0.02 * i + R * (gf.x * Math.cos(phi * DEG) + gf.y * Math.sin(phi * DEG)) + 0.002 * Math.cos(3 * phi * DEG) + 0.002 * rnd())));
  });
  if (!st.meta.bauteil) st.meta.bauteil = 'Beispiel Gehäuse';
}

export function combinedCalcView(root, params) {
  const key = COMBINED_PRESETS[params.key] ? params.key : '1-1';
  let restored = false;
  let st;
  if (params.state) st = structuredClone(params.state);
  else {
    const d = loadDraft('combined');
    if (d && d.key === key && d.planes && d.rings) { st = d; restored = [...d.planes, ...d.rings].some((x) => x.values.some((v) => v !== null)); }
    else st = newCombinedState(key);
  }
  [...st.planes, ...st.rings].forEach((x) => (x.id = nextId()));

  let res = null;
  let sel = 'p0';
  const persist = debounce(() => saveDraft('combined', st), 400);
  const left = h('div', { class: 'col-in', 'data-fieldscope': '' });
  const right = h('div', { class: 'col-out' });
  const kpiBox = h('div', { class: 'kpis' });
  const instrBox = h('div');
  // Auf/Zu-Zustand der aufklappbaren Karten bleibt beim Neuaufbau erhalten
  const ui = { preset: { open: false }, todo: { open: false } };
  const presetSummary = () => [PRIORITIES[st.priority]?.label, COMBINED_STRATEGIES[st.strategy], st.criterion === 'minimax' ? 'Minimax' : 'Gauß', UNITS[getSettings().unit].label].filter(Boolean).join(' · ');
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
  const tog = (x) => (phi) => { const src = x.kind === 'runout' ? st.planes[x.it.idx] : st.rings[x.it.idx]; const c = src && cards.get(src.id); if (c) c.toggle(phi); };
  const title = 'Rund- & Planlauf kombiniert';

  // ---------- Grafik
  const items = () => {
    if (!res || !res.ok) return [];
    return [
      ...res.planes.filter((p) => p.valid).map((p) => ({ key: `p${p.idx}`, kind: 'runout', it: p })),
      ...res.rings.filter((r) => r.after && r.points.length >= 3 && r.fit).map((r) => ({ key: `r${r.idx}`, kind: 'face', it: r })),
    ];
  };
  const curItem = () => { const all = items(); return all.find((x) => x.key === sel) || all[0] || null; };
  const chips = (onPick) => {
    const all = items();
    if (all.length <= 1) return '';
    return h('div', { class: 'chips' }, all.map((x) => h('button', {
      type: 'button', class: 'chip' + (x.key === (curItem() || {}).key ? ' on' : '') + (x.kind === 'face' ? ' chip-face' : ''),
      onclick: () => { sel = x.key; onPick(); },
    }, x.it.name)));
  };
  const legend = () => h('div', { class: 'legend' },
    h('span', { class: 'k k-meas' }, 'Messwerte'), h('span', { class: 'k k-fit' }, 'Best Fit'), h('span', { class: 'k k-after' }, 'nach Korrektur'));
  const empty = (c) => c.appendChild(h('div', { class: 'empty' }, 'Noch keine auswertbaren Messwerte.'));

  const viz = vizPanel({
    title: 'Grafik',
    model3d: () => {
      if (!res || !res.ok) return null;
      const fb = res.faceBefore;
      return {
        type: 'combined', ...res,
        faceModel: fb ? { type: 'face', rings: res.rings, g: fb.g, gAbs: Math.hypot(fb.g.x, fb.g.y), highAngle: fb.highAngle, lowAngle: (fb.highAngle + 180) % 360, supports: res.supports } : null,
      };
    },
    tabs: [
      { id: '3d', label: '3D' },
      {
        id: 'polar', label: 'Polar', render: (c) => {
          const x = curItem();
          if (!x) return empty(c);
          const p = x.it;
          const isRun = x.kind === 'runout';
          c.append(chips(() => viz.refresh()), h('div', { class: 'polar-wrap' },
            polarChart({ points: p.points, excluded: p.excluded, onToggle: tog(x), fitted: p.fit.fitted, c: p.fit.c, after: p.after, cAfter: p.fit.c, high: p.fit.highDeg,
              jaws: isRun && res.strategy !== 'tilt' ? res.jaws : null }),
            h('div', { class: 'polar-info' },
              h('h4', {}, isRun ? `${p.name} · Rundlauf · z = ${fmtNum(p.z, 0)} mm` : `${p.name} · Planlauf · Ø ${fmtNum(p.R * 2, 0)} mm`),
              kpi(isRun ? 'Rundlauf gemessen' : 'Planlauf gemessen', `${mm(isRun ? p.tirMeasured : p.tirBefore)} mm`),
              isRun ? kpi('Exzentrizität e', `${mm(p.ecc)} mm`) : kpi('Hochpunkt Fläche', deg(p.highAngle ?? p.fit.highDeg)),
              kpi('Formfehler', `${mm(p.fit.form)} mm`, 'nicht ausrichtbar'),
              kpi('nach Korrektur', `${mm(p.tirAfter)} mm`, null, 'good'),
              legend(),
            )));
        },
      },
      {
        id: 'unrolled', label: 'Abwicklung', render: (c) => {
          const x = curItem();
          if (!x) return empty(c);
          c.append(chips(() => viz.refresh()), unrolledChart({ points: x.it.points, excluded: x.it.excluded, onToggle: tog(x), fitted: x.it.fit.fitted, after: x.it.after, high: x.it.fit.highDeg }), legend());
        },
      },
      {
        id: 'axis', label: 'Achsverlauf', render: (c) => {
          if (!res || !res.ok || res.planes.filter((p) => p.valid).length < 1) return c.appendChild(h('div', { class: 'empty' }, 'Achsverlauf braucht mindestens eine ausgewertete Rundlauf-Ebene.'));
          c.append(axisCharts({ planes: res.planes, s: res.s, t: res.t, zTop: res.zTop, dirAngle: Math.round(res.tAbs > 0 ? res.tAngle : res.sAngle) }),
            h('div', { class: 'legend' }, h('span', { class: 'k k-meas' }, 'Mittelpunkt je Ebene (Ist)'), h('span', { class: 'k k-fit' }, 'Korrektur-Achse'), h('span', { class: 'k k-after' }, 'Rest nach Korrektur'), h('span', { class: 'k k-axis' }, 'Tischachse')));
        },
      },
      {
        id: 'section', label: 'Schnitt', render: (c) => {
          if (!res || !res.ok || !res.faceBefore) return c.appendChild(h('div', { class: 'empty' }, 'Schnitt braucht mindestens einen ausgewerteten Planlauf.'));
          const fb = res.faceBefore;
          const maxD = Math.max(...res.rings.filter((r) => r.R).map((r) => r.R * 2));
          c.append(faceSection({ gAbs: Math.hypot(fb.g.x, fb.g.y), highAngle: fb.highAngle, partDia: maxD * 1.08, supports: res.supports }),
            h('div', { class: 'hint' }, 'Grün gestrichelt: Lage der Planfläche nach dem Kippen. Bleibt sie schief, ist das der Kompromiss mit dem Rundlauf.'));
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
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { st = newCombinedState(key); restored = false; changed(true); } }, 'Neu beginnen')));
    }
    left.appendChild(metaCard(st.meta, () => persist()));
    left.appendChild(foldCard('Voreinstellungen', presetSummary(), ui.preset,
      h('div', { class: 'grid2' },
        h('div', { class: 'field span2' }, h('span', {}, 'Priorität'),
          segmented(Object.entries(PRIORITIES).map(([k, v]) => [k, v.label]), st.priority, (v) => { st.priority = v; changed(); }, { small: true })),
        h('div', { class: 'field span2' }, h('span', {}, 'Korrektur'),
          segmented(Object.entries(COMBINED_STRATEGIES), st.strategy, (v) => { st.strategy = v; changed(true); }, { small: true })),
        st.strategy !== 'tilt' ? h('div', { class: 'field span2' }, h('span', {}, 'Backen zum Schieben (4 Stück)'), jawSelector(() => changed())) : null,
        h('div', { class: 'field' }, h('span', {}, 'Best-Fit-Kriterium'),
          segmented([['lsq', 'Gauß'], ['minimax', 'Minimax']], st.criterion, (v) => { st.criterion = v; changed(); }, { small: true })),
        h('div', { class: 'field' }, h('span', {}, 'Eingabe Messwerte in'),
          segmented(Object.entries(UNITS).map(([k, u]) => [k, u.label]), getSettings().unit, (v) => { setSettings({ unit: v }); renderInputs(); }, { small: true })),
        h('label', { class: 'field' }, h('span', {}, 'Toleranz Rundlauf [mm]'),
          numField({ kind: 'smm', value: st.tolRun, placeholder: 'optional', label: 'Toleranz Rundlauf', onChange: (v) => { st.tolRun = v; changed(); } })),
        h('label', { class: 'field' }, h('span', {}, 'Toleranz Planlauf [mm]'),
          numField({ kind: 'smm', value: st.tolFace, placeholder: 'optional', label: 'Toleranz Planlauf', onChange: (v) => { st.tolFace = v; changed(); } })),
      ),
      h('div', { class: 'hint' }, 'Kippen wirkt auf Rund- UND Planlauf gleichzeitig, Schieben nur auf den Rundlauf. Steht die Fläche nicht genau rechtwinklig zur Achse, entscheidet die Priorität über den Kompromiss.'),
    ));

    left.appendChild(h('h2', { class: 'sec-title kt-run-t' }, `Rundlauf-Ebenen (${st.planes.length})`));
    st.planes.forEach((p, i) => {
      const c = measureCard(p, { kind: 'runout', tag: 'RL', changed, onRemove: () => { st.planes.splice(i, 1); changed(true); } });
      cards.set(p.id, c);
      left.appendChild(c.el);
    });
    if (st.planes.length < MAX_PLANES) {
      left.appendChild(h('button', { type: 'button', class: 'btn btn-wide', onclick: () => {
        const last = st.planes[st.planes.length - 1];
        const np = newPlane(st.planes.length, last ? last.count : 8, last ? last.z + 200 : 100, `Rundlauf ${st.planes.length + 1}`);
        if (last) { np.dia = last.dia; np.mode = last.mode; }
        st.planes.push(np);
        changed(true);
      } }, icon('plus'), 'Rundlauf-Ebene hinzufügen'));
    }
    left.appendChild(h('h2', { class: 'sec-title kt-face-t' }, `Planlauf-Messkreise (${st.rings.length})`));
    st.rings.forEach((r, i) => {
      const c = measureCard(r, { kind: 'face', tag: 'PL', faceHeight: true, changed, onRemove: () => { st.rings.splice(i, 1); changed(true); } });
      cards.set(r.id, c);
      left.appendChild(c.el);
    });
    if (st.rings.length < MAX_RINGS) {
      left.appendChild(h('button', { type: 'button', class: 'btn btn-wide', onclick: () => {
        const last = st.rings[st.rings.length - 1];
        st.rings.push(newRing(st.rings.length, last ? last.count : 8, last ? Math.max(100, (last.dia || 600) - 200) : 800, `Planlauf ${st.rings.length + 1}`));
        changed(true);
      } }, icon('plus'), 'Planlauf-Messkreis hinzufügen'));
    }
    if (st.strategy !== 'shift') {
      left.appendChild(card('Auflagepunkte (zum Kippen)',
        h('div', { class: 'hint' }, 'Wo liegt das Bauteil auf bzw. wo kann es angehoben werden?'),
        supportsEditor(st.supports, () => changed(), {
          autoRadius: () => { const ds = [...st.planes, ...st.rings].map((x) => x.dia).filter((d) => d > 0); return ds.length ? Math.round(Math.max(...ds) * 0.4) : 250; },
        }).el,
      ));
    }
  }

  // ---------- Ergebnisse
  function updateResults() {
    res = computeCombined({ ...st, jawOffset: getSettings().jawOffset, supports: st.strategy === 'shift' ? null : st.supports });
    clear(kpiBox); clear(instrBox); clear(supBox); clear(tableBox);
    st.planes.forEach((p, i) => updateCard(cards.get(p.id), p, res.planes[i], 'runout'));
    st.rings.forEach((r, i) => updateCard(cards.get(r.id), r, res.rings[i], 'face'));
    if (!res.ok) {
      kpiBox.appendChild(h('div', { class: 'empty' }, res.message));
      updateSummaries(null);
      vizRefresh();
      return;
    }
    kpiBox.append(
      res.maxRunBefore !== null ? kpi('Rundlauf max.', beforeAfter(res.maxRunBefore, res.maxRunAfter, st.tolRun), 'größter Wert aller Rundlauf-Ebenen') : null,
      res.maxFaceBefore !== null ? kpi('Planlauf max.', beforeAfter(res.maxFaceBefore, res.maxFaceAfter, st.tolFace), 'größter Wert aller Planlauf-Messkreise') : null,
      res.strategy !== 'tilt' && res.jaws ? kpi('Schieben (Backen)', res.jaws.pushes.length ? res.jaws.pushes.flatMap((p) => [h('span', { class: 'nw' }, `${deg(p.angle)}: ${mm(p.amount)}`), ' ']) : '–', `gesamt ${mm(res.sAbs)} mm Richtung ${deg(res.moveAngle)}`, 'accent') : null,
      res.strategy !== 'shift' ? kpi('Kippen', `${fmtNum(res.tPerMeter, 3)} mm/m`, `Seite ${deg(res.tAngle)} anheben`, 'accent') : null,
      res.conflictPerMeter !== null ? kpi('Rechtwinkligkeit Fläche ↔ Achse', `${fmtNum(res.conflictPerMeter, 3)} mm/m`, 'Bauteilfehler – nicht ausrichtbar', res.conflictPerMeter > 0.01 ? 'warnk' : '') : null,
    );
    const steps = combinedInstructions(res);
    instrBox.appendChild(instructionsView(steps));
    updateSummaries(steps);
    if (res.supports && res.strategy !== 'shift') supBox.appendChild(card('Auflagepunkte – Verstellung', supportsResult(res.supports)));
    const rows = [
      ...res.planes.map((p) => h('tr', { class: p.valid ? '' : 'muted' },
        h('td', { class: 'b' }, p.name), h('td', {}, 'Rundlauf'), h('td', {}, `z ${fmtNum(p.z, 0)} · ${p.mode === 'innen' ? 'innen' : 'außen'}`),
        h('td', {}, p.valid ? mm(p.tirMeasured) : '–'), h('td', {}, p.valid ? mm(p.form) : '–'),
        h('td', { class: 'b good' }, p.valid ? mm(p.tirAfter) : '–'), h('td', {}, p.valid ? tolBadge(p.tirAfter, st.tolRun) : ''))),
      ...res.rings.map((r) => h('tr', { class: r.after ? '' : 'muted' },
        h('td', { class: 'b' }, r.name), h('td', {}, 'Planlauf'), h('td', {}, `Ø ${r.R ? fmtNum(r.R * 2, 0) : '–'} · ${r.side === 'unten' ? 'unten' : 'oben'}`),
        h('td', {}, r.after ? mm(r.tirBefore) : '–'), h('td', {}, r.fit ? mm(r.fit.form) : '–'),
        h('td', { class: 'b good' }, r.after ? mm(r.tirAfter) : '–'), h('td', {}, r.after ? tolBadge(r.tirAfter, st.tolFace) : ''))),
    ];
    tableBox.appendChild(h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, ['Messung', 'Art', 'Lage', 'vorher', 'Form', 'nachher', ''].map((x) => h('th', {}, x)))),
      h('tbody', {}, rows)));
    vizRefresh();
  }

  const updDeb = debounce(updateResults, 60);
  function changed(structural = false) {
    persist();
    if (structural) { renderInputs(); updateResults(); } else updDeb();
  }

  const actions = [
    actionBtn('demo', 'Beispiel', () => { exampleFill(st); changed(true); toast('Beispielwerte geladen'); }),
    actionBtn('reset', 'Neu', async () => { if (await ask('Alle Eingaben löschen und neu beginnen?', { ok: 'Löschen', danger: true })) { st = newCombinedState(key); clearDraft('combined'); restored = false; changed(true); } }),
    actionBtn('save', 'Speichern', async () => {
      const name = await ask('Name für das Protokoll:', { input: st.meta.bauteil || st.meta.auftrag || `Rund+Plan ${new Date().toLocaleDateString('de-DE')}`, ok: 'Speichern' });
      if (name === null) return;
      st.protocolId = saveProtocol(st, name).id;
      toast('Gespeichert');
    }),
    actionBtn('pdf', 'PDF-Export', () => pdfExport()),
  ];
  function pdfExport() {
    Keypad.close();
    if (!res || !res.ok) { toast('Erst Messwerte eingeben'); return; }
    const sup = readTable(supBox.querySelector('table'));
    exportPdf({
      title, kind: 'Rund- und Planlauf', meta: st.meta,
      kpis: readKpis(kpiBox),
      steps: combinedInstructions(res),
      tables: [sup && { title: 'Auflagepunkte – Verstellung', ...sup }, { title: 'Übersicht Messungen', ...readTable(tableBox.querySelector('table')) }].filter(Boolean),
      figures: async () => {
        const list = [async () => {
          const s3 = await viz.snapshot3d({ width: 1500, height: 1000 });
          return s3 && { title: '3D-Ansicht – Abweichungen überhöht', img: s3, w: s3.width, h: s3.height, maxH: 340 };
        }];
        for (const x of items()) {
          const p = x.it, isRun = x.kind === 'runout';
          list.push(async () => ({ ...(await svgToImage(polarChart({ points: p.points, excluded: p.excluded, fitted: p.fit.fitted, c: p.fit.c, after: p.after, cAfter: p.fit.c, high: p.fit.highDeg, jaws: isRun && res.strategy !== 'tilt' ? res.jaws : null }))),
            title: isRun ? `${p.name} · Rundlauf · z = ${fmtNum(p.z, 0)} mm` : `${p.name} · Planlauf · Ø ${fmtNum(p.R * 2, 0)} mm`, maxH: 250, half: true }));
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
    pageHeader({ title, back: '#/kombi', backLabel: 'Kombiniert', crumbs: [{ label: 'Start', href: '#/' }, { label: 'Kombiniert', href: '#/kombi' }, { label: (COMBINED_PRESETS[key] || {}).title || '' }], actions }),
    ph,
    h('div', { class: 'calc-grid' }, left, h('div', { class: 'col-out-wrap' }, right)),
  );
  right.append(card('Ergebnis', kpiBox), supBox, viz.el, card('Übersicht Messungen', tableBox), todoCard);
  renderInputs();
  updateResults();
  return () => { viz.dispose(); Keypad.close(); window.removeEventListener('beforeprint', onBeforePrint); };
}
