// Startseite und Untermenüs
import { h } from '../ui/dom.js';
import { pageHeader, tile } from './common.js';

const ART = {
  rund: `<svg viewBox="0 0 120 90"><ellipse cx="50" cy="78" rx="44" ry="8" class="a-table"/><rect x="28" y="22" width="44" height="54" class="a-part"/><ellipse cx="50" cy="22" rx="22" ry="6" class="a-top"/><ellipse cx="50" cy="76" rx="22" ry="6" class="a-edge"/><path d="M50 10 V84" class="a-axis"/><path d="M56 12 L62 84" class="a-fit"/><rect x="92" y="38" width="22" height="14" rx="3" class="a-gauge"/><path d="M92 45 H74" class="a-tip"/><circle cx="103" cy="45" r="4" class="a-dial"/></svg>`,
  plan: `<svg viewBox="0 0 120 90"><ellipse cx="60" cy="74" rx="52" ry="11" class="a-table"/><path d="M16 50 L104 42 L104 58 L16 66 Z" class="a-part"/><path d="M16 50 L104 42" class="a-fit"/><path d="M12 54 H108" class="a-axis"/><rect x="80" y="8" width="16" height="20" rx="3" class="a-gauge"/><path d="M88 28 V42" class="a-tip"/><circle cx="88" cy="17" r="4" class="a-dial"/><rect x="22" y="64" width="10" height="6" class="a-shim"/></svg>`,
  combo: `<svg viewBox="0 0 120 90"><ellipse cx="60" cy="78" rx="48" ry="8" class="a-table"/><rect x="36" y="26" width="48" height="50" class="a-part"/><ellipse cx="60" cy="26" rx="24" ry="6" class="a-top"/><rect x="96" y="40" width="18" height="12" rx="3" class="a-gauge"/><path d="M96 46 H84" class="a-tip"/><rect x="62" y="2" width="14" height="16" rx="3" class="a-gauge"/><path d="M69 18 V24" class="a-tip"/></svg>`,
  plane: (n) => `<svg viewBox="0 0 120 90"><rect x="40" y="10" width="40" height="72" class="a-part"/>${Array.from({ length: Math.min(n, 15) }, (_, i) => {
    const y = n === 1 ? 46 : 16 + (i * 60) / Math.max(1, Math.min(n, 15) - 1);
    return `<ellipse cx="${60 + (i - (n - 1) / 2) * (n > 5 ? 1.2 : 2.5)}" cy="${y}" rx="20" ry="4" class="a-ring"/>`;
  }).join('')}<path d="M60 4 V88" class="a-axis"/></svg>`,
  ring: (n) => `<svg viewBox="0 0 120 90"><ellipse cx="60" cy="50" rx="52" ry="20" class="a-part"/>${Array.from({ length: n }, (_, i) => `<ellipse cx="60" cy="50" rx="${48 - i * (n > 2 ? 12 : 18)}" ry="${18 - i * (n > 2 ? 4.5 : 6.6)}" class="a-ring"/>`).join('')}</svg>`,
  tube: `<svg viewBox="0 0 120 90"><ellipse cx="60" cy="84" rx="50" ry="5" class="a-table"/><rect x="44" y="76" width="6" height="6" class="a-gauge"/><rect x="70" y="76" width="6" height="6" class="a-gauge"/><path d="M46 6 L50 76 L74 76 L70 6 Z" class="a-part"/><ellipse cx="58" cy="6" rx="12" ry="3" class="a-top"/>${[16, 30, 44, 58, 70].map((y) => `<ellipse cx="${58 + y * 0.05}" cy="${y}" rx="12.5" ry="2.6" class="a-ring"/>`).join('')}<path d="M58 2 V88" class="a-axis"/><path d="M8 6 H40" class="a-fit"/><text x="8" y="16" class="a-txt">Z 0</text><rect x="86" y="30" width="22" height="14" rx="3" class="a-gauge"/><path d="M86 37 H72" class="a-tip"/><circle cx="97" cy="37" r="4" class="a-dial"/></svg>`,
  sup: `<svg viewBox="0 0 120 90"><ellipse cx="60" cy="72" rx="54" ry="12" class="a-table"/><path d="M14 46 L106 38 L106 50 L14 58 Z" class="a-part"/><rect x="20" y="58" width="14" height="10" class="a-gauge"/><rect x="20" y="52" width="14" height="6" class="a-shim"/><rect x="86" y="52" width="14" height="12" class="a-gauge"/><rect x="53" y="62" width="14" height="10" class="a-gauge"/></svg>`,
};

