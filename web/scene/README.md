# Werkbank und Renderer

Der Browser zeigt die Gelenkwinkel jedes Simulationsframes über eine kinematische Hierarchie. Der Ursprung liegt im Schulterzentrum. Die x-Achse zeigt in der Bewegungsebene nach rechts, die y-Achse nach oben. Winkel sind in Radiant, Längen in Metern angegeben. Der Ellbogenwinkel ist relativ zum Oberarm. Der Mittelpunkt zwischen den starren Tastfingern markiert den Werkzeugpunkt.

Die Modelle verwenden die Linklängen aus dem Replay. Bei der Referenzkonfiguration sind das 280/230 mm für A und 320/260 mm für B. Die Befestigungen stellen die Schulter 132 bzw. 147 mm über die optische Platte. Beide Ziele haben schulterrelative Koordinaten. Die Lochreihen und die Randgravur geben der Darstellung einen physischen Massstab.

Die Explosionsansicht zieht die Schulterteile entlang der Gelenkachse auseinander. Lager, Rotorsegmente, statorseitige Wicklungen, Wellengetriebe und Encodermarkierungen dienen als schematische Darstellung. Die Simulation verwendet die publizierten Gelenk-, Sensor- und Aktorparameter. Die Zielklammern zeigen die tatsächliche Zielposition auch bei Verdeckung. In der Kameraoption **Arbeitsraum** lässt sich der vollständige Bewegungsbereich im Schnitt betrachten. Das ist beispielsweise für einen fehlgeschlagenen Lauf interessant, dessen Werkzeug unter die visualisierte Arbeitsplatte fällt.

## Einbindung

Ein Container benötigt eine Höhe. Die folgende Initialisierung verwendet die beiden gespeicherten Referenzläufe.

```js
import { createScene } from './scene/scene.js';

const scene = createScene(document.querySelector('#stage'), {
  mode: 'pair',
  onPick: ({ arm, joint, part }) => inspect(arm, joint, part),
});
const replays = await Promise.all(['a', 'b'].map(async arm => {
  const response = await fetch('./data/' + arm + '.json');
  return response.json();
}));

function draw(tick) {
  const pair = {};
  for (const replay of replays) {
    pair[replay.arm] = {
      q: replay.frames[tick].q_rad,
      target: replay.target_m,
      lengths: replay.link_m,
    };
  }
  scene.setFrame(pair);
  scene.renderNow();
}
draw(0);
```

`setMorphologies({ A: 'A', B: 'A' })` bildet einen Komponententausch auf demselben Armtyp ab. Bei der Auswahl eines Bauteils bleibt `arm` der Slot des betreffenden Experiments. `setTrails(paths, true)` setzt die Vergleichsspur, `setCamera('shoulder', 'B')` fokussiert die zweite Schulter. Die verfügbare horizontale X-Projektion eines Massstabs von 100 mm liefert `scalePixels(100)`. `getPhysicalTip(slot)` liest die Position des tatsächlichen TCP-Knotens aus. `dispose()` entfernt Listener, Canvas und GPU-Ressourcen.

