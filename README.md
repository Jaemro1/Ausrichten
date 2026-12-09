# Ausrichten – Rundlauf & Planlauf

Werkstatt-App zum Ausrichten von Bauteilen auf dem Drehtisch von Vertikaldrehmaschinen.
Messuhrwerte eingeben → Best Fit berechnen → klare Anweisung: **wo schieben, wie viel unterlegen**.

## Benutzen

**`dist/index.html`** ist die fertige App, eine einzige Datei ohne Internet-Abhängigkeit.
Einfach auf Tablet/PC kopieren und im Browser öffnen (Chrome, Edge, Safari, Firefox).

## Funktionen

- **Rundlauf**: 1 bis 15 Messebenen (z. B. Rohr), Außen- oder Innenmessung, 3–24 Messpunkte oder freie Winkel
  - Best Fit über *Schieben + Kippen*, *nur Schieben* oder *nur Kippen*
  - Kriterium *Gauß* (kleinste Quadrate) oder *Minimax* (kleinster maximaler Rundlauf)
  - Gewichtung je Ebene, erwarteter Rundlauf nach Korrektur, Formfehler-Anteil
- **Planlauf**: 1 bis 10 Messkreise (auch auf unterschiedlichen Höhen, Messuhr von oben/unten), Best-Fit-Ebene
- **Rund- & Planlauf kombiniert**: Rundlauf-Ebenen und Planlauf-Messkreise am selben Bauteil, gemeinsamer Best Fit
  (Kippen wirkt auf beides, Schieben nur auf den Rundlauf), Priorität Rundlauf / ausgewogen / Planlauf,
  Anzeige der Rechtwinkligkeit Planfläche ↔ Achse (Bauteilfehler, nicht ausrichtbar)
- **Rohr ausrichten**: variable Messtabelle Z × Winkel wie auf dem Zettel (Z 0 oben, in Z− abfahren, beliebige Z-Abstände,
  3–12 Punkte pro Runde oder freie Winkel), Voreinstellungen Z oben / Bauteilhöhe / Ø / innen-außen, Zeilen im Raster erzeugen,
  Ausreißer ausblenden, Auswertung wie Rundlauf (Schieben mit Backen, Kippen über 3 oder 4 Auflagen), Geradheit (Rest).
- **Schieben mit 4 Backen**: Standard 0°/90°/180°/270°, einstellbar (45°/135°/… oder freier Startwinkel).
  Der Schiebeweg wird auf die zwei passenden Backen aufgeteilt (gegenüberliegende Backe lösen, Backe zustellen),
  mit Messuhr-Sollwert je Backe – in Anweisung, Polardiagramm und 3D.
- **Messpunkte ausblenden**: einzelne Punkte (z. B. Bohrung getroffen) per Antippen des Winkels oder des Punkts
  im Polardiagramm / in der Abwicklung aus der Rechnung nehmen und wieder aufnehmen – in Rundlauf, Planlauf und kombiniert.
  Grau markiert in Eingabe, Diagrammen und 3D; mindestens 3 aktive Punkte je Ebene/Messkreis.
- **Auflagepunkte**: 3/4/6/8 Punkte, „2 verstellbar + 1/2 fest“ oder frei; *nur unterlegen* oder *± Stellschraube*,
  optional Umdrehungen bei bekannter Gewindesteigung. Zusätzlich ein eigenständiger Auflagepunkte-Rechner.
- **Eingabe für Werker**: Messwerte rund angeordnet wie auf dem Bauteil, Einheit mm / 1/100 mm / µm,
  große Bildschirmtastatur (Komma, ±, Schritt, „Weiter“), Enter springt zum nächsten Feld, leere Felder erlaubt.
- **Bedienung mit Feder-Physik**: Bildschirmtastatur als Bottom-Sheet zum Wegziehen (folgt dem Finger, Gummiband,
  Schwung entscheidet), unterbrechbare Feder-Animationen für Tastatur, Meldungen und Dialoge, sofortiges Drück-Feedback,
  Tastenwiederholung für ⌫/±Schritt; berücksichtigt „Bewegung reduzieren“ (prefers-reduced-motion).
- **Grafik**: 3D-Ansicht (Drehtisch, Bauteil, Best-Fit-Achse/-Ebene, Unterlagen) mit einstellbarer Überhöhung
  und animierter Korrektur; Polardiagramm, Abwicklung, Achsverlauf (Seitenansichten + Achsspur), Planlauf-Schnitt.
- Protokolle speichern / exportieren / importieren, PDF-Export (Ausrichtprotokoll mit Anweisung, Tabellen, 3D und Diagrammen), Toleranz-Ampel, Einstellungen (Winkelrichtung, 0°-Lage).

## Konventionen

- Winkel: **0° rechts (3 Uhr), positiv gegen den Uhrzeigersinn (C+)** – 90° oben, 180° links, 270° unten (in den Einstellungen änderbar).
- Winkel = Markierung am Bauteil, die gerade an der Messuhr steht. Taster eingedrückt = Plus.
- Höhe z ab Auflagefläche des Bauteils.
- Schieben: mit den Backen, wie in der Anweisung aufgeteilt. Kippen: Seite anheben, zu der sich das Bauteil neigt.

## Entwicklung

```bash
npm install
npm test          # Rechenkern-Tests
npm run build     # -> dist/index.html
npm run dev       # http://localhost:8080 mit automatischem Neubau
```

Aufbau: `src/js/core` (Mathematik, ohne DOM, getestet), `src/js/ui` (Eingabe-Komponenten),
`src/js/views` (Seiten), `src/js/viz` (SVG-Diagramme, Three.js-3D).
