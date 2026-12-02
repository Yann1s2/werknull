# WERKNULL

Ein visuelles Robotiklabor für die Frage, ob eine gelernte Steuerung auf einer zweiten Maschine funktioniert. Rust berechnet die beiden Arme, sammelt Erfahrungen, trainiert das Netz und liefert jeden dargestellten Messwert.

## Nur zusehen

[Ersten Transferversuch öffnen](https://werknull.pages.dev/#pruefstand) und **Dieselbe Steuerung testen** drücken. Der Zeitcursor hält beide Arme und die Messkurven an demselben Tick an. Ein Klick auf ein Gelenk öffnet die Messsonde. Leertaste schaltet die Wiedergabe um, Pfeiltasten bewegen den Cursor um einen Tick, mit Umschalt um zehn.

Der öffentliche Trainingssaal enthält echte Aufzeichnungen vom Apple-M2-Worker. «Datensammlung» zeigt die Aktionen, aus denen das Netz lernt. «Gelernte Policy» spielt das eingefrorene Netz auf einem festen Validierungsziel ab. Öffentliche Hardwareversuche rechnet derselbe Rust-Kern per WebAssembly im eigenen Browser. [Trainingssaal](https://werknull.pages.dev/#training) · [Versuchsbericht](https://werknull.pages.dev/versuchsbericht.html) · [Bildschirmaufnahme, 9,44 s](web/media/transferversuch.mp4)

## Selbst trainieren

Voraussetzungen sind Git, Rustup und eine CPU. Der Workspace fixiert Rust 1.97.1, Cargo.lock die Crate-Versionen. Für den nativen Einstieg genügen die bereits enthaltenen Browserassets. Auf dem M2 dauerte die erste saubere Prüfung der Wissenschaftskomponenten mit vorhandenem Crate-Cache 17,28 s. Das Buildverzeichnis belegte danach rund 89 MiB. [Messbedingungen](web/data/resources.json)

```sh
git clone https://github.com/Yann1s2/werknull.git
cd werknull
./scripts/lab.sh
```

Öffne [den privaten Trainingssaal](http://127.0.0.1:8137/#training). Wähle Lernverfahren, Startgewicht, Maschine, Modellseed und Anzahl Lernrunden. «Beobachten» bremst eine tatsächliche Trainingswelt für die Ansicht. «Schnell rechnen» sammelt mit vollem Durchsatz. «Ansicht anhalten» hält den betrachteten Zeitpunkt fest. «Training stoppen» sichert Modell, Adam, Zufallsgenerator und Verlauf nach der laufenden Runde.

Server und Worker sind getrennte Prozesse. Jobs bleiben nach Schliessen des Browsers in `var/jobs/` erhalten. Ein Link mit der Vorgangs-ID öffnet den Lauf in einem zweiten Tab. Mit Strg-C beendest du die beiden Prozesse, beim nächsten Start setzt der Worker einen unterbrochenen Job am letzten vollständigen Stand fort. Der Docker-Betrieb bietet CPU- und RAM-Grenzen. [Betrieb und Wiederanlauf](docs/operation.md)

## Eigene Hardwarevariante prüfen

Öffne die [Werkbank](https://werknull.pages.dev/#werkbank). Die Voreinstellung prüft 9 gegen 12 Encoderbits auf zwei Kopien von Arm A. Motorlimit, Messverzögerung und Werkzeuglast sind weitere Versuche. «Mit 32 Startzuständen prüfen» verwendet gepaarte Weltseeds ausserhalb der Trainings- und Studiensplits. Die Ergebnistabelle und beide Trajektorien sind exportierbar.

Für eine numerische Prüfung ohne Browser:

```sh
cargo run --locked --release -p werknull-study -- episode web/data/example-encoder.json /tmp/werknull-encoder.json
./scripts/verify-release.sh
```

Im [Versuchsprotokoll](https://werknull.pages.dev/#protokoll) berechnet «Referenz nachrechnen» den SHA-256 der eingefrorenen Gewichte sowie alle 302 Referenzframes erneut. Unter «Eigenes Replay laden» lassen sich exportierte Episoden wieder öffnen. Für die vollständige Wiederholung des Trainings und der Studien: [Experimente und Befehle](docs/experiments.md).

## Ergebnisse

| Modell und Maschine | Gehalten | Ø Endfehler |
| --- | ---: | ---: |
| Trainiertes Netz auf A | 190/192 | 6,92 mm |
| Dasselbe Netz auf B | 0/192 | 75,54 mm |
| Kopie auf B angepasst | 188/192 | 9,73 mm |
| Frisch auf B, gleiches B-Budget | 60/192 | 27,16 mm |

Modellseeds 17, 29 und 43, 32 gepaarte Weltstarts, zwei Auftragsmodi. Der erste Versuch hat Weltseed 81000. A endet 8,07 mm, B 75,69 mm vom Ziel entfernt. Beide haben 700 Optimizer-Updates und denselben Gewichts-/Normalisierungshash. Das auf Validierungsfällen ausgewählte Modell entstand durch Imitationslernen. Die trainierten PPO-Vergleiche und alle Fehlschläge stehen in den Rohdaten.

Ein Zusatzversuch prüft fünf Zielbereiche. Oberhalb der im Training gesehenen Ziele schafft Arm A 64/384 Fälle, links und rechts davon jeweils 384/384. Beide analytischen Regler schaffen alle Fälle. [Studie zum Zielbereich](https://werknull.pages.dev/versuchsbericht.html#zielbereich)

Das Modell steuert zwei Drehgelenke in einer vertikalen Ebene. Der Störversuch prüft die Rückkehr ins Ziel nach einem Impuls. Die Studie umfasst Simulation, zwei Morphologien derselben Familie und einen begrenzten Zielraum. Eine Grammatik übersetzt die sichtbaren Sprachaufträge. [Datenvertrag](web/data/contract.json) · [Laufmanifest](web/data/manifest.json) · [Einzelergebnisse](web/data/results.csv)

## Implementierung

| Bereich | Umsetzung |
| --- | --- |
| `crates/core` | Mehrkörperdynamik, Sensorhistorie, Inferenz, Autodiff, Adam, GAE/PPO, Demonstrationen, Checkpoints und Wasm-Evaluation |
| `crates/study` | Native Trainingsläufe, Selektion, Evaluationen, Replays, Benchmarks und Forschungsbericht |
| `crates/server` | HTTP-Server, begrenzte Jobsteuerung, separater Worker und persistente Zustände |
| `web/` | HTML/CSS, DOM- und Grafikbindungen in JavaScript, lokale Three.js-Ausgabe mit orthografischer 2D-Ersatzansicht |
| `web/data/` | Versionierte Gewichte, vollständige Seeds, Trajektorien, Tabellen, Studienpläne und Laufdaten |

Die numerischen Operationen laufen auf der CPU in Rust mit f64. Der Browser führt denselben Kern in Wasm aus. Three.js zeichnet Pose und Spur über WebGL2. Der lokale Server liefert während des Trainings echte Workerzustände. Der statische Cloudflare-Pages-Host liefert Aufzeichnungen, Quellmodule und den Wasm-Kern. [Abnahmen und Messbedingungen](docs/abnahme.md) · [Quellen](docs/sources.md)
