// Rohr ausrichten: variable Messtabelle (Z-Höhen × Winkel), Auswertung wie Rundlauf mit vielen Ebenen.
import { h, clear, segmented, icon, debounce, toast, ask } from '../ui/dom.js';
import { numField, Keypad } from '../ui/numfield.js';
import { vizPanel } from '../ui/vizpanel.js';
import { exportPdf, readKpis, readTable, svgToImage } from '../ui/pdf.js';
import { jawSelector } from '../ui/jawSelector.js';
import { supportsEditor, supportsResult, defaultSupportState } from '../ui/supportsEditor.js';
import { computeRunout, RUNOUT_STRATEGIES } from '../core/runout.js';
import { runoutInstructions } from '../core/instructions.js';
import { evenAngles } from '../core/math.js';
import { mm, deg, fmtNum, UNITS, parseNum, toUnitText } from '../core/format.js';
import { getSettings, setSettings, loadDraft, saveDraft, clearDraft, saveProtocol } from '../core/store.js';
import { isOff, toggleOff } from '../core/points.js';
import { newTubeState, newRow, newRowId, tubePlanes, generateRows, nextZ, setAngles, usedHeight, depthOf, zText, TUBE_POINTS, TUBE_EXAMPLE } from '../core/tube.js';
import { polarChart, unrolledChart, axisCharts } from '../viz/charts.js';
import { pageHeader, actionBtn, card, foldCard, metaCard, instructionsView, kpi, beforeAfter, tolBadge } from './common.js';

const freshState = () => newTubeState({ supports: defaultSupportState('4') });

