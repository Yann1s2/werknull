# Arbeitsnachweis

**Start des Baufensters** war der 2. Dezember 2026 um 02:00 Uhr MEZ. Getestet wurde auf einem MacBook Air mit Apple M2, 8 CPU-Kernen und 16 GB gemeinsamem Speicher. Der native Release-Build nutzt Rust 1.97.1 und f64. Die kontoweite Wochenanzeige wird im privaten Übergabenachweis festgehalten.

## Ergebnisse der Übergabeprüfungen

| Abnahme | Durchgeführte Prüfung | Nachweis |
| --- | --- | --- |
| A | Frisches Browserprofil, Referenzquelle, nativer Modellhash, ein Klick zum Wasm-Vergleich | [Browserprüfung](../scripts/browser-acceptance.cjs) |
| B, C | Echte Gradienten, geänderte Gewichte, finiter Adam-Zustand, untrainiert und trainiert am gleichen Ziel | [Lernchronik](../web/data/learning.json), [Einzelversuche](../web/data/results.csv) |
| D | Eingefrorener A-Checkpoint auf B, separate Anpassung und Frischstart mit gepaarten Seeds | [Laufmanifest](../web/data/manifest.json), [Anpassungsbudgets](../web/data/b-budget/summary.json) |
| E | 12/9/7 Bit, gestuftes Encodersignal, Reset zur Serie, 32 echte gepaarte Auswertungen mit JSON-Export | [Hardwareprüfung](../web/workbench.js), [vordefinierter Sweep](../web/data/hardware-sweep.csv) |
| F | Zwei Browsertabs auf demselben Job, Offline-Schaltung, eingefrorener Frame und frischer Zustand nach Reconnect. Mehrfachstart derselben ID reserviert nur einen Job. | [Dienstprüfung](../scripts/service-acceptance.py) |
| G | Kontrolliertes Stoppen, SIGKILL nach gespeichertem Update, Prozessneustart, bitgleiche Gewichte und Optimizerhistorie beim Vergleich mit ununterbrochener Referenz | [Dienstprüfung](../scripts/service-acceptance.py) |
| H | Bekannte Grammatik kombiniert Aktion, Farbe und Zielort. Unbekannter Satz lässt den vorherigen Versuch stehen. | [Browserprüfung](../scripts/browser-acceptance.cjs) |
| I | Alle 302 Referenzframes numerisch nachgerechnet, komplettes Training aus sauberer Quellkopie reproduziert, JSON-Dateien im Browser wieder geladen | [Reproduktion](experiments.md), [Wasm-Parität](../web/data/wasm-parity.json) |
| J | Chromium mit 390, 768 und 1440 Pixeln, grosse Schrift, Tastatur, Quellen, Encoderwechsel, Auswertung und Dateiimport. Grafiksubsystem zusätzlich mit WebKit und Firefox geprüft. | [Renderabnahme](../web/scene/README.md) |
| K | Getrennter Rust-Prozessbetrieb und Linux-Compose mit persistentem Jobvolume, begrenztem Worker und Healthchecks | [Betriebsanleitung](operation.md), [Containerprüfung](../scripts/container-acceptance.py) |
| L | Modellhash, Zähler, Validierungsselektion, Testsplit, CPU-Backend, Präzision und Framezeiten dokumentiert | [CPU-Benchmark](../web/data/benchmark.json), [Browsermessung](../web/scene/benchmark-result.json) |

## Designreview

| Before | After | Why |
| --- | --- | --- |
| Bei schneller Wiedergabe konnte ein vor dem Start erfasster Browserzeitstempel einen negativen Frameindex liefern. | Der Zeitindex wird an beiden Episodengrenzen begrenzt. Kamera, Kurve und Messsonde verwenden denselben Index. | Die erste Bewegung bleibt bei jedem Neustart ein echter Simulationsframe. |
| Am unteren Bildrand blieb wenig Platz zwischen Montageplatte und Transportleiste. Metall und Boden hatten ähnliche Helligkeit. | Die Kamera lässt Platz unter der Platte. Gerichtetes Licht und Kontaktschatten trennen die Bauteile vom Tisch. | Lager, Werkzeug und Grundfläche sind leichter auseinanderzuhalten. |
| Bei grosser Schrift ragten Kurvenauswahl und Gelenkmetadaten rechts aus dem Panel. | Beschriftungen brechen um. Navigation bleibt horizontal bedienbar. | Alle Steuerelemente bleiben bei 390 Pixeln und 150 % Schrift erreichbar. |
| Auf dem schmalen Bildschirm hatte der Spurknopf nach dem Ausblenden seines sichtbaren Texts keinen zugänglichen Namen. | Der Knopf trägt den Namen «Werkzeugspur» und meldet seinen Ein/Aus-Zustand. | Auch Screenreader können die beiden Spuren gezielt umschalten. |
| Nach einem Schulterklick lagen die Zahlen unterhalb der Szene. | Eine schliessbare Messsonde entsteht am Gelenk und bleibt beim Scrubbing synchron. | Das Auge kann am ausgewählten Bauteil bleiben. |
| Verdeckte Innenbauteile wurden bei geschlossener Schulter mitgezeichnet. | Das Gehäuse blendet verdeckte Innengeometrie aus. | 187 → 127 Drawcalls und 78 422 → 45 574 Dreiecke im gleichen Kamerazustand. |

