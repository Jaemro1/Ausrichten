// Protokolle, Einstellungen, Hilfe
import { h, clear, segmented, toast, icon, ask } from '../ui/dom.js';
import { listProtocols, deleteProtocol, importProtocols, getSettings, setSettings } from '../core/store.js';
import { UNITS } from '../core/format.js';
import { SUPPORT_TEMPLATES } from '../core/supports.js';
import { pageHeader, card, actionBtn } from './common.js';
import { jawSelector } from '../ui/jawSelector.js';

export function protocolsView(root) {
  const list = h('div', { class: 'proto-list' });
  const render = () => {
    clear(list);
    const items = listProtocols();
    if (!items.length) {
      list.appendChild(h('div', { class: 'empty' }, 'Noch keine gespeicherten Messungen. Im Rechner auf „Speichern“ tippen.'));
      return;
    }
    for (const p of items) {
      const kind = p.kind === 'face' ? 'Planlauf' : p.kind === 'combined' ? 'Rund- & Planlauf' : p.kind === 'tube' ? 'Rohr' : 'Rundlauf';
      const cnt = p.kind === 'face' ? `${p.state.rings?.length || 0} Messkreis(e)`
        : p.kind === 'tube' ? `${p.state.rows?.length || 0} Messhöhen`
        : p.kind === 'combined' ? `${p.state.planes?.length || 0} Ebene(n), ${p.state.rings?.length || 0} Messkreis(e)`
          : `${p.state.planes?.length || 0} Ebene(n)`;
      list.appendChild(h('div', { class: 'proto' },
        h('a', { class: 'proto-main', href: `#/protokoll/${p.id}` },
          h('div', { class: 'proto-name' }, p.name),
          h('div', { class: 'muted small' }, `${kind} · ${cnt} · ${new Date(p.savedAt).toLocaleString('de-DE')}`),
          p.state.meta?.auftrag ? h('div', { class: 'muted small' }, `Auftrag ${p.state.meta.auftrag}`) : null,
        ),
        h('button', { type: 'button', class: 'btn btn-icon', title: 'Löschen', onclick: async () => { if (await ask(`„${p.name}“ löschen?`, { ok: 'Löschen', danger: true })) { deleteProtocol(p.id); render(); } } }, icon('trash')),
      ));
    }
  };
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' },
    onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        importProtocols(Array.isArray(data) ? data : [data]);
        toast('Importiert');
        render();
      } catch {
        toast('Datei konnte nicht gelesen werden');
      }
    } });
  root.append(
    pageHeader({ title: 'Protokolle', back: '#/', backLabel: 'Start', actions: [
      actionBtn('save', 'Export', () => {
        const blob = new Blob([JSON.stringify(listProtocols(), null, 2)], { type: 'application/json' });
        const a = h('a', { href: URL.createObjectURL(blob), download: `ausrichten-protokolle-${new Date().toISOString().slice(0, 10)}.json` });
        document.body.appendChild(a); a.click(); a.remove();
      }),
      actionBtn('folder', 'Import', () => fileIn.click()),
    ] }),
    fileIn,
    h('p', { class: 'muted small' }, 'Protokolle werden nur auf diesem Gerät im Browser gespeichert. Mit „Export“ als Datei sichern oder auf ein anderes Gerät übertragen.'),
    list,
  );
  render();
}

