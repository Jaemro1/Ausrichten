// Planlauf-Rechner: 1 bis 10 Messkreise, Best-Fit-Ebene, Korrektur über Auflagepunkte.
import { h, clear, segmented, icon, debounce, toast, ask } from '../ui/dom.js';
import { numField, Keypad } from '../ui/numfield.js';
import { dialInput } from '../ui/dialinput.js';
import { vizPanel } from '../ui/vizpanel.js';
import { supportsEditor, supportsResult, defaultSupportState } from '../ui/supportsEditor.js';
import { computeFace } from '../core/face.js';
import { faceInstructions } from '../core/instructions.js';
import { evenAngles, DEG } from '../core/math.js';
import { mm, deg, fmtNum, UNITS, parseNum } from '../core/format.js';
import { getSettings, setSettings, loadDraft, saveDraft, clearDraft, saveProtocol } from '../core/store.js';
import { polarChart, unrolledChart, faceSection } from '../viz/charts.js';
import { pageHeader, actionBtn, card, metaCard, instructionsView, kpi, beforeAfter, tolBadge, printHeader } from './common.js';

export const MAX_RINGS = 10;
const POINT_CHOICES = [3, 4, 6, 8, 12, 16, 24];
let uid = 1;

function newRing(i, count, dia) {
  return { id: uid++, name: `Planlauf ${i + 1}`, dia, side: 'oben', weight: 1, z: null, count, angles: evenAngles(count), values: new Array(count).fill(null) };
}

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
  st.rings.forEach((r) => (r.id = uid++));

  let res = null;
  let sel = 0;
  const persist = debounce(() => saveDraft('face', st), 400);
  const left = h('div', { class: 'col-in', 'data-fieldscope': '' });
  const right = h('div', { class: 'col-out' });
  const kpiBox = h('div', { class: 'kpis' });
  const instrBox = h('div');
  const supBox = h('div');
  const tableBox = h('div', { class: 'table-wrap' });
  const centers = new Map();
  const dials = new Map();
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
            polarChart({ points: r.points, fitted: f, c: r.sigma * r.c, after: r.after, cAfter: r.sigma * r.c, high: r.sigma > 0 ? res.highAngle : res.lowAngle }),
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
          c.append(chips(() => viz.refresh()), unrolledChart({ points: r.points, fitted: ringFit(r), after: r.after, high: r.sigma > 0 ? res.highAngle : res.lowAngle }), legend());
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
    centers.clear();
    dials.clear();
    if (restored) {
      left.appendChild(h('div', { class: 'banner' }, 'Letzte Eingaben wiederhergestellt.',
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { st = newFaceState(n); restored = false; changed(true); } }, 'Neu beginnen')));
    }
    left.appendChild(metaCard(st.meta, () => persist()));
    left.appendChild(card('Auswertung',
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
    const center = h('div', { class: 'dc' }, h('div', { class: 'dc-name' }, r.name), h('div', { class: 'dc-val' }, '–'), h('div', { class: 'dc-sub' }, ''));
    centers.set(r.id, center);
    const dial = dialInput({ angles: r.angles, values: r.values, label: r.name, center, onChange: (k, v) => { r.values[k] = v; changed(); } });
    dials.set(r.id, dial);
    const countChips = h('div', { class: 'chips chips-sm' },
      POINT_CHOICES.map((c) => h('button', { type: 'button', class: 'chip' + (r.count === c && !r.custom ? ' on' : ''), onclick: () => setCount(r, c) }, String(c))),
      h('button', { type: 'button', class: 'chip' + (r.custom ? ' on' : ''), onclick: () => { r.custom = true; renderInputs(); } }, 'frei'),
    );
    const customRow = r.custom ? h('label', { class: 'field' }, h('span', {}, 'Winkel frei (mit Leerzeichen oder ; trennen)'),
      h('input', { type: 'text', class: 'txt', value: r.angles.map((a) => fmtNum(a, 1, { trim: true })).join('  '),
        onchange: (e) => {
          const arr = e.target.value.split(/[\s;]+/).map((x) => parseNum(x)).filter((x) => Number.isFinite(x)).map((x) => ((x % 360) + 360) % 360);
          const uniq = [...new Set(arr)].sort((a, b) => a - b).slice(0, 36);
          if (uniq.length >= 2) {
            const old = new Map(r.angles.map((a, k) => [a, r.values[k]]));
            r.angles = uniq; r.values = uniq.map((a) => old.get(a) ?? null); r.count = uniq.length;
            changed(true);
          } else toast('Mindestens 2 verschiedene Winkel angeben');
        } })) : null;
    return h('section', { class: 'card plane-card' },
      h('div', { class: 'card-head' },
        h('input', { type: 'text', class: 'txt title-input', value: r.name, oninput: (e) => { r.name = e.target.value; center.querySelector('.dc-name').textContent = r.name; changed(); } }),
        h('div', { class: 'row gap' },
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { r.values = r.values.map(() => null); dial.refresh(r.values); changed(); } }, icon('reset'), 'Leeren'),
          st.rings.length > 1 ? h('button', { type: 'button', class: 'btn btn-sm btn-icon', title: 'Messkreis entfernen', onclick: () => { st.rings.splice(i, 1); st.rings.forEach((x, k) => { if (/^Planlauf \d+$/.test(x.name)) x.name = `Planlauf ${k + 1}`; }); changed(true); } }, icon('trash')) : null,
        ),
      ),
      h('div', { class: 'plane-params' },
        h('label', { class: 'field' }, h('span', {}, 'Mess-Ø [mm]'),
          numField({ kind: 'mm', value: r.dia, label: `${r.name} Messdurchmesser`, onChange: (v) => { r.dia = v; changed(); } })),
        h('div', { class: 'field' }, h('span', {}, 'Messuhr'),
          segmented([['oben', 'von oben'], ['unten', 'von unten']], r.side, (v) => { r.side = v; changed(); }, { small: true })),
        h('label', { class: 'field field-xs' }, h('span', {}, 'Gewicht'),
          numField({ kind: 'num', value: r.weight, label: `${r.name} Gewicht`, onChange: (v) => { r.weight = v ?? 1; changed(); } })),
      ),
      h('div', { class: 'field' }, h('span', {}, 'Messpunkte'), countChips),
      customRow,
      dial.el,
    );
  }

  function setCount(r, c) {
    const old = new Map(r.angles.map((a, k) => [a, r.values[k]]));
    r.custom = false; r.count = c; r.angles = evenAngles(c); r.values = r.angles.map((a) => old.get(a) ?? null);
    changed(true);
  }

  function updateResults() {
    res = computeFace(st);
    clear(kpiBox); clear(instrBox); clear(supBox); clear(tableBox);
    st.rings.forEach((r, i) => {
      const c = centers.get(r.id), rr = res.rings[i], dial = dials.get(r.id);
      if (!c || !rr) return;
      if (rr.points.length >= 2) {
        const vs = rr.points.map((p) => p.v);
        c.querySelector('.dc-val').textContent = mm(Math.max(...vs) - Math.min(...vs));
        c.querySelector('.dc-sub').textContent = rr.valid && rr.fit ? `PL gemessen · hoch ${deg(rr.highAngle)}` : 'PL gemessen';
        c.classList.toggle('ok', !!rr.valid);
        let kh = -1, kl = -1;
        r.values.forEach((v, k) => { if (v === null) return; if (kh < 0 || v > r.values[kh]) kh = k; if (kl < 0 || v < r.values[kl]) kl = k; });
        dial.mark(kh, kl);
      } else {
        c.querySelector('.dc-val').textContent = '–';
        c.querySelector('.dc-sub').textContent = !r.dia ? 'Mess-Ø fehlt' : `${rr.points.length} Werte`;
        c.classList.remove('ok');
        dial.mark(-1, -1);
      }
    });
    if (!res.ok) {
      kpiBox.appendChild(h('div', { class: 'empty' }, res.message));
      vizRefresh();
      return;
    }
    kpiBox.append(
      kpi('Planlauf max.', beforeAfter(res.maxTirBefore, res.maxTirAfter, st.tol), 'vorher → nach Korrektur', 'wide'),
      kpi('Neigung', `${fmtNum(res.gPerMeter, 3)} mm/m`, `Hochpunkt bei ${deg(res.highAngle)}`, 'accent'),
    );
    instrBox.appendChild(instructionsView(faceInstructions(res)));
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
    actionBtn('print', 'Drucken', () => { Keypad.close(); window.print(); }),
  ];
  let ph = printHeader(title, st.meta);
  const onBeforePrint = () => { const n2 = printHeader(title, st.meta); ph.replaceWith(n2); ph = n2; };
  window.addEventListener('beforeprint', onBeforePrint);
  root.append(
    pageHeader({ title, back: '#/plan', backLabel: 'Planlauf', crumbs: [{ label: 'Start', href: '#/' }, { label: 'Planlauf', href: '#/plan' }, { label: title.replace('Planlauf – ', '') }], actions }),
    ph,
    h('div', { class: 'calc-grid' }, left, h('div', { class: 'col-out-wrap' }, right)),
  );
  right.append(card('Ergebnis', kpiBox), card('Was ist zu tun?', instrBox), supBox, viz.el, card('Übersicht Messkreise', tableBox));
  renderInputs();
  updateResults();
  return () => { viz.dispose(); Keypad.close(); window.removeEventListener('beforeprint', onBeforePrint); };
}
