# Betrieb

## Ein Host, zwei Prozesse

`scripts/lab.sh` baut das Release-Binary und startet die Rollen `serve` und `worker`. Im nativen Standard öffnen beide dasselbe persistente Jobverzeichnis. Die Compose-Variante verbindet sie über einen privaten TCP-Kanal. Browser greifen über HTTP auf den Server zu. Der Server liest jeweils den letzten vollständigen Snapshot, unabhängig von der Zahl der Zuschauer. Die Resultate eines Jobs sind auch nach dem Ende des Datenstroms abrufbar.

Der native Standard ist `127.0.0.1:8137`. `WERKNULL_PORT`, `WERKNULL_STORE` und `WERKNULL_WEB` ändern Port, Jobverzeichnis und Assetwurzel. Im nativen Dateibetrieb benötigen beide Rollen denselben Speicher. Im Netzwerkbetrieb verwaltet der Server allein das dauerhafte Jobvolume. Der Server akzeptiert private API-Aufrufe über localhost oder 127.0.0.1. Nur eine Server- und eine Workerinstanz können ihr jeweiliges Dateilock halten.

## Linux-Container

Benötigt werden ein vorhandener Linux-Host mit Docker Engine, Compose v2 und persistentem Speicher für das Volume `jobs`. Der Port wird auf der Loopback-Schnittstelle des Hosts veröffentlicht. Ein Cloud-Start setzt einen bereits finanzierten oder nachweislich kostenfreien Host mit diesen Fähigkeiten voraus.

```sh
docker compose up -d --build
docker compose ps
curl http://127.0.0.1:8137/health
docker compose logs --tail 50 worker
docker compose stop
docker compose start
```

Für einen bestehenden entfernten Host öffnest du lokal einen SSH-Portforward. Als Ziel setzt du deinen eigenen SSH-Benutzer und Host ein.

```sh
ssh -N -L 8137:127.0.0.1:8137 benutzer@host
```

Der Browser verwendet anschliessend denselben privaten Link wie auf dem lokalen Rechner. SSH authentifiziert den Betreiber. Ein zusätzlicher Trainingszugangstoken im Browser wird nicht benötigt. Die öffentliche Website enthält keinen Schreibendpoint und keine Serverzugangsdaten.

| Grenze | Wert |
| --- | --- |
| Aktive Worker und gleichzeitig trainierende Jobs | 1 |
| Wartende, aktive und abgeschlossene Jobs zusammen | 24 |
| Lernrunden pro Job | 1–120 |
| Umgebungsschritte pro Runde | 150 BC oder 300 PPO · vier Physikschritte je Regeltakt |
| Maximale Jobdauer | 15 min Echtzeit ab dem ersten Workerstart, Kontrolle an Rundengrenzen |
| Wiederanlauf | Höchstens drei Wiederanläufe je Job |
| Container-CPU und RAM | Worker 1 CPU / 192 MiB, Server 0,5 CPU / 96 MiB |
| Gespeicherte Laufdaten | Ein letzter Rollout mit 151 Frames, ein Modell, ein Resume-Checkpoint und höchstens 120 Messpunkte je Job |
| Telemetrie | Einzelner ersetzbarer Snapshot, Beobachter fragt mit rund 9 Hz ab |

`POST /api/jobs` benötigt eine Vorgangs-ID und eine typisierte Konfiguration. Dieselbe Konfiguration mit derselben ID liefert den vorhandenen Job. Eine abweichende Konfiguration unter derselben ID führt zu HTTP 409. Bei voller Ablage bleiben bestehende Jobs abrufbar. Die Archivierung abgeschlossener Jobs ist unten beschrieben.

Die Zustände heissen wartend, läuft, stoppt, gestoppt, fertig und fehlgeschlagen. Das Stoppsignal bleibt auf der Platte. Der Worker beendet die laufende Runde, schreibt den checkpointbaren Zustand und den terminalen Status. Unterbrochene Dateischreibvorgänge verwenden temporäre Dateien und atomare Umbenennung auf demselben Volume. Ein abgebrochener Prozess darf die letzte unvollständige Runde erneut ausführen. Der Neustart wiederholt den RNG- und Optimizerpfad ab dem letzten gesicherten Rundenende. Ein absichtlich abgezweigtes Training mit Kopie lädt die Modellgewichte und startet frische Adam-Momente sowie den angegebenen Seed.

Die Prozesswiederherstellung wurde bei vorhandenem lokalen Volume geprüft. Physischer Datenträgerverlust und Stromausfall mit Verlust noch nicht synchronisierter Betriebssystempuffer liegen ausserhalb dieses Nachweises.

## Netzwerkworker

Docker Compose betreibt Server und Worker in getrennten Linux-Containern. Nur der Server hat Zugriff auf das dauerhafte Jobvolume. Der Worker besitzt 16 MiB temporären Speicher und sendet echte Frames, vollständige Checkpoints und terminale Statusmeldungen über den privaten Port 8138 des Servers. Der Server erzeugt einen zufälligen Dienstschlüssel im gesonderten Volume `link`. Der Worker erhält diesen Schlüssel schreibgeschützt. Für Browser ist dieser Port nicht veröffentlicht. Ein aktiver Worker hält eine acht Sekunden erneuerbare Laufberechtigung. Nach Ablauf verfallen alte Schreibrechte. Der nächste Worker kann vom letzten bestätigten Checkpoint fortsetzen.