export function settingsView(root) {
  const st = getSettings();
  const row = (label, ctrl, hint) => h('div', { class: 'set-row' }, h('div', {}, h('div', { class: 'set-l' }, label), hint ? h('div', { class: 'muted small' }, hint) : null), ctrl);
  root.append(
    pageHeader({ title: 'Einstellungen', back: '#/', backLabel: 'Start' }),
    card('Eingabe',
      row('Messwerte eingeben in', segmented(Object.entries(UNITS).map(([k, u]) => [k, u.label]), st.unit, (v) => setSettings({ unit: v })),
        '1/100 mm: „11“ tippen für 0,11 mm – so wie die Messuhr anzeigt.'),
      row('Bildschirmtastatur', segmented([['auto', 'Automatisch'], ['on', 'Immer'], ['off', 'Aus']], st.keypad, (v) => setSettings({ keypad: v })),
        'Große Zahlentastatur mit Komma, ± und „Weiter“ – automatisch auf Touch-Geräten.'),
      row('Messpunkte je Ebene (Standard)', segmented([[4, '4'], [6, '6'], [8, '8'], [12, '12']], st.defaultPoints, (v) => setSettings({ defaultPoints: v }))),
      row('Auflagepunkte (Standard)', h('select', { class: 'txt', onchange: (e) => setSettings({ defaultSupports: e.target.value }) },
        SUPPORT_TEMPLATES.map((t) => h('option', { value: t.id, selected: t.id === st.defaultSupports }, t.name)))),
    ),
    card('Schieben',
      row('Lage der 4 Backen', jawSelector(), 'Standard: Backen bei 0°, 90°, 180°, 270°. Der Schiebeweg wird immer auf die Backen aufgeteilt.'),
    ),
    card('Darstellung',
      row('Winkelrichtung (Draufsicht)', segmented([[false, 'gegen Uhrzeigersinn (C+)'], [true, 'im Uhrzeigersinn']], st.clockwise, (v) => setSettings({ clockwise: v })),
        'Standard: gegen den Uhrzeigersinn, von oben gesehen.'),
      row('0° liegt', segmented([['right', 'rechts (3 Uhr)'], ['top', 'oben'], ['left', 'links'], ['bottom', 'unten']], st.zeroAt, (v) => setSettings({ zeroAt: v })),
        'Standard: 0° rechts bei 3 Uhr, 90° oben.'),
      row('Farbschema', segmented([['dark', 'Dunkel'], ['light', 'Hell']], st.theme, (v) => { setSettings({ theme: v }); document.documentElement.dataset.theme = v; })),
    ),
  );
}

