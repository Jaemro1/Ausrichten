// Rundlauf-Rechner: 1 bis 15 Messebenen, Best Fit über Schieben/Kippen.
import { h, clear, segmented, icon, debounce, toast, ask } from '../ui/dom.js';
import { numField, Keypad } from '../ui/numfield.js';
import { dialInput } from '../ui/dialinput.js';
import { vizPanel } from '../ui/vizpanel.js';
import { supportsEditor, supportsResult, defaultSupportState } from '../ui/supportsEditor.js';
import { computeRunout, defaultSupportRadius, RUNOUT_STRATEGIES } from '../core/runout.js';
import { runoutInstructions } from '../core/instructions.js';
import { evenAngles, DEG } from '../core/math.js';
import { mm, deg, fmtNum, UNITS, parseNum } from '../core/format.js';
import { getSettings, setSettings, loadDraft, saveDraft, clearDraft, saveProtocol } from '../core/store.js';
import { polarChart, unrolledChart, axisCharts } from '../viz/charts.js';
import { pageHeader, actionBtn, card, metaCard, instructionsView, kpi, beforeAfter, tolBadge, printHeader } from './common.js';

export const MAX_PLANES = 15;
const POINT_CHOICES = [3, 4, 6, 8, 12, 16, 24];
let uid = 1;

