// Einstieg & Router (Hash-basiert, funktioniert auch offline aus einer einzelnen Datei)
import { clear } from './ui/dom.js';
import { getSettings, getProtocol } from './core/store.js';
import { homeView, runoutMenuView, faceMenuView, combinedMenuView } from './views/menus.js';
import { combinedCalcView } from './views/combinedCalc.js';
import { tubeCalcView } from './views/tubeCalc.js';
import { runoutCalcView } from './views/runoutCalc.js';
import { faceCalcView } from './views/faceCalc.js';
import { supportCalcView } from './views/supportCalc.js';
import { protocolsView, settingsView, helpView } from './views/misc.js';

// iOS Safari zoomt beim Antippen von Eingabefeldern mit Schrift < 16 px automatisch hinein und bleibt dann
// breiter als das Display. maximum-scale=1 verhindert nur dieses Auto-Zoomen – Zwei-Finger-Zoom bleibt auf iOS erlaubt.
// (Nur auf iOS setzen: auf Android würde es den Zwei-Finger-Zoom sperren.)
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (isIOS) {
  const vp = document.querySelector('meta[name="viewport"]');
  if (vp && !/maximum-scale/.test(vp.content)) vp.content += ', maximum-scale=1';
  document.documentElement.classList.add('ios');
}

// downloads-Fähigkeit (PDF-Export) früh anfragen, damit sie beim Klick bereitsteht
import { warmUpDownloads } from './ui/pdf.js';
setTimeout(() => warmUpDownloads(), 0);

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
  [/^\/rohr$/, () => tubeCalcView],
  [/^\/protokolle$/, () => protocolsView],
  [/^\/einstellungen$/, () => settingsView],
  [/^\/hilfe$/, () => helpView],
  [/^\/protokoll\/(.+)$/, (m) => (root) => {
    const p = getProtocol(m[1]);
    if (!p) { location.hash = '#/protokolle'; return null; }
    if (p.kind === 'tube') return tubeCalcView(root, { state: p.state });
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
