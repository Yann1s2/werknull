# Die Experimente reproduzieren

Der [öffentliche Versuchsbericht](../web/versuchsbericht.html) enthält Rohzahlen, Baselines und die Modellgrenzen. Der [Datenvertrag](../web/data/contract.json) beschreibt Einheiten, Winkel, Gelenkdynamik, Beobachtungen, Aktionen, Erfolgskriterium, Timing und Gewichtshash. Das [Laufmanifest](../web/data/manifest.json) benennt die freigegebene Auswahl und die Splits. Alle Befehle laufen ab Projektwurzel.

## Eine Episode

```sh
cargo run --locked --release -p werknull-study -- episode web/data/example-a.json /tmp/werknull-a.json
cargo run --locked --release -p werknull-study -- episode web/data/example-b.json /tmp/werknull-b.json
cargo run --locked --release -p werknull-study -- episode web/data/example-encoder.json /tmp/werknull-encoder.json
```

Für eigene Varianten kopiert man eine Konfiguration aus `web/data`, setzt den Pfad der Gewichte relativ zur Konfigurationsdatei und verändert einzelne Hardwareparameter. `target` kann ein Paar in Metern innerhalb des gemeinsamen Arbeitsbereichs sein. Bei `null` legt der Weltseed das Ziel fest. Ein gespeichertes Modell läuft mit dem Befehl `replay MODEL A|B SEED Reach|Impulse AUSGABE.json` auch unabhängig von einer Konfigurationsdatei.

## Alle Studien

```sh
scripts/reproduce-study.sh
```

Das Skript erstellt ein temporäres Ergebnisverzeichnis, führt die Rust-Tests aus und trainiert die Hauptstudie neu. Anschliessend reproduziert es die Lernchronik, die Hardwarestudien, die Historienmodelle und die B-Budgetreihe. Zum Schluss vergleicht es die deterministischen Ergebnisdateien byteweise mit den veröffentlichten Referenzen. Ein optionales Verzeichnisargument bestimmt den Ausgabeort. Die CPU-Zeiten werden bei jedem Durchlauf neu gemessen.

Die bitgenaue Referenz gilt für Rust 1.97.1 auf aarch64-apple-darwin mit demselben Release-Backend. Libm, Compiler und Prozessor können auf anderen Plattformen Rundungen verändern. Zum Vergleich der Wiedergabe verwenden wir 10⁻⁶ mm absolute Toleranz beim Werkzeugfehler und 10⁻⁷ rad pro Gelenkwinkel. Der erste native Build benötigt die in Cargo.lock fixierten Crates.

| Aufruf des Release-Binaries | Eingaben und Ausgabe |
| --- | --- |
| `study VERZEICHNIS` | A-PPO, Imitation, Imitation mit PPO, unveränderter Transfer, Anpassung und budgetgleicher B-Frischstart |
| `chronicle VERZEICHNIS` | Beobachtete Lernstufen, eingefrorene Evaluationen und vollständige frühe/späte Trainerzustände. Prüft Gleichheit mit dem veröffentlichten Sieger |
| `diagnose VERZEICHNIS` | Einzeländerungen an Motor, Encoder und Werkzeuglast, schlechtester Transferfall und analytische Referenz |
| `interactions VERZEICHNIS` | Gekreuzte Hardwareparameter und Impulsantwort |
| `target-domain VERZEICHNIS` | 64 gepaarte, neue Weltstarts je Zielbereich, fünf Bereiche, beide Aufträge, drei Modellseeds und zwei analytische Referenzen. |
| `equilibrium VERZEICHNIS` | Beide Arme starten exakt im Ziel. Vergleicht erstes geliefertes Drehmoment mit dem statisch erforderlichen Moment und misst die anschliessende Drift über 0,30 s. |
| `history VERZEICHNIS/history` | Kausale Attention und gestapelte MLP-Eingaben mit identischen Daten und Updatebudgets |
| `budget VERZEICHNIS/b-budget` | Fünf Modellseeds, sieben B-Demobudgets, zwei gleich behandelte PPO-Forks, 64 neue Weltstarts |
| `bench VERZEICHNIS` | Headless-Messung von Dynamik, Inferenz und PPO samt Optimierung |

Das Binary entsteht durch `cargo build --locked --release -p werknull-study` und liegt standardmässig in `target/release/werknull-study`. `study` erzeugt die Eingabedaten für `chronicle`, `diagnose`, `interactions` und `bench`. Die Entwicklungs- und Testwelten liegen in getrennten Seedbereichen. Jeder tatsächlich verwendete Trainingsweltseed steht in den CSV-Dateien unter `seeds/MODELLSEED/*-worlds.csv`. `bc-ppo-worlds.csv` enthält zuerst die 700 BC-Rollouts der freigegebenen Policy und danach den separat bewerteten PPO-Fork. Im B-Budgetversuch stehen alle gezogenen Welten in `b-budget/worlds.csv`.

## Optimizer exakt fortsetzen

```sh
cargo run --locked --release -p werknull-study -- resume web/data/learning/trainer-100.json bc 600 /tmp/werknull-resumed.json
cmp /tmp/werknull-resumed.json web/data/learning/trainer-700.json
```

Der vollständige Trainerzustand umfasst Gewichte, beide Adam-Momente, lokale und geerbte Schrittzähler, RNG und Curriculumfortschritt. Der Vergleich prüft alle Felder. `late.json` allein enthält die in der Evaluation verwendeten Gewichte und den Normalisierungsvertrag. Eine B-Kopie aus diesem Modell erhält frische Adam-Momente und eine neue Zufallsfolge für das Anpassungsexperiment.

## Wasm prüfen

```sh
scripts/build-wasm.sh
node scripts/verify-wasm.mjs
```

Das optionale Buildskript kompiliert denselben Rust-Kern für wasm32-unknown-unknown. Das ausgelieferte Browser-Binary ist bereits enthalten. Die Prüfung lädt es in V8, vergleicht sämtliche Gelenkwinkel und Werkzeugfehler beider Referenzreplays mit dem nativen Export, prüft den eingefrorenen Parameterhash und testet zurückgewiesene Hardwareparameter. JavaScript übernimmt die Anbindung des Rust-Kerns an den Browser. [Rust-Zieldokumentation](https://doc.rust-lang.org/rustc/platform-support/wasm32-unknown-unknown.html) · [serde_json](https://docs.rs/serde_json/1.0.154/serde_json/) · [PPO](https://arxiv.org/abs/1707.06347) · [Mehrkörperdynamik](https://underactuated.mit.edu/multibody.html)