export function newPlane(i, count, z) {
  return { id: uid++, name: `Ebene ${i + 1}`, z, dia: 500, mode: 'aussen', weight: 1, count, angles: evenAngles(count), values: new Array(count).fill(null) };
}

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
  st.planes.forEach((p) => (p.id = uid++));

  let res = null;
  let selPlane = 0;
  const persist = debounce(() => saveDraft('runout', st), 400);

  const left = h('div', { class: 'col-in', 'data-fieldscope': '' });
  const right = h('div', { class: 'col-out' });
  const kpiBox = h('div', { class: 'kpis' });
  const instrBox = h('div');
  const supBox = h('div');
  const tableBox = h('div', { class: 'table-wrap' });
  const dialCenters = new Map();
  const dials = new Map();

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
            polarChart({ points: p.points, fitted: p.fit.fitted, c: p.fit.c, after: p.after, cAfter: p.fit.c, high: p.fit.highDeg,
              push: Math.hypot(p.corr.x, p.corr.y) > 0.0005 ? Math.atan2(p.corr.y, p.corr.x) / DEG : null,
              pushLabel: `Korr. ${mm(Math.hypot(p.corr.x, p.corr.y))}` }),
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
          c.append(planeChips(() => viz.refresh()) || '', unrolledChart({ points: p.points, fitted: p.fit.fitted, after: p.after, high: p.fit.highDeg }), legend());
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
    dialCenters.clear();
    dials.clear();
    if (restored) {
      left.appendChild(h('div', { class: 'banner' }, 'Letzte Eingaben wiederhergestellt.',
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { st = newRunoutState(n); restored = false; changed(true); } }, 'Neu beginnen')));
    }
    left.appendChild(metaCard(st.meta, () => persist()));
    const unitSeg = segmented(Object.entries(UNITS).map(([k, u]) => [k, u.label]), getSettings().unit, (v) => { setSettings({ unit: v }); renderInputs(); }, { small: true });
    left.appendChild(card('Auswertung',
      h('div', { class: 'grid2' },
        h('div', { class: 'field span2' }, h('span', {}, 'Korrektur'),
          segmented(Object.entries(RUNOUT_STRATEGIES), st.strategy, (v) => { st.strategy = v; changed(true); }, { small: true })),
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
    const center = h('div', { class: 'dc' }, h('div', { class: 'dc-name' }, p.name), h('div', { class: 'dc-val' }, '–'), h('div', { class: 'dc-sub' }, ''));
    dialCenters.set(p.id, center);
    const dial = dialInput({
      angles: p.angles, values: p.values, label: p.name, center,
      onChange: (k, v) => { p.values[k] = v; changed(); },
    });
    dials.set(p.id, dial);
    const countChips = h('div', { class: 'chips chips-sm' },
      POINT_CHOICES.map((c) => h('button', {
        type: 'button', class: 'chip' + (p.count === c && !p.custom ? ' on' : ''),
        onclick: () => setCount(p, c),
      }, String(c))),
      h('button', { type: 'button', class: 'chip' + (p.custom ? ' on' : ''), onclick: () => { p.custom = true; renderInputs(); } }, 'frei'),
    );
    const customRow = p.custom ? h('label', { class: 'field' }, h('span', {}, 'Winkel frei (mit Leerzeichen oder ; trennen)'),
      h('input', { type: 'text', class: 'txt', value: p.angles.map((a) => fmtNum(a, 1, { trim: true })).join('  '),
        onchange: (e) => {
          const arr = e.target.value.split(/[\s;]+/).map((x) => parseNum(x)).filter((x) => Number.isFinite(x)).map((x) => ((x % 360) + 360) % 360);
          const uniq = [...new Set(arr)].sort((a, b) => a - b).slice(0, 36);
          if (uniq.length >= 3) {
            const old = new Map(p.angles.map((a, k) => [a, p.values[k]]));
            p.angles = uniq; p.values = uniq.map((a) => old.get(a) ?? null); p.count = uniq.length;
            changed(true);
          } else toast('Mindestens 3 verschiedene Winkel angeben');
        } })) : null;

    return h('section', { class: 'card plane-card', 'data-plane': String(p.id) },
      h('div', { class: 'card-head' },
        h('input', { type: 'text', class: 'txt title-input', value: p.name, oninput: (e) => { p.name = e.target.value; center.querySelector('.dc-name').textContent = p.name; changed(); } }),
        h('div', { class: 'row gap' },
          h('button', { type: 'button', class: 'btn btn-sm', title: 'Werte löschen', onclick: () => { p.values = p.values.map(() => null); dial.refresh(p.values); changed(); } }, icon('reset'), 'Leeren'),
          st.planes.length > 1 ? h('button', { type: 'button', class: 'btn btn-sm btn-icon', title: 'Ebene entfernen', onclick: () => { st.planes.splice(i, 1); renumber(); changed(true); } }, icon('trash')) : null,
        ),
      ),
      h('div', { class: 'plane-params' },
        h('label', { class: 'field' }, h('span', {}, 'Höhe z ab Auflage [mm]'),
          numField({ kind: 'mm', value: p.z, label: `${p.name} Höhe z`, onChange: (v) => { p.z = v ?? 0; changed(); } })),
        h('label', { class: 'field' }, h('span', {}, 'Ø [mm]'),
          numField({ kind: 'mm', value: p.dia, label: `${p.name} Durchmesser`, placeholder: 'für 3D', onChange: (v) => { p.dia = v; changed(); } })),
        h('div', { class: 'field' }, h('span', {}, 'Messung'),
          segmented([['aussen', 'Außen'], ['innen', 'Innen']], p.mode, (v) => { p.mode = v; changed(); }, { small: true })),
        h('label', { class: 'field field-xs' }, h('span', {}, 'Gewicht'),
          numField({ kind: 'num', value: p.weight, label: `${p.name} Gewicht`, onChange: (v) => { p.weight = v ?? 1; changed(); } })),
      ),
      h('div', { class: 'field' }, h('span', {}, 'Messpunkte'), countChips),
      customRow,
      dial.el,
    );
  }

  function setCount(p, c) {
    const old = new Map(p.angles.map((a, k) => [a, p.values[k]]));
    p.custom = false;
    p.count = c;
    p.angles = evenAngles(c);
    p.values = p.angles.map((a) => old.get(a) ?? null);
    changed(true);
  }
  function renumber() {
    st.planes.forEach((p, i) => { if (/^Ebene \d+$/.test(p.name)) p.name = `Ebene ${i + 1}`; });
  }

  // ---------- Ergebnisse
  function updateResults() {
    res = computeRunout({ ...st, supports: st.strategy === 'shift' ? null : st.supports });
    clear(kpiBox); clear(instrBox); clear(supBox); clear(tableBox);
    // Mitte der Kreise
    for (const p of st.planes) {
      const c = dialCenters.get(p.id);
      const rp = res.planes[st.planes.indexOf(p)];
      if (!c || !rp) continue;
      const dial = dials.get(p.id);
      if (rp.valid) {
        c.querySelector('.dc-val').textContent = `${mm(rp.tirMeasured)}`;
        c.querySelector('.dc-sub').textContent = `RL gemessen · e ${mm(rp.ecc)} · hoch ${deg(rp.fit.highDeg)}`;
        c.classList.add('ok');
        const vals = p.values.map((v) => (v === null ? null : v));
        let kh = -1, kl = -1;
        vals.forEach((v, k) => { if (v === null) return; if (kh < 0 || v > vals[kh]) kh = k; if (kl < 0 || v < vals[kl]) kl = k; });
        dial.mark(kh, kl);
      } else {
        c.querySelector('.dc-val').textContent = '–';
        c.querySelector('.dc-sub').textContent = `${rp.points.length} von mind. 3 Werten`;
        c.classList.remove('ok');
        dial.mark(-1, -1);
      }
    }
    if (!res.ok) {
      kpiBox.appendChild(h('div', { class: 'empty' }, res.message));
      vizRefresh();
      return;
    }
    kpiBox.append(
      kpi('Rundlauf max.', beforeAfter(res.maxTirBefore, res.maxTirAfter, st.tol), 'vorher → nach Korrektur', 'wide'),
      res.strategy !== 'tilt' ? kpi('Schieben', `${mm(res.sAbs)} mm`, `bei ${deg(res.pushAngle)} zur Mitte drücken`, 'accent') : null,
      res.strategy !== 'shift' ? kpi('Kippen', `${fmtNum(res.tPerMeter, 3)} mm/m`, `neigt Richtung ${deg(res.tAngle)}`, 'accent') : null,
    );
    instrBox.appendChild(instructionsView(runoutInstructions(res)));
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
    actionBtn('print', 'Drucken', () => { Keypad.close(); window.print(); }),
  ];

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
    card('Was ist zu tun?', instrBox),
    supBox,
    viz.el,
    card('Übersicht Ebenen', tableBox),
  );
  renderInputs();
  updateResults();

  return () => { viz.dispose(); Keypad.close(); window.removeEventListener('beforeprint', onBeforePrint); };
}