Auf Apple M2 mit Chromium und ANGLE Metal ergaben 276 gemessene Frameabstände bei 1260 × 470 CSS-Pixeln und DPR 1 für die optimierte Szene p50 16,6 ms und p95 18,3 ms. Die eingeschlossene ABBA-Messung dokumentiert die Streuung und getrennte CPU-Submitzeiten. Die Werkzeugspitze der Grafik stimmt an beiden Maschinen bis 2,23 × 10⁻¹⁶ m mit der nativen Vorwärtskinematik überein.

## Geltungsbereich

Die beiden Achsen bewegen sich in einer vertikalen Ebene. Weder Tischkontakt noch Greifen werden physikalisch berechnet. Die Arbeitsraumkamera zeigt auch unter die Tischdarstellung fallende Posen. Ein erfolgreich bewältigter Störversuch belegt das Wiederfinden des Ziels am Episodenende. Während des Stosses sind wesentlich grössere Fehler möglich. Die mechanische Arbeit summiert den modellierten Aktoraufwand in Joule. Für elektrische Batterieenergie wäre ein eigenes Verlustmodell erforderlich.

Die Forschungsberichte unterscheiden Modellseeds, gepaarte Weltstarts und Auftragsmodi. Der Hostnachweis gilt für lokalen Mac- und Linux-Containerbetrieb. Cloudflare Pages liefert die öffentliche Leseansicht aus. Für die FCC-Einordnung wurden die Originalverfügungen geprüft. Die dynamische Übersichtsseite war beim Abruf mit HTTP 403 gesperrt. [Primärquellen und genauer Prüfstand](sources.md)

Der Linux-Worker lief im Docker-Test ohne Zugriff auf das Jobvolume, mit 1 CPU und 192 MiB RAM. Nach SIGKILL bei Runde 2 las sein Ersatz den letzten bestätigten Zustand über TCP. Alle zwölf Runden endeten mit derselben Historie und demselben Gewichthash wie die ununterbrochene Referenz. Nach dem Neuerstellen beider Container waren alle 151 Frames weiterhin abrufbar.

## Rechenmessung und Platz

Das saubere native Wissenschaftsprojekt mit lokal vorhandenem Crate-Cache benötigte 17,28 s für Build, Tests und erneute Studien. Sein Buildverzeichnis belegte danach 91 200 KiB. Die Hauptstudie selbst lief 2,39 s und erreichte 3 817 472 Byte maximale Resident Set Size. Im Release-Benchmark massen wir 394 221 Trainings-Regelschritte/s inklusive PPO-/Adam-Optimierung sowie 5 002 814 reine Regelschritte/s. Eine einzelne Inferenz dauerte im Median 0,364 µs, p95 0,393 µs. [Rohmessungen](../web/data/benchmark.json) · [Speicher und Buildbedingungen](../web/data/resources.json)

Die zusätzliche Aktivierungsansicht berechnet im Rust-Kern die beiden 24er-Schichten jedes eingefrorenen Validierungsrollouts. Ein Regressionstest vergleicht deren Aktionsausgänge an allen 150 Intervallen mit den tatsächlich im Folgeframe protokollierten Sollmomenten.

Im Dienstbenchmark liefen drei gepaarte Modellseeds mit null, einem oder zwei HTTP-Zuschauern. Einzelne Checkpoints und Rollouts wurden nach jeder Runde gespeichert. Bei null Zuschauern erreichte der native schnelle Worker im Median 125 874 PPO-Regelschritte/s. Der Headless-Benchmark ohne Dienstpersistenz erreichte 394 221. Für jede festgelegte Trainingskonfiguration waren die Gewichte bei allen Zuschauerzahlen gleich. Die langsamere zweite Verbindung fragte nur den aktuellen Snapshot ab. Stichprobenlatenzen, HTTP-Nutzdaten, tatsächliche Schrittkosten und beobachteter Prozessspeicher stehen in der [Dienstmessung](../web/data/service-benchmark.json).

