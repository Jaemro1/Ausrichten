// Grafik-Bereich mit Reitern (3D / Polar / Abwicklung / …), Überhöhung und Korrektur-Animation.
import { h, clear, icon } from './dom.js';
import { fmtNum } from '../core/format.js';

import * as scene3dModule from '../viz/scene3d.js';
const load3d = async () => scene3dModule;

const FACTORS = ['auto', 10, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];

/**
 * tabs: [{ id, label, render(container) }]  – '3d' ist speziell und bekommt model3d()
 */
export function vizPanel({ tabs, model3d, title = 'Grafik' }) {
  let active = tabs[0].id;
  let scene = null;
  let factor = 'auto';
  const body = h('div', { class: 'viz-body' });
  const tabBar = h('div', { class: 'tabs' });
  const ctrl3d = h('div', { class: 'viz-3dctrl' });
  const box3d = h('div', { class: 'viz3d' });
  const printImg = h('img', { class: 'print-only viz-print-img', alt: '3D-Ansicht' });

  const lamSlider = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: '0', class: 'lam' });
  const lamLbl = h('span', { class: 'lam-lbl' }, 'Ist-Zustand');
  const facSel = h('select', { class: 'fac' }, FACTORS.map((f) => h('option', { value: String(f) }, f === 'auto' ? 'Überhöhung: auto' : `Überhöhung ×${fmtNum(f, 0)}`)));
  const facInfo = h('span', { class: 'fac-info' });
  const playBtn = h('button', { type: 'button', class: 'btn btn-accent' }, icon('play'), 'Korrektur abspielen');

  const setLamLabel = (l) => {
    lamSlider.value = String(l);
    lamLbl.textContent = l < 0.01 ? 'Ist-Zustand' : l > 0.99 ? 'Nach Korrektur' : `Korrektur ${Math.round(l * 100)} %`;
  };
  lamSlider.addEventListener('input', () => {
    const l = Number(lamSlider.value);
    setLamLabel(l);
    scene && scene.setLambda(l);
  });
  facSel.addEventListener('change', () => {
    factor = facSel.value === 'auto' ? 'auto' : Number(facSel.value);
    scene && scene.setFactor(factor);
    updFac();
  });
  playBtn.addEventListener('click', () => scene && scene.play(setLamLabel));
  const updFac = () => { if (scene) facInfo.textContent = `Abweichungen ${fmtNum(scene.getFactor(), 0)}-fach überhöht`; };
  const viewBtn = (id, label) => h('button', { type: 'button', class: 'btn btn-sm', onclick: () => scene && scene.view(id) }, label);
  const labelsChk = h('input', { type: 'checkbox', checked: true, onchange: (e) => scene && scene.setLabels(e.target.checked) });

  ctrl3d.append(
    h('div', { class: 'row wrap gap' }, playBtn, h('div', { class: 'lam-wrap' }, lamSlider, lamLbl)),
    h('div', { class: 'row wrap gap' },
      facSel, facInfo,
      h('div', { class: 'spacer' }),
      viewBtn('iso', '3D'), viewBtn('front', 'Vorne'), viewBtn('side', 'Seite'), viewBtn('top', 'Oben'),
      h('label', { class: 'chk' }, labelsChk, 'Beschriftung'),
    ),
  );

  function renderTabs() {
    clear(tabBar);
    for (const t of tabs) {
      tabBar.appendChild(h('button', {
        type: 'button', class: 'tab' + (t.id === active ? ' on' : ''),
        onclick: () => { active = t.id; renderTabs(); refresh(); },
      }, t.label));
    }
  }

  async function ensureScene() {
    if (scene) return scene;
    const mod = await load3d();
    try {
      scene = mod.createScene3D(box3d);
    } catch (e) {
      box3d.innerHTML = '<div class="empty">3D-Darstellung wird von diesem Gerät nicht unterstützt (WebGL).</div>';
      return null;
    }
    return scene;
  }

  async function refresh() {
    clear(body);
    const t = tabs.find((x) => x.id === active) || tabs[0];
    if (t.id === '3d') {
      body.append(ctrl3d, box3d, printImg);
      const m = model3d();
      if (!m) {
        box3d.style.display = 'none';
        ctrl3d.style.display = 'none';
        body.appendChild(h('div', { class: 'empty' }, 'Noch keine auswertbaren Messwerte.'));
        return;
      }
      box3d.style.display = '';
      ctrl3d.style.display = '';
      const sc = await ensureScene();
      if (sc) {
        sc.resize();
        sc.setModel(m);
        updFac();
      }
    } else {
      const c = h('div', { class: 'viz-2d' });
      body.appendChild(c);
      t.render(c);
    }
  }

  window.addEventListener('beforeprint', () => {
    if (scene && active === '3d') printImg.src = scene.snapshot();
  });

  renderTabs();
  const el = h('section', { class: 'card viz-card' }, h('div', { class: 'card-head' }, h('h3', {}, title), tabBar), body);
  return {
    el,
    refresh,
    /** 3D-Bild für den PDF-Export (null, wenn keine Daten / kein WebGL) */
    async snapshot3d(opts) {
      const m = model3d();
      if (!m) return null;
      const sc = await ensureScene();
      if (!sc) return null;
      if (active !== '3d') sc.setModel(m);
      return sc.snapshotHi(opts);
    },
    /** nach Wechsel des Farbschemas neu zeichnen */
    refreshTheme() { if (scene) scene.refresh(); },
    setTabs(newTabs) {
      tabs = newTabs;
      if (!tabs.some((t) => t.id === active)) active = tabs[0].id;
      renderTabs();
    },
    dispose() { scene && scene.dispose(); scene = null; },
  };
}