Für zwei vorhandene Maschinen lässt sich der Port mit SSH weiterleiten. Der Serverprozess benötigt `WERKNULL_RPC_LISTEN=127.0.0.1:8138` und einen geschützten `WERKNULL_TOKEN_FILE`-Pfad. Auf dem Workerhost stellt ein SSH-Forward den Serverport unter 127.0.0.1:8138 bereit. Kopiere die serverseitig erzeugte Schlüsseldatei über denselben authentifizierten Adminzugang mit Dateirechten 0600 auf den Workerhost. Starte dort `werknull-server network-worker` mit `WERKNULL_CONTROL_ADDR=127.0.0.1:8138`, `WERKNULL_TOKEN_FILE` und einem eigenen `WERKNULL_STORE` für temporäre Arbeitsdaten. Die überprüfte Bereitstellung verwendet zwei Container auf einem Host.

## Öffentliche Vorschau

Die Cloudflare-Pages-Site dient statische Dateien aus `web/` aus. Rust-Training lief auf dem lokalen M2 sowie bei der Betriebsabnahme in einem Linux-Container. Für die Veröffentlichung wurden keine kostenpflichtigen Trainingsdienste aktiviert. Cloudflare Containers rechnet aktive CPU-, Speicher- und Plattennutzung ab. [Cloudflare Containers](https://developers.cloudflare.com/containers/platform/pricing/) · [Pages-Limits](https://developers.cloudflare.com/pages/platform/limits/)

## Betriebsprüfungen wiederholen

```sh
cargo build --locked --release -p werknull-server
python3 scripts/service-acceptance.py
```

Die Prüfung verwendet zwei echte Prozesse, Port 8143 und ein temporäres Volume. Sie prüft unter anderem konkurrierende Startwiederholungen, Warteschlange, echten Workerabsturz, bitgleiche Fortsetzung, Abbruch, Fehlerpfad und den vollen Speicher. `WERKNULL_TEST_PORT` überschreibt den Port.

Für die reproduzierbare Netzwerkabnahme erstellt der folgende Befehl ein eigenes Compose-Projekt mit neuen Volumes. Er beendet ausschliesslich seine eigenen Container und entfernt nach Abschluss die zugehörigen Testvolumes.

```sh
python3 scripts/container-acceptance.py
```

Für den Drei-Engine-Test installiere die Browser mit `npx playwright install chromium firefox webkit` und starte `node scripts/engine-acceptance.cjs`. Er prüft unter anderem Modellparität, Aktivierungen, mechanische Komponenten und Videometadaten.

Die optionalen Browsertreiber werden mit `npm ci` und `npx playwright install chromium` eingerichtet. `npm run test:browser` prüft die drei Bildschirmbreiten auf einem laufenden Labor. `npm run test:live` startet zwei begrenzte Jobs, prüft zwei Zuschauer und einen echten Netzwerkunterbruch. Für wiederholte Abnahmen empfiehlt sich ein eigener Jobordner. `WERKNULL_URL` bestimmt die Laboradresse. `node scripts/viewer-endurance.cjs MINUTEN` prüft die Browseransicht wiederholt im selben Tab und protokolliert Canvaszahl, DOM, Listener und Heap.

## Abgeschlossene Versuche archivieren

Im nativen Betrieb lässt sich ein fertig geschriebener Job während des Betriebs aus der Liste nehmen. Verschiebe sein gesamtes Verzeichnis in einem Schritt in einen Archivordner auf demselben Dateisystem. Verwende dafür einen Job mit dem Endzustand `fertig`, `gestoppt` oder `fehlgeschlagen`. Gewichte, Historie und Replay bleiben im verschobenen Verzeichnis erhalten. Für eine Wiederherstellung den ganzen Ordner bei freier Kapazität unter seiner ursprünglichen ID zurückverschieben. Beim Kopieren eines gesamten Container-Volumes beide Dienste mit `docker compose stop` anhalten und nach dem Sichern mit `docker compose start` fortsetzen.

Die private HTTP-Bibliothek ist als tiny_http 0.12.0 unter `vendor/tiny_http` enthalten. Beim gleichzeitigen Laden von Skripten, Schriften und Bildern konnte die Originalversion mehrere Verbindungen demselben noch ruhenden Lesethread zuweisen. Die lokale Anpassung in `src/util/task_pool.rs` berücksichtigt bereits wartende Verbindungen bei der Vergabe eines Lesethreads. Das Build verwendet den im Workspace fixierten Pfad. Die ursprünglichen MIT- und Apache-Lizenzen liegen bei. [Originalprojekt](https://github.com/tiny-http/tiny-http) · [Version 0.12.0](https://docs.rs/tiny_http/0.12.0/tiny_http/)