Ein separater Stillstandsversuch stellte beide Maschinen auf dieselben 64 neuen Zielpunkte. Alle 192 eingefrorenen B-Fälle verliessen innerhalb von 0,30 s den 20-mm-Radius. Auf A und mit dem angepassten B-Netz blieb die Spitze in allen Fällen darin. Die erste B-Motorantwort unterschritt das statisch erforderliche Moment im Mittel um 0,39 Nm an der Schulter und 0,23 Nm am Ellbogen. [Einzelmessungen](../web/data/equilibrium/episodes.csv)

Chromium, WebKit und Firefox öffneten das lokale MP4, prüften alle 302 Referenzframes und zeigten die 48 rekonstruierten Netzaktivierungen. In jeder Engine wurden die Getriebeansicht, beide Hardwarearme und der Auftrag «Halte über dem gelben Feld» bedient. Der private HTTP-Server unterstützt die von WebKit verwendeten partiellen Byteanforderungen.

Der automatisierte Barrierefreiheitstest mit axe-core 4.14.1 fand in sechs Labor- und Berichtsansichten bei 390 und 1440 Pixeln nach der Korrektur keine Regelverletzung. Nicht automatisch entscheidbare Regeln sind pro Seite im [Prüfprotokoll](evidence/accessibility.json) aufgeführt. Die direkten Tests umfassen zusätzlich Tastatur, Vergrösserung, Scrubbing und Messwerttabellen.

Beim Echtzeittest wurde der Worker nach der ersten gespeicherten Runde beendet und erst nach Ablauf der 15 Minuten neu gestartet. 902,026 Sekunden nach Jobbeginn lag der terminale Status «gestoppt» mit derselben Rundenzahl und lesbarem Modell vor. [Wandzeitnachweis](evidence/wall-limit.json)

Bei 3 von 12 frischen Browser-/Dienststarts des ursprünglichen HTTP-Readers blieben Bildressourcen länger als 13 Sekunden ausstehend. Nach der Korrektur wurden alle 40 Erstaufrufe vollständig geladen. Der Median lag bei 222 ms, das Maximum bei 2023 ms. `node scripts/cold-starts.cjs 12` wiederholt die Prüfung mit neuen privaten Diensten und Browserprofilen. [Einzelmessungen](evidence/first-load.json)

Der Versuchsplan für fünf Zielbereiche wurde vor der Auswertung im Commit b2c09a2 festgehalten. Die 7 040 Bedingungen umfassen drei eingefrorene Modellseeds, ihre bereits angepassten Kopien sowie die analytische Referenz auf A und B. Alle Zielregionen, einschliesslich der schwächsten, stehen im [Versuchsbericht](../web/versuchsbericht.html#zielbereich). Es wurden keine Gewichte anhand dieser Ergebnisse ausgewählt.

Der Steuerungsserver wurde zusätzlich während eines laufenden Netzwerkjobs hart beendet. Derselbe Worker-Container schloss den Auftrag nach dem Serverneustart ab. Sowohl Gewichthash als auch vollständige Optimizerhistorie stimmten mit dem unterbrechungsfreien Zwilling überein. [Linux-Nachweis](evidence/container.json)

## Dauerbetrieb

135 Paare aus absichtlich unterbrochenem und ununterbrochenem Training erreichten paarweise dieselben Endgewichte. Ein früher Versuch traf beim Entfernen einer abgeschlossenen Versuchsmappe auf eine Race Condition. Nach der Archivkorrektur liefen 128 weitere vollständige Paare. Der letzte Worker-Zyklus endete um 08:29 Uhr MEZ.

Ein seit 02:19 Uhr geöffneter Chromium-Tab durchlief 346 Folgen aus Transfer, Hardwarevergleich und Training. Nach dem zehnten Durchlauf blieben die Messungen nach Garbage Collection bei 1 099 DOM-Knoten und 85 Listenern. Der belegte JS-Heap stieg zwischen dieser und der letzten Messung von 8,48 auf 9,41 MB. Jede Folge hatte genau eine Roboter-Zeichenfläche. Dieser Test lief auf der frühen Ansicht, die Schlussversion wurde zusätzlich frisch geöffnet.

Der öffentliche WebKit-Dauertest in der emulierten 390-Pixel-Touchansicht schloss 63 Durchgänge ab. Beim nächsten Lauf lief die Wartezeit auf die gepaarte Auswertung während einer Lücke in den Hostmessungen ab. Die genaue Ursache dieses Abbruchs blieb offen. Die Werkbank verwendet für die 32 Paare jetzt den bereits geladenen Rust/Wasm-Kern. Je vier Paare gibt sie den Bedienereignissen Zeit. Im anschliessenden WebKit-Test bei vollständig getrennter Netzwerkverbindung bestanden 64 aufeinanderfolgende Berechnungen mit 2 048 Seedpaaren, ohne weitere Netzanfrage. [Messprotokoll](evidence/endurance.json)
