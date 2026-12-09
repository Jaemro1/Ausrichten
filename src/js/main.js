// Einstieg & Router (Hash-basiert, funktioniert auch offline aus einer einzelnen Datei)
import { clear } from './ui/dom.js';
import { getSettings, getProtocol } from './core/store.js';
import { homeView, runoutMenuView, faceMenuView, combinedMenuView } from './views/menus.js';
import { combinedCalcView } from './views/combinedCalc.js';
import { runoutCalcView } from './views/runoutCalc.js';
import { faceCalcView } from './views/faceCalc.js';
import { supportCalcView } from './views/supportCalc.js';
import { protocolsView, settingsView, helpView } from './views/misc.js';

// iOS Safari zeigt :active (Drück-Feedback) nur, wenn ein Touch-Listener existiert
document.addEventListener('touchstart', () => {}, { passive: true });

const app = document.getElementById('app');
let cleanup = null;

const routes = [
  [/^\/?$/, () => homeView],
  [/^\/rund$/, () => runoutMenuView],
  [/^\/rund\/(\d+)$/, (m) => (root) => runoutCalcView(root, { n: Number(m[1]) })],
  [/^\/plan$/, () => faceMenuView],
  [/^\/plan\/(\d+)$/, (m) => (root) => faceCalcView(root, { n: Number(m[1]) })],
  [/^\/kombi$/, () => combinedMenuView],
  [/^\/kombi\/([\w-]+)$/, (m) => (root) => combinedCalcView(root, { key: m[1] })],
  [/^\/auflage$/, () => supportCalcView],
  [/^\/protokolle$/, () => protocolsView],
  [/^\/einstellungen$/, () => settingsView],
  [/^\/hilfe$/, () => helpView],
  [/^\/protokoll\/(.+)$/, (m) => (root) => {
    const p = getProtocol(m[1]);
    if (!p) { location.hash = '#/protokolle'; return null; }
    if (p.kind === 'combined') return combinedCalcView(root, { key: p.state.key, state: p.state });
    if (p.kind === 'face') return faceCalcView(root, { n: p.state.n || p.state.rings.length, state: p.state });
    return runoutCalcView(root, { n: p.state.n || p.state.planes.length, state: p.state });
  }],
];

function route() {
  const path = decodeURIComponent(location.hash.replace(/^#/, '')) || '/';
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  clear(app);
  const view = document.createElement('main');
  view.className = 'view';
  app.appendChild(view);
  for (const [re, make] of routes) {
    const m = path.match(re);
    if (m) {
      const r = make(m)(view);
      if (typeof r === 'function') cleanup = r;
      window.scrollTo(0, 0);
      return;
    }
  }
  location.hash = '#/';
}

document.documentElement.dataset.theme = getSettings().theme;
window.addEventListener('hashchange', route);
route();