export function helpView(root) {
  const sec = (title, ...ps) => card(title, ...ps.map((p) => (typeof p === 'string' ? h('p', {}, p) : p)));
  root.append(
    pageHeader({ title: 'Hilfe', back: '#/', backLabel: 'Start' }),
    sec('Messen – Grundregeln',
      'Winkel: 0° liegt rechts (3 Uhr), positiv gegen den Uhrzeigersinn (C+) – 90° oben, 180° links, 270° unten. Änderbar unter Einstellungen.',
      'Messuhr fest an der Maschine, Tisch drehen. Für jede Winkelmarkierung am Bauteil (0°, 45°, 90° …) den Wert eintragen, wenn diese Markierung an der Messuhr steht.',
      'Vorzeichen: Taster wird eingedrückt = Plus. Der Nullpunkt der Messuhr ist egal – es zählen nur die Unterschiede.',
      'Felder dürfen leer bleiben (z. B. wenn eine Stelle nicht zugänglich ist). Für eine Auswertung reichen 3 Werte an verschiedenen Winkeln, besser sind 8 oder 12.',
      'Bildschirmtastatur: am Griff oben nach unten ziehen oder wegwischen schließt sie, „Fertig“ ebenso. ⌫ und ±Schritt gedrückt halten = schnelles Wiederholen.',
      'Messpunkt ausblenden (z. B. Bohrung, Nut oder Kante getroffen): Winkel über dem Eingabefeld antippen – oder den Punkt im Polardiagramm bzw. in der Abwicklung. Der Punkt wird grau durchgestrichen, bleibt gespeichert, zählt aber nicht mehr zur Rechnung; alles wird sofort neu berechnet. Nochmal antippen = wieder berücksichtigen. Je Ebene/Messkreis bleiben immer mindestens 3 Punkte aktiv.',
    ),
    sec('Rundlauf',
      'Außen = Messuhr am Außendurchmesser (Welle), Innen = in der Bohrung. Die App dreht das Vorzeichen bei Innenmessung automatisch.',
      'Höhe z wird ab der Auflagefläche des Bauteils gemessen. Daraus ergibt sich, wie die Achse im Raum steht.',
      'Schieben mit 4 Backen (Standard 0°/90°/180°/270°, einstellbar): Der Schiebeweg wird auf die zwei passenden Backen aufgeteilt. Je Backe die gegenüberliegende Backe lösen, Backe zur Messuhr drehen, Messuhr auf 0 und zustellen bis zum angegebenen Wert. Kippen: Auflagepunkte auf der Seite anheben, zu der sich das Bauteil neigt.',
      'Best Fit mit mehreren Ebenen (z. B. Rohr mit bis zu 15 Ebenen): Es wird eine Ausgleichsgerade durch alle Mittelpunkte gelegt. Gewicht 0 = Ebene nur anzeigen, Gewicht 2 = doppelt so wichtig.',
    ),
    sec('Planlauf',
      'Messdurchmesser eingeben, auf dem die Messuhr läuft. Messuhr von oben: höherer Wert = Fläche höher. Von unten wird automatisch umgerechnet.',
      'Mehrere Messkreise dürfen auf unterschiedlichen Höhen liegen (Absätze, Flansch) – es zählt nur die gemeinsame Schieflage.',
      'Auflagepunkte: Anordnung wählen (3, 4, 6, 8 Punkte oder mit festen Punkten). „Nur unterlegen“ rechnet nur positive Werte, „± um Mitte“ für Stellschrauben, die in beide Richtungen gehen.',
    ),
    sec('Rohr ausrichten',
      'Für lange Rohre: Z 0 an der Oberkante setzen und das Rohr in Z− innen oder außen abfahren. Je Messhöhe eine Zeile in der Messtabelle, Spalten = Winkel (3, 4, 6, 8, 12 Punkte pro Runde oder freie Winkel).',
      'In den Voreinstellungen Z an der Oberkante und die Bauteilhöhe angeben: Die Unterkante steht auf den Auflagen und ist der Drehpunkt beim Kippen. Z-Abstände dürfen beliebig sein; „Zeilen erzeugen“ legt die Zeilen im gewählten Schritt an.',
      'Ausreißer (Bohrung, Schweißnaht) über „Punkte ausblenden“ antippen. „Geradheit (Rest)“ zeigt, wie stark das Rohr gekrümmt ist – das lässt sich nicht ausrichten.',
    ),
    sec('Rund- & Planlauf kombiniert',
      'Kippen über die Auflagepunkte verändert gleichzeitig die Neigung der Achse (Rundlauf) und der Planfläche (Planlauf). Schieben verändert nur den Rundlauf.',
      'Die App rechnet einen gemeinsamen Best Fit. Ist die Planfläche am Bauteil nicht genau rechtwinklig zur Achse, wird das als „Rechtwinkligkeit Fläche ↔ Achse“ angezeigt – dieser Anteil lässt sich durch Ausrichten nicht beseitigen. Mit der Priorität (Rundlauf / ausgewogen / Planlauf) wird festgelegt, welche Messung wichtiger ist.',
    ),
    sec('Gauß oder Minimax?',
      'Gauß (kleinste Quadrate) mittelt alle Messwerte – Standard, robust gegen einzelne Ablesefehler.',
      'Minimax macht den größten verbleibenden Rund-/Planlauf so klein wie möglich – sinnvoll, wenn jede Ebene in Toleranz sein muss.',
    ),
    sec('Grafik',
      'Die Abweichungen sind stark überhöht dargestellt (Faktor einstellbar), damit man Schieflage und Versatz sieht. Mit „Korrektur abspielen“ sieht man, wie sich das Bauteil beim Ausrichten bewegt.',
      'Polar: Messwerte rund um den Umfang, Abwicklung: Messwerte über dem Winkel, Achsverlauf: Mittelpunkte der Ebenen über der Höhe mit Best-Fit-Achse.',
    ),
    sec('Formfehler',
      'Was nach dem Ausrichten übrig bleibt (z. B. Unrundheit, Welligkeit), ist Formfehler des Bauteils – den kann man durch Schieben oder Kippen nicht beseitigen.',
    ),
  );
}