export function homeView(root) {
  root.append(
    h('header', { class: 'hero' },
      h('div', {},
        h('h1', {}, 'Bauteil ausrichten'),
        h('p', { class: 'muted' }, 'Rundlauf und Planlauf an der Vertikaldrehmaschine – Messwerte eingeben, Best Fit berechnen, Schieben/Kippen ablesen.'),
      ),
    ),
    h('div', { class: 'tiles tiles-big' },
      tile({ href: '#/rund', title: 'Ausrichten Rundlauf', sub: '1 Ebene · mehrere Ebenen · Rohr Best Fit – Schieben & Kippen', art: ART.rund }),
      tile({ href: '#/plan', title: 'Ausrichten Planlauf', sub: '1 oder mehrere Messkreise · Auflagepunkte · Unterlegen', art: ART.plan }),
      tile({ href: '#/kombi', title: 'Rund- & Planlauf kombiniert', sub: 'gemeinsamer Best Fit – Schieben & Kippen für beides', art: ART.combo }),
      tile({ href: '#/rohr', title: 'Rohr ausrichten', sub: 'Messtabelle Z × Winkel · Z 0 oben · beliebig viele Messhöhen', art: ART.tube }),
    ),
    h('div', { class: 'tiles tiles-small' },
      tile({ href: '#/protokolle', title: 'Protokolle', sub: 'gespeicherte Messungen' }),
      tile({ href: '#/einstellungen', title: 'Einstellungen', sub: 'Einheit, Winkelrichtung, Tastatur' }),
      tile({ href: '#/hilfe', title: 'Hilfe', sub: 'So wird gemessen & gerechnet' }),
    ),
  );
}

export function runoutMenuView(root) {
  root.append(
    pageHeader({ title: 'Rundlauf ausrichten', back: '#/', backLabel: 'Start', crumbs: [{ label: 'Start', href: '#/' }, { label: 'Rundlauf' }] }),
    h('p', { class: 'muted lead' }, 'Wie viele Messebenen (Höhen) werden gemessen? Die Anzahl lässt sich im Rechner jederzeit ändern.'),
    h('div', { class: 'tiles' },
      tile({ href: '#/rund/1', title: '1 Ebene', sub: 'Best Fit Rundlauf – Schieben', art: ART.plane(1) }),
      tile({ href: '#/rund/2', title: '2 Ebenen', sub: 'oben & unten – Schieben + Kippen', art: ART.plane(2) }),
      tile({ href: '#/rund/3', title: '3 Ebenen', sub: 'Best Fit über 3 Höhen', art: ART.plane(3) }),
      tile({ href: '#/rund/4', title: '4 Ebenen', sub: 'Best Fit über 4 Höhen', art: ART.plane(4) }),
      tile({ href: '#/rund/5', title: '5 Ebenen', sub: 'Best Fit über 5 Höhen', art: ART.plane(5) }),
      tile({ href: '#/rund/8', title: 'Rohr / Mehrere Ebenen', sub: 'bis 15 Messebenen in verschiedenen z-Höhen', art: ART.plane(12) }),
    ),
  );
}

export function faceMenuView(root) {
  root.append(
    pageHeader({ title: 'Planlauf ausrichten', back: '#/', backLabel: 'Start', crumbs: [{ label: 'Start', href: '#/' }, { label: 'Planlauf' }] }),
    h('p', { class: 'muted lead' }, 'Planlauf an einer oder mehreren Flächen (Messdurchmessern) messen – die App berechnet die Verstellung der Auflagepunkte.'),
    h('div', { class: 'tiles' },
      tile({ href: '#/plan/1', title: '1 Planlauf', sub: 'ein Messkreis', art: ART.ring(1) }),
      tile({ href: '#/plan/2', title: '2 Planläufe', sub: 'z. B. innen & außen oder zwei Absätze', art: ART.ring(2) }),
      tile({ href: '#/plan/3', title: 'Mehrere Planläufe', sub: 'bis 10 Messkreise, Best-Fit-Ebene', art: ART.ring(4) }),
      tile({ href: '#/auflage', title: 'Auflagepunkte-Rechner', sub: 'Neigung bekannt → Unterlegen an 2, 3, 4 … Punkten', art: ART.sup }),
    ),
  );
}

export function combinedMenuView(root) {
  root.append(
    pageHeader({ title: 'Rund- & Planlauf kombiniert', back: '#/', backLabel: 'Start', crumbs: [{ label: 'Start', href: '#/' }, { label: 'Kombiniert' }] }),
    h('p', { class: 'muted lead' }, 'Rundlauf und Planlauf am selben Bauteil gemeinsam ausrichten. Kippen wirkt auf beides – die App findet den besten Kompromiss und zeigt, ob Fläche und Achse überhaupt rechtwinklig zueinander sind.'),
    h('div', { class: 'tiles' },
      tile({ href: '#/kombi/1-1', title: '1 Rundlauf + 1 Planlauf', sub: 'z. B. Bund außen + Planfläche oben', art: ART.combo }),
      tile({ href: '#/kombi/2-1', title: '2 Rundläufe + 1 Planlauf', sub: 'Achse über 2 Höhen + Planfläche', art: ART.plane(2) }),
      tile({ href: '#/kombi/4-2', title: 'Mehrere Rund- & Planläufe', sub: 'bis 15 Ebenen + 6 Messkreise', art: ART.plane(5) }),
    ),
  );
}