Das gebündelte Three.js 0.181.0 verwendet WebGL 2. Die MIT-Lizenz liegt in `vendor/LICENSE`. Die Addons verwenden lokale Imports. Bei fehlendem WebGL 2 oder Kontextverlust übernimmt eine orthografische Canvas-2D-Zeichnung denselben gegenwärtigen Frame. Die Kamera hat keine autonome Bewegung. Vorderansicht und Arbeitsraum behalten ihre Ausrichtung auch bei Ziehgesten bei. Geometrie- und Zeitänderungen werden beim nächsten Zeichenaufruf wirksam. [Renderer-Dokumentation](https://threejs.org/docs/pages/WebGLRenderer.html) · [Release r181](https://github.com/mrdoob/three.js/releases/tag/r181)

## Browsermessung

Im lokalen oder öffentlichen Labor `/scene/benchmark.html` öffnen und **Messung starten** drücken. Die Seite spielt 151 echte gepaarte Frames pro Durchgang ab. Sie schliesst die ersten 13 Frames aus und exportiert die Einzelwerte. Die vier Durchgänge wechseln in der Reihenfolge Ausgangszustand, optimiert, optimiert, Ausgangszustand. Alle verwenden dieselbe Kamera, Geometrie, Beleuchtung und denselben Checkpoint. Die Ausgangsvariante zeichnet die durch das geschlossene Motorgehäuse verdeckten Innenbauteile zusätzlich.

Auf dem MacBook Air mit M2, 16 GB, macOS 27.2, Chrome for Testing 159 headless und ANGLE Metal lief der Test mit 1260 × 470 Renderpixeln bei DPR 1. Die Messung erfolgte am 2. Dezember 2026 bei gemeinsam genutztem Host. Der Modellhash und sämtliche Zeitabstände stehen in [benchmark-result.json](benchmark-result.json).

| Messgrösse | Ausgangszustand | Optimiert |
| --- | ---: | ---: |
| Zeichenaufrufe im Farbpass | 187 | 127 |
| Dreiecke im Farbpass | 78’422 | 45’574 |
| rAF-Abstand p50 / p95, je 276 Werte | 16,7 / 18,4 ms | 16,6 / 18,3 ms |
| CPU-Zeit für Pose und Render-Submit p50 / p95 | 3,4 / 4,8 ms | 2,8 / 3,8 ms |

Die CPU-Zeit umfasst das Vorbereiten und Absenden der Grafikbefehle. Der rAF-Abstand umfasst auch das Framepacing des Browsers. Beide Varianten lagen nahe dem 60-Hz-Takt.

## Visuelle und funktionale Abnahme

| Before | After | Why |
| --- | --- | --- |
| Blasse mechanische Kanten und kaum sichtbare Plattenränder | Abgestimmte Metallrauheit, seitliche Reflexionsflächen, gerichtetes Licht und weiche Kontaktschatten | Lager, Gehäuse und Montageflächen lassen sich bei ruhender Kamera unterscheiden. |
| Vorderer Plattenrand fast am Bildrand | Kamerarahmen mit Abstand unter A und angepasster Staffelung im Portrait | Montageplatte und Instrumentbeschriftung bleiben im Bild. |
| Schulterteile überlagern sich in der Gesamtansicht | Nahansicht mit axial getrennten Komponenten, Führungslinien und vier fokussierbaren Tasten | Die markierte Komponente lässt sich am Modell erkennen und auswählen. |
| Werkbank verdeckt tiefe Fehlbewegungen | Feste Arbeitsraumansicht über den ganzen erreichbaren Kreis | Ein gemessener TCP bei y = −339 mm bleibt sichtbar. |
| Verdeckte Wicklungen, Magnetträger, Getriebe und Encoder gelangen in die Renderliste | Sichtbarkeit folgt Öffnung und Montagezustand | Geschlossene Motorgehäuse brauchen 60 Zeichenaufrufe weniger pro Farbpass. |

- Alle 151 Frames beider Referenzläufe mit Weltseed 81000 wurden gegen den aus der Darstellung ausgelesenen TCP geprüft. Die grösste Abweichung lag unter 2,23 × 10⁻¹⁶ m.
- Zwölf Folgen aus A/A, B/B, A/B, geöffneter Schulter, Kamerawechsel und neu gesetzter Werkzeugspur hielten den Ressourcenstand stabil. Im wiederhergestellten Zustand meldete der Renderer jedes Mal 138 Geometrien und zehn Texturen. Ein WebGL-Canvas und ein separater 2D-Canvas für Führungslinien blieben verbunden. Eine Spur speichert höchstens 1300 Punkte.
- Nach erzwungenem WebGL-Kontextverlust zeichnete Canvas 2D weitere echte Frames. Nach `dispose()` enthielt der Testcontainer null Canvas-Elemente.
- Die Komponentenbeschriftungen überlappten sich bei 390 CSS-Pixeln und 200 % Root-Schriftgrösse im Test nicht. In Chromium, Playwright-WebKit und Firefox liess sich der Magnet über die Tastatur auswählen. Der Callback meldete Slot A, Schultergelenk 0 und Bauteil `magnet`.