export function tubeCalcView(root, params = {}) {
  let st;
  let restored = false;
  if (params.state) st = structuredClone(params.state);
  else {
    const d = loadDraft('tube');
    if (d && d.rows && d.rows.length) { st = d; restored = d.rows.some((r) => r.values.some((v) => v !== null)); }
    else st = freshState();
  }
  st.rows.forEach((r) => { r.id = newRowId(); r.off = r.off || []; });

  let res = null;
  let planes = [];
  let selRow = null;
  let hideMode = false;
  const persist = debounce(() => saveDraft('tube', st), 400);
  const title = 'Rohr ausrichten';

  const left = h('div', { class: 'col-in', 'data-fieldscope': '' });
  const right = h('div', { class: 'col-out' });
  const kpiBox = h('div', { class: 'kpis' });
  const instrBox = h('div');
  const supBox = h('div');
  const tableBox = h('div', { class: 'table-wrap' });
  const rowInfo = new Map(); // Zeilen-ID -> Zelle mit Rundlauf der Zeile

  const ui = { preset: { open: !(st.rows.some((r) => r.values.some((v) => v !== null))) }, todo: { open: false } };
  const H = () => usedHeight(st);
  const zFromBottomToZ = (z) => (st.zDir === 'depth' ? (st.zTop || 0) + (H() - z) : (st.zTop || 0) - (H() - z));
  const presetSummary = () => [
    `Z oben ${fmtNum(st.zTop || 0, 0)}`,
    `Höhe ${H() ? fmtNum(H(), 0) : '?'}`,
    st.dia ? `Ø ${fmtNum(st.dia, 0)}` : null,
    st.mode === 'innen' ? 'innen' : 'außen',
    RUNOUT_STRATEGIES[st.strategy],
  ].filter(Boolean).join(' · ');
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

  // ---------- Grafik
  const legend = () => h('div', { class: 'legend' },
    h('span', { class: 'k k-meas' }, 'Messwerte'), h('span', { class: 'k k-fit' }, 'Best Fit'), h('span', { class: 'k k-after' }, 'nach Korrektur'));
  const validPlanes = () => (res && res.ok ? res.planes.filter((p) => p.valid) : []);
  const curPlane = () => {
    const v = validPlanes();
    if (!v.length) return null;
    return v.find((p) => p.idx === selRow) || v.reduce((a, b) => (b.tirMeasured > a.tirMeasured ? b : a));
  };
  const rowPicker = (onPick) => {
    const v = validPlanes();
    if (v.length <= 1) return null;
    const cur = curPlane();
    return h('label', { class: 'field row-pick' }, h('span', {}, 'Messhöhe'),
      h('select', { class: 'txt', onchange: (e) => { selRow = Number(e.target.value); onPick(); } },
        v.map((p) => h('option', { value: String(p.idx), selected: p === cur }, `${p.name}  ·  RL ${mm(p.tirMeasured)} mm`))));
  };
  const tog = (p) => (phi) => toggleCell(st.rows[p.idx], phi);
  const zFmt = (z) => fmtNum(zFromBottomToZ(z), 0);
  // Höhe über Auflage, an der die Tabellen-Skala 0 ist (Achsverlauf-Striche bei Z 0, −1000, …)
  const zAlign = () => (st.zDir === 'depth' ? H() + (st.zTop || 0) : H() - (st.zTop || 0));

  const viz = vizPanel({
    title: 'Grafik',
    model3d: () => (res && res.ok ? { type: 'runout', ...res } : null),
    tabs: [
      { id: '3d', label: '3D' },
      {
        id: 'polar', label: 'Polar', render: (c) => {
          const p = curPlane();
          if (!p) return c.appendChild(h('div', { class: 'empty' }, 'Noch keine auswertbaren Messwerte.'));
          c.append(rowPicker(() => viz.refresh()) || '', h('div', { class: 'polar-wrap' },
            polarChart({ points: p.points, excluded: p.excluded, onToggle: tog(p), fitted: p.fit.fitted, c: p.fit.c, after: p.after, cAfter: p.fit.c, high: p.fit.highDeg,
              jaws: res.strategy !== 'tilt' ? res.jaws : null }),
            h('div', { class: 'polar-info' },
              h('h4', {}, `${p.name} · ${st.mode === 'innen' ? 'innen' : 'außen'}`),
              kpi('Rundlauf gemessen', `${mm(p.tirMeasured)} mm`),
              kpi('Exzentrizität e', `${mm(p.ecc)} mm`, `Mittelpunkt versetzt Richtung ${deg(p.offsetAngle)}`),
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
          c.append(rowPicker(() => viz.refresh()) || '', unrolledChart({ points: p.points, excluded: p.excluded, onToggle: tog(p), fitted: p.fit.fitted, after: p.after, high: p.fit.highDeg }), legend());
        },
      },
      {
        id: 'axis', label: 'Achsverlauf', render: (c) => {
          if (validPlanes().length < 2) return c.appendChild(h('div', { class: 'empty' }, 'Achsverlauf braucht mindestens 2 ausgewertete Messhöhen.'));
          c.append(axisCharts({ planes: res.planes, s: res.s, t: res.t, zTop: res.zTop, dirAngle: Math.round(res.tAbs > 0 ? res.tAngle : res.sAngle), zFmt, zAlign: zAlign(), zTitle: 'Z [mm]' }),
            h('div', { class: 'legend' }, h('span', { class: 'k k-meas' }, 'Mittelpunkt je Messhöhe (Ist)'), h('span', { class: 'k k-fit' }, 'Best-Fit-Achse'), h('span', { class: 'k k-after' }, 'Rest nach Korrektur'), h('span', { class: 'k k-axis' }, 'Tischachse')),
            h('div', { class: 'hint' }, 'Die Abweichung der orangen Punkte von der Best-Fit-Achse zeigt, wie gerade das Rohr ist (Krümmung lässt sich nicht ausrichten).'));
        },
      },
    ],
  });
  const vizRefresh = debounce(() => viz.refresh(), 120);

  // ---------- Messpunkt ausblenden
  function toggleCell(row, phi) {
    if (!row) return;
    const item = { angles: st.angles, values: row.values, off: row.off };
    const r = toggleOff(item, phi);
    if (!r.ok) { toast(r.reason); return; }
    row.off = item.off;
    toast(r.off ? `${zText(row.z)} / ${deg(phi)} ausgeblendet – wird nicht berechnet` : `${zText(row.z)} / ${deg(phi)} wieder berücksichtigt`, 1600);
    changed(true);
  }

  // ---------- Eingaben
  function renderInputs() {
    clear(left);
    rowInfo.clear();
    if (restored) {
      left.appendChild(h('div', { class: 'banner' }, 'Letzte Eingaben wiederhergestellt.',
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { st = freshState(); restored = false; changed(true); } }, 'Neu beginnen')));
    }
    left.appendChild(metaCard(st.meta, () => persist()));
    const unitSeg = segmented(Object.entries(UNITS).map(([k, u]) => [k, u.label]), getSettings().unit, (v) => { setSettings({ unit: v }); renderInputs(); }, { small: true });
    left.appendChild(foldCard('Voreinstellungen', presetSummary(), ui.preset,
      h('div', { class: 'tube-setup' },
        h('div', { class: 'grid2' },
          h('label', { class: 'field' }, h('span', {}, 'Z an der Oberkante (Z 0) [mm]'),
            numField({ kind: 'zmm', value: st.zTop, placeholder: '0', label: 'Z an der Oberkante', onChange: (v) => { st.zTop = v ?? 0; changed(); } })),
          h('label', { class: 'field' }, h('span', {}, 'Bauteilhöhe [mm]'),
            numField({ kind: 'mm', value: st.height, placeholder: `aus Tabelle: ${fmtNum(usedHeight({ ...st, height: null }), 0)}`, label: 'Bauteilhöhe', onChange: (v) => { st.height = v; changed(); } })),
          h('label', { class: 'field' }, h('span', {}, 'Rohr-Ø [mm]'),
            numField({ kind: 'mm', value: st.dia, placeholder: 'für 3D / Auflagen', label: 'Rohr-Durchmesser', onChange: (v) => { st.dia = v; changed(); } })),
          h('div', { class: 'field' }, h('span', {}, 'Messung'),
            segmented([['aussen', 'Außen'], ['innen', 'Innen']], st.mode, (v) => { st.mode = v; changed(); }, { small: true })),
          h('div', { class: 'field span2' }, h('span', {}, 'Z-Werte in der Tabelle'),
            segmented([['neg', 'Z− nach unten (wie Maschine)'], ['depth', 'Tiefe ab Oberkante (positiv)']], st.zDir, (v) => { st.zDir = v; changed(true); }, { small: true })),
        ),
        h('div', { class: 'hint' }, 'Die Unterkante des Rohrs (Oberkante minus Bauteilhöhe) liegt auf den Auflagen – dort ist der Drehpunkt beim Kippen. Ohne Bauteilhöhe gilt die tiefste Tabellenzeile als Unterkante.'),
        h('div', { class: 'grid2' },
          h('div', { class: 'field span2' }, h('span', {}, 'Korrektur'),
            segmented(Object.entries(RUNOUT_STRATEGIES), st.strategy, (v) => { st.strategy = v; changed(true); }, { small: true })),
          st.strategy !== 'tilt' ? h('div', { class: 'field span2' }, h('span', {}, 'Backen zum Schieben (4 Stück)'), jawSelector(() => changed())) : null,
          h('div', { class: 'field' }, h('span', {}, 'Best-Fit-Kriterium'),
            segmented([['lsq', 'Gauß'], ['minimax', 'Minimax']], st.criterion, (v) => { st.criterion = v; changed(); }, { small: true })),
          h('div', { class: 'field' }, h('span', {}, 'Eingabe Messwerte in'), unitSeg),
          h('label', { class: 'field' }, h('span', {}, 'Toleranz Rundlauf [mm] (optional)'),
            numField({ kind: 'smm', value: st.tol, placeholder: 'z. B. 0,5', label: 'Toleranz Rundlauf', onChange: (v) => { st.tol = v; changed(); } })),
          h('label', { class: 'chk field-chk' }, h('input', { type: 'checkbox', checked: st.invert, onchange: (e) => { st.invert = e.target.checked; changed(); } }), h('span', {}, 'Messuhr-Vorzeichen umkehren (Taster eingedrückt = minus)')),
        ),
      ),
    ));

    left.appendChild(tableCard());

    if (st.strategy !== 'shift') {
      left.appendChild(card('Auflagepunkte (zum Kippen)',
        h('div', { class: 'hint' }, 'Auf welchen Auflagen steht das Rohr (Winkel und Radius)? Dort wird unterlegt bzw. verstellt.'),
        supportsEditor(st.supports, () => changed(), { autoRadius: () => Math.round((st.dia || 1000) * 0.4) }).el,
      ));
    }
  }

  function tableCard() {
    const n = st.angles.length;
    const setCount = (c) => { st.custom = false; setAngles(st, evenAngles(c)); changed(true); };
    const chips = h('div', { class: 'chips chips-sm' },
      TUBE_POINTS.map((c) => h('button', { type: 'button', class: 'chip' + (st.count === c && !st.custom ? ' on' : ''), onclick: () => setCount(c) }, String(c))),
      h('button', { type: 'button', class: 'chip' + (st.custom ? ' on' : ''), onclick: () => { st.custom = true; changed(true); } }, 'frei'));
    const customRow = st.custom ? h('label', { class: 'field' }, h('span', {}, 'Winkel frei (mit Leerzeichen oder ; trennen)'),
      h('input', { type: 'text', class: 'txt', value: st.angles.map((a) => fmtNum(a, 1, { trim: true })).join('  '),
        onchange: (e) => {
          const arr = e.target.value.split(/[\s;]+/).map((x) => parseNum(x)).filter((x) => Number.isFinite(x)).map((x) => ((x % 360) + 360) % 360);
          const uniq = [...new Set(arr)].sort((a, b) => a - b).slice(0, 36);
          if (uniq.length >= 3) { setAngles(st, uniq); changed(true); } else toast('Mindestens 3 verschiedene Winkel angeben');
        } })) : null;

    const unit = UNITS[getSettings().unit].label;
    const head = h('tr', {},
      h('th', { class: 'tt-z' }, st.zDir === 'depth' ? 'Tiefe [mm]' : 'Z [mm]'),
      st.angles.map((a) => h('th', {}, deg(a))),
      h('th', { class: 'tt-rl' }, 'RL'),
      h('th', {}, ''));
    const body = h('tbody');
    const base = 5000;
    st.rows.forEach((row, ri) => {
      const zf = numField({ kind: 'zmm', value: row.z, label: `Zeile ${ri + 1} Z`, cls: 'tt-zin', onChange: (v) => { row.z = v; changed(); } });
      zf.dataset.seq = String(base + ri * 100);
      const cells = st.angles.map((phi, k) => {
        const off = isOff(row, phi);
        const f = numField({ kind: 'dev', value: row.values[k], label: `${row.z !== null ? zText(row.z) : 'Zeile ' + (ri + 1)} · ${deg(phi)}`, onChange: (v) => { row.values[k] = v; changed(); } });
        f.dataset.seq = String(base + ri * 100 + k + 1);
        if (off) f.disabled = true;
        const td = h('td', { class: 'tt-v' + (off ? ' off' : ''), title: off ? 'ausgeblendet – antippen im Ausblend-Modus' : '' }, f);
        td.addEventListener('click', () => { if (hideMode) toggleCell(row, phi); });
        return td;
      });
      const info = h('td', { class: 'tt-rl' }, '');
      rowInfo.set(row.id, info);
      body.appendChild(h('tr', { 'data-row': String(row.id) },
        h('td', { class: 'tt-z' }, zf),
        cells,
        info,
        h('td', { class: 'tt-del' }, h('button', { type: 'button', class: 'btn btn-sm btn-icon', title: 'Zeile löschen', disabled: st.rows.length <= 1,
          onclick: () => { st.rows.splice(ri, 1); changed(true); } }, icon('trash'))),
      ));
    });

    const stepField = numField({ kind: 'mm', value: st.step, label: 'Schrittweite Z', onChange: (v) => { st.step = v; persist(); } });
    const table = h('table', { class: 'tube-table' + (hideMode ? ' hide-mode' : '') }, h('thead', {}, head), body);

    return card(h('div', { class: 'row wrap gap tube-head' }, h('h3', {}, 'Messtabelle'), h('span', { class: 'muted small' }, `${st.rows.length} Zeilen · Werte in ${unit}`)),
      h('div', { class: 'field' }, h('span', {}, 'Messpunkte pro Runde'), chips),
      customRow,
      h('div', { class: 'row wrap gap tube-tools' },
        h('button', { type: 'button', class: 'btn btn-sm' + (hideMode ? ' btn-accent' : ''), 'aria-pressed': String(hideMode),
          onclick: () => { hideMode = !hideMode; Keypad.close(); renderInputs(); updateResults(); } }, hideMode ? 'Ausblenden beenden' : 'Punkte ausblenden'),
        hideMode ? h('span', { class: 'muted small' }, 'Zelle antippen = Messpunkt aus/ein (z. B. Bohrung oder Schweißnaht getroffen).') : null,
      ),
      h('div', { class: 'tube-scroll' }, table),
      h('div', { class: 'row wrap gap tube-foot' },
        h('button', { type: 'button', class: 'btn', onclick: () => {
          st.rows.push(newRow(nextZ(st), st.angles.length));
          changed(true);
          setTimeout(() => { const last = left.querySelector('.tube-table tbody tr:last-child input.tt-zin'); last?.scrollIntoView({ block: 'nearest' }); }, 50);
        } }, icon('plus'), 'Zeile'),
        h('div', { class: 'row gap tube-gen' },
          h('label', { class: 'field field-xs' }, h('span', {}, 'Schritt [mm]'), stepField),
          h('button', { type: 'button', class: 'btn', onclick: async () => {
            const Hh = H();
            if (!(st.step > 0)) { toast('Schrittweite eingeben'); return; }
            if (!(Hh > 0)) { toast('Erst Bauteilhöhe eingeben'); return; }
            const filled = st.rows.some((r) => r.values.some((v) => v !== null));
            if (filled && !(await ask(`Zeilen von ${zText(st.zTop || 0)} bis zur Unterkante im Abstand ${fmtNum(st.step, 0)} mm neu anlegen? Werte bei gleicher Z-Höhe bleiben erhalten, andere Zeilen entfallen.`, { ok: 'Anlegen' }))) return;
            generateRows(st, st.step);
            changed(true);
          } }, 'Zeilen erzeugen'),
        ),
      ),
      h('div', { class: 'hint' }, 'Eingabe wie auf dem Zettel: Zeile für Zeile, Enter bzw. „Weiter“ springt zum nächsten Wert. Z-Abstände dürfen unterschiedlich sein, leere Felder sind erlaubt (mind. 3 Werte je Zeile).'),
    );
  }

  // ---------- Ergebnisse
  function updateResults() {
    planes = tubePlanes(st);
    res = computeRunout({ planes, strategy: st.strategy, criterion: st.criterion, jawOffset: getSettings().jawOffset, supports: st.strategy === 'shift' ? null : { ...st.supports, radius: st.supports.radius || Math.round((st.dia || 1000) * 0.4) } });
    clear(kpiBox); clear(instrBox); clear(supBox); clear(tableBox);
    // RL je Zeile in der Tabelle
    res.planes.forEach((p, i) => {
      const td = rowInfo.get(st.rows[i]?.id);
      if (!td) return;
      td.textContent = p.valid ? fmtNum(p.tirMeasured, 2) : '–';
      td.title = p.valid ? `Rundlauf gemessen ${mm(p.tirMeasured)} mm, nach Korrektur ${mm(p.tirAfter ?? p.tirMeasured)} mm` : 'mind. 3 Werte nötig';
      td.classList.toggle('worst', !!(res.ok && p.valid && p.tirMeasured === res.maxTirBefore));
    });
    const H0 = H();
    const below = st.rows.filter((r) => { const d = depthOf(st, r); return Number.isFinite(d) && (d < -1e-6 || d > H0 + 1e-6); });
    if (!res.ok) {
      kpiBox.appendChild(h('div', { class: 'empty' }, res.message.replace('in einer Ebene', 'in einer Zeile')));
      updateSummaries(null);
      vizRefresh();
      return;
    }
    const valid = res.planes.filter((p) => p.valid);
    const straight = Math.max(...valid.map((p) => p.eccAfter));
    kpiBox.append(
      kpi('Rundlauf max.', beforeAfter(res.maxTirBefore, res.maxTirAfter, st.tol), `größter Rundlauf aller ${valid.length} Messhöhen · Rest = Krümmung + Form, durch Ausrichten nicht zu beheben`, 'wide'),
      res.strategy !== 'tilt' && res.jaws ? kpi('Schieben (Backen)', res.jaws.pushes.length ? res.jaws.pushes.flatMap((p) => [h('span', { class: 'nw' }, `${deg(p.angle)}: ${mm(p.amount)}`), ' ']) : '–', `gesamt ${mm(res.sAbs)} mm Richtung ${deg(res.moveAngle)}`, 'accent') : null,
      res.strategy !== 'shift' ? kpi('Kippen', `${fmtNum(res.tPerMeter, 3)} mm/m`, `neigt Richtung ${deg(res.tAngle)} · ${mm(res.tAbs * res.zTop)} mm auf ${fmtNum(res.zTop, 0)} mm`, 'accent') : null,
      kpi('Geradheit (Rest)', `${mm(straight)} mm`, 'größter Restversatz der Achse nach dem Ausrichten (Krümmung)'),
    );
    if (below.length) kpiBox.appendChild(h('div', { class: 'note warn' }, `${below.length} Zeile(n) liegen außerhalb des Bauteils (über der Oberkante bzw. unter der Unterkante) – Z oben, Bauteilhöhe und Z-Richtung prüfen.`));
    for (const nt of res.notes || []) kpiBox.appendChild(h('div', { class: 'note' }, nt.replace(/Ebenen/g, 'Messhöhen')));
    const steps = runoutInstructions(res);
    instrBox.appendChild(instructionsView(steps));
    updateSummaries(steps);
    if (res.supports && res.strategy !== 'shift') supBox.appendChild(card('Auflagepunkte – Verstellung', supportsResult(res.supports)));

    // Wichtigste Spalten (RL vorher/nachher) zuerst, damit sie auch auf schmalen Handys ohne Wischen sichtbar sind
    const rows = res.planes.map((p) => h('tr', { class: p.valid ? '' : 'muted' },
      h('td', { class: 'b tbl-key' }, p.name),
      h('td', {}, p.valid ? mm(p.tirMeasured) : '–'), h('td', { class: 'b good' }, p.valid ? mm(p.tirAfter) : '–'),
      h('td', {}, fmtNum(p.z, 0)), h('td', {}, p.valid ? mm(p.ecc) : '–'), h('td', {}, p.valid ? deg(p.offsetAngle) : '–'),
      h('td', {}, p.valid ? mm(p.form) : '–'), h('td', {}, p.valid ? mm(p.eccAfter) : '–'), h('td', {}, p.valid ? tolBadge(p.tirAfter, st.tol) : ''),
    ));
    tableBox.appendChild(h('table', { class: 'tbl tbl-tube' },
      h('thead', {}, h('tr', {}, ['Messhöhe', 'RL vorher', 'RL nachher', 'über Auflage', 'e', 'Versatz Richtung', 'Form', 'Rest e', ''].map((x, i) => h('th', { class: i === 0 ? 'tbl-key' : null }, x)))),
      h('tbody', {}, rows)));
    vizRefresh();
  }

  const updDeb = debounce(updateResults, 80);
  function changed(structural = false) {
    persist();
    if (structural) { renderInputs(); updateResults(); } else updDeb();
  }

  function exampleFill() {
    st.zTop = 0; st.height = 4400; st.zDir = 'neg'; st.dia = st.dia || 1000; st.custom = false;
    setAngles(st, evenAngles(4));
    st.rows = TUBE_EXAMPLE.map(([z, v]) => ({ ...newRow(z, 4), values: [...v] }));
    if (!st.meta.bauteil) st.meta.bauteil = 'Beispiel Rohr 4400';
  }

  function pdfExport() {
    Keypad.close();
    if (!res || !res.ok) { toast('Erst Messwerte eingeben'); return; }
    const sup = readTable(supBox.querySelector('table'));
    const unit = getSettings().unit;
    const meas = {
      title: `Messwerte (${UNITS[unit].label}${st.invert ? ', Vorzeichen umgekehrt' : ''}; (…) = ausgeblendet)`,
      head: [st.zDir === 'depth' ? 'Tiefe' : 'Z', ...st.angles.map((a) => deg(a)), 'RL'],
      rows: st.rows.map((r, i) => ({
        cells: [Number.isFinite(r.z) ? fmtNum(r.z, 0) : '–', ...st.angles.map((a, k) => {
          const v = r.values[k];
          if (v === null || v === undefined) return '';
          const t = toUnitText(v, unit);
          return isOff(r, a) ? `(${t})` : t;
        }), res.planes[i]?.valid ? mm(res.planes[i].tirMeasured) : '–'],
        muted: false, goodCol: -1,
      })),
    };
    exportPdf({
      title: `${title} – ${valid().length} Messhöhen`, kind: 'Rohr', meta: { ...st.meta, notiz: [st.meta.notiz, `Z oben ${fmtNum(st.zTop || 0, 0)} · Bauteilhöhe ${fmtNum(H(), 0)} mm${st.dia ? ` · Ø ${fmtNum(st.dia, 0)} mm` : ''} · ${st.mode === 'innen' ? 'innen' : 'außen'} gemessen`].filter(Boolean).join('\n') },
      kpis: readKpis(kpiBox),
      tables: [sup && { title: 'Auflagepunkte – Verstellung', ...sup }, { title: 'Übersicht Messhöhen', ...readTable(tableBox.querySelector('table')) }, meas].filter(Boolean),
      figures: async () => {
        const list = [async () => {
          const s3 = await viz.snapshot3d({ width: 1500, height: 1000 });
          return s3 && { title: '3D-Ansicht – Abweichungen überhöht', img: s3, w: s3.width, h: s3.height, maxH: 340 };
        }];
        list.push(async () => {
          const wrap = axisCharts({ planes: res.planes, s: res.s, t: res.t, zTop: res.zTop, dirAngle: Math.round(res.tAbs > 0 ? res.tAngle : res.sAngle), zFmt, zAlign: zAlign(), zTitle: 'Z [mm]' });
          const svgs = [...wrap.querySelectorAll('svg')];
          const out = [];
          for (const [k, svg] of svgs.entries()) out.push({ ...(await svgToImage(svg)), title: k < svgs.length - 1 ? `Achsverlauf – Seitenansicht ${k + 1}` : 'Achsverlauf – Draufsicht', maxH: 260, half: true });
          return out;
        });
        const worst = curPlane();
        if (worst) list.push(async () => ({ ...(await svgToImage(polarChart({ points: worst.points, excluded: worst.excluded, fitted: worst.fit.fitted, c: worst.fit.c, after: worst.after, cAfter: worst.fit.c, high: worst.fit.highDeg, jaws: res.strategy !== 'tilt' ? res.jaws : null }))), title: `${worst.name} – Polardiagramm`, maxH: 250, half: true }));
        return list;
      },
      afterFigures: () => viz.refreshTheme(),
    });
  }
  const valid = () => validPlanes();

  const actions = [
    actionBtn('demo', 'Beispiel', () => { exampleFill(); changed(true); toast('Beispielwerte geladen'); }),
    actionBtn('reset', 'Neu', async () => { if (await ask('Alle Eingaben löschen und neu beginnen?', { ok: 'Löschen', danger: true })) { st = freshState(); clearDraft('tube'); restored = false; ui.preset.open = true; changed(true); } }),
    actionBtn('save', 'Speichern', async () => {
      const name = await ask('Name für das Protokoll:', { input: st.meta.bauteil || st.meta.auftrag || `Rohr ${new Date().toLocaleDateString('de-DE')}`, ok: 'Speichern' });
      if (name === null) return;
      const e = saveProtocol(st, name);
      st.protocolId = e.id;
      toast('Gespeichert');
    }),
    actionBtn('pdf', 'PDF-Export', () => pdfExport()),
  ];

  root.append(
    pageHeader({ title, back: '#/', backLabel: 'Start', crumbs: [{ label: 'Start', href: '#/' }, { label: 'Rohr' }], actions }),
    h('div', { class: 'calc-grid' }, left, h('div', { class: 'col-out-wrap' }, right)),
  );
  right.append(card('Ergebnis', kpiBox), supBox, viz.el, card('Übersicht Messhöhen', tableBox), todoCard);
  renderInputs();
  updateResults();
  return () => { viz.dispose(); Keypad.close(); };
}
