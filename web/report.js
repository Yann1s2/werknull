import { $, fmt, esc, icon, spec, title, json, download } from "./ui.js";
import { verifyReference } from "./verify.js";
import { evaluate, defaultHardware } from "./engine.js";
const labels = {
  random: "Zufallspolitik A",
  analytic: "Analytischer Regler A",
  initial: "Untrainiertes Netz A",
  early: "Früher Checkpoint A",
  trained: "Trainiertes Netz A",
  "zero-shot": "Arm B · eingefroren",
  adapted: "Arm B · angepasst",
  "fresh-b": "Arm B · frisch",
  bc: "Imitation A",
  "bc-ppo": "Imitation + PPO A",
  ppo: "PPO A",
  "ppo-matched": "PPO A · gleiches Schrittbudget",
  "analytic-b": "Analytischer Regler B",
  "random-b": "Zufallspolitik B",
};
const assets = [
  ["manifest.json", "Laufmanifest & Seeds"],
  ["results.csv", "Alle Evaluationsfälle (CSV)"],
  ["summary.json", "Ergebnisse je Modellseed"],
  ["late.json", "Gewichte des Referenzmodells"],
  ["initial.json", "Untrainierte Gewichte"],
  ["early.json", "Früher Checkpoint"],
  ["adapted.json", "Auf B angepasste Gewichte"],
  ["fresh-b.json", "Frisch auf B trainierte Gewichte"],
  ["a.json", "Aufzeichnung Arm A"],
  ["b.json", "Aufzeichnung Arm B"],
  ["trajectory.jsonl", "Erfahrungssequenz (JSONL)"],
  ["hardware-pairs.csv", "Gepaarter Encodertest"],
  ["hardware-sweep.csv", "Hardwaregrenzfälle"],
  ["benchmark.json", "CPU-Leistungsmessung"],
  ["service-benchmark.json", "Durchsatz mit Persistenz und Zuschauern"],
  ["wasm-parity.json", "Parität Rust und Wasm"],
  ["learning.json", "Vollständige Lernchronik"],
  ["selection.json", "Auswahl auf Validierungsfällen"],
  ["history/summary.json", "Zeitverzögerter Encoder · Modellvergleich"],
  ["b-budget/plan.json", "Vorabplan · Anpassungsbudget"],
  ["b-budget/summary.json", "Lernkurve auf Arm B"],
  ["b-budget/episodes.csv", "17 920 Budget-Evaluationen"],
  ["interactions/summary.json", "Kombinierte Hardwareparameter"],
  ["impulse-response.csv", "Bewegung während der Störung"],
  ["contract.json", "Einheiten und Simulationsvertrag"],
];
const summarize = (xs) => {
  const n = xs.reduce((n, x) => n + x.n, 0);
  return {
    n,
    ok: xs.reduce((v, x) => v + x.successes, 0),
    mean: xs.reduce((v, x) => v + x.mean_end_error_mm * x.n, 0) / n,
    work: xs.reduce((v, x) => v + x.mean_work_j * x.n, 0) / n,
    sat: xs.reduce((v, x) => v + x.mean_saturation_fraction * x.n, 0) / n,
  };
};
export async function show(ctx) {
  const { state, rev, wire } = ctx,
    r = rev();
  const [rows, benchmark, diag] = await Promise.all(
    ["summary", "benchmark", "diagnostics"].map((n) =>
      json("./data/" + n + ".json"),
    ),
  );
  if (rev() !== r) return;
  const m = state.manifest;
  $("intro").innerHTML = title(
    "Auswertung",
    "Versuchsprotokoll.",
    "Prüfe, welche Fähigkeit das Modell gelernt hat und was beim Wechsel auf Arm B verloren geht.",
    '<a class="solid" href="./versuchsbericht.html">' +
      icon("file") +
      'Forschungsbericht lesen</a><a class="quiet" href="./data/results.csv" download>' +
      icon("download") +
      "Rohdaten herunterladen</a>",
  );
  $("after").innerHTML =
    '<div class="grid2 report-grid"><section class="panel"><div class="panel-head"><h2>' +
    icon("chart") +
    ' Transferstudie</h2></div><div class="fields"><label class="field">Modellseed<select id="filter-seed"><option value="all">Alle drei Trainingsseeds</option>' +
    m.model_seeds.map((x) => "<option>" + x + "</option>").join("") +
    '</select></label><label class="field">Auftragsmodus<select id="filter-task"><option value="all">Beide Auftragsmodi</option><option value="Reach">Erreichen und halten</option><option value="Impulse">Halten mit Störimpuls</option></select></label></div><div id="study-table"></div><details><summary>Baselines und Kandidaten</summary><div id="baselines"></div></details><p>32 verschiedene Weltstarts pro Modellseed. Beide Aufgaben und alle Methoden verwenden gepaarte Starts. Modellseeds ' +
    m.model_seeds.join(", ") +
    ".</p><p>Erfolg verlangt am Episodenende mindestens " +
    fmt(m.success.hold_s, 2) +
    " s innerhalb von " +
    m.success.radius_mm +
    " mm bei einer Werkzeuggeschwindigkeit von höchstens " +
    fmt(m.success.speed_m_s * 1000, 0) +
    ' mm/s. Fehlgeschlagene Episoden bleiben im Nenner. Ihre Zeit bis zum stabilen Ziel ist im CSV leer.</p></section><section class="panel"><div class="panel-head"><h2>' +
    icon("chip") +
    " Modellkarte</h2></div>" +
    spec("Architektur", esc(m.model)) +
    spec("Trainierbare Parameter", m.parameters) +
    spec(
      "Lernverfahren",
      m.winner === "bc" ? "Behavior Cloning" : esc(m.winner),
    ) +
    spec("Optimizerstand", m.optimizer_steps + " Adam-Updates") +
    spec("Regeltakt / Physikschritt", "20 / 5 ms") +
    spec("Backend", "Rust · f64 · CPU") +
    '<p>Zwei angetriebene Drehgelenke in einer vertikalen Ebene. Die Policy sieht quantisierte Gelenkmessungen, Geschwindigkeiten, Ziel und Auftragsmodus. Hardwareparameter sind verborgen.</p><p class="hash">SHA-256 · ' +
    esc(m.model_hash) +
    '</p><a class="btn small" href="./data/late.json" download>' +
    icon("download") +
    'Gewichte laden</a></section></div><section class="panel lab-section"><div class="panel-head"><h2>' +
    icon("focus") +
    " Fehlerfall wiederholen</h2></div><p>Der grösste Endfehler des ausgewählten Modells auf B betrug <strong>" +
    fmt(m.worst_zero_shot.end_error_mm) +
    ' mm</strong>. Öffne denselben Auftrag oder exportiere den untrainierten und den trainierten Lauf für einen eigenen Vergleich.</p><div class="inline"><button id="worst" class="btn">Weltseed ' +
    m.worst_zero_shot.seed +
    ' öffnen</button><button id="export-both" class="btn">' +
    icon("download") +
    'Untrainiert und trainiert exportieren</button></div></section><div class="grid2"><section class="panel"><div class="panel-head"><h2>Reproduktion</h2></div><p>Berechne den Modellhash aus den Gewichten und alle 302 Referenzframes mit dem Rust-Kern deines Browsers neu.</p><button class="btn" id="verify">' +
    icon("check") +
    'Referenz nachrechnen</button><div id="parity" aria-live="polite"></div><p>Im Rust-Workspace lädt dieser Befehl die publizierten Gewichte und prüft die gespeicherte Episode. Gewichte, Normalisierung und Simulationsvertrag sind versioniert.</p><pre class="terminal">./scripts/verify-release.sh</pre><div class="inline"><a class="btn small" href="https://github.com/Yann1s2/werknull" target="_blank" rel="noopener">Rust-Workspace</a><label class="btn small" for="import-replay">' +
    icon("file") +
    'Eigenes Replay laden</label><input id="import-replay" class="sr" type="file" accept=".json,application/json"></div><span id="import-error" role="status"></span></section><section class="panel"><div class="panel-head"><h2>Durchsatz</h2></div>' +
    spec(
      "Reine Physik",
      fmt(benchmark.simulation_env_steps_per_s.p50 / 1e6, 2) +
        " Mio. Regelschritte/s",
    ) +
    spec(
      "PPO inkl. Optimierung",
      fmt(benchmark.training_env_steps_per_s_including_optimizer, 0) +
        " Regelschritte/s",
    ) +
    spec(
      "Batch 1 · p50",
      fmt(benchmark.policy_batch1_us_stack.p50, 3) + " µs",
    ) +
    '<p>Apple M2, ein CPU-Thread, Release-Build. Vier Physikschritte pro Regelschritt. Zwei nacheinander berechnete Rollouts pro PPO-Update.</p><a class="btn small" href="./scene/benchmark.html">Renderleistung selbst messen</a></section></div><details open class="panel lab-section"><summary>Artefakte herunterladen</summary><div class="downloads">' +
    assets
      .map(
        ([path, name]) =>
          '<a href="./data/' +
          path +
          '" download>' +
          icon("download") +
          esc(name) +
          "</a>",
      )
      .join("") +
    "</div></details>";
  wire("verify", async () => {
    const output = await verifyReference(await ctx.model("late"), state.base);
    if (rev() !== r) return;
    $("parity").innerHTML =
      output
        .map(
          (row) =>
            "<p><b>Arm " +
            row.arm +
            " · " +
            (row.passed ? "bestätigt" : "Abweichung") +
            "</b><br>" +
            row.frames +
            " Frames. Grösste Winkeldifferenz " +
            row.max_angle_rad.toExponential(2) +
            " rad, grösste Differenz im Zielabstand " +
            row.max_error_mm.toExponential(2) +
            " mm.</p>",
        )
        .join("") +
      '<p class="hash">SHA-256 · ' +
      output[0].weight_hash +
      '</p><button id="verify-export" class="btn small">Prüfergebnis exportieren</button>';
    $("verify-export").onclick = () =>
      download("werknull-reproduktion.json", {
        schema: "werknull.verification.v1",
        model: m.model_seed,
        seed: m.demo_seed,
        backend: "Rust/Wasm",
        tolerance_angle_rad: 1e-7,
        tolerance_error_mm: 1e-6,
        results: output,
      });
  });
  function table(ids, id) {
    const seed = $("filter-seed").value,
      task = $("filter-task").value,
      filtered = rows.filter(
        (x) =>
          (seed === "all" || x.model_seed === +seed) &&
          (task === "all" || x.task === task),
      );
    $(id).innerHTML =
      '<div class="tablewrap"><table><thead><tr><th>Versuch</th><th>Gehalten</th><th>Endfehler Ø</th><th>Arbeit Ø</th></tr></thead><tbody>' +
      ids
        .map((k) => {
          const s = summarize(filtered.filter((x) => x.mode === k));
          return (
            "<tr><th>" +
            labels[k] +
            '</th><td class="num">' +
            s.ok +
            "/" +
            s.n +
            '</td><td class="num">' +
            fmt(s.mean) +
            ' mm</td><td class="num">' +
            fmt(s.work, 2) +
            " J</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div>";
  }
  function tables() {
    table(
      ["initial", "trained", "zero-shot", "adapted", "fresh-b"],
      "study-table",
    );
    table(
      [
        "random",
        "analytic",
        "early",
        "bc",
        "bc-ppo",
        "ppo",
        "ppo-matched",
        "random-b",
        "analytic-b",
      ],
      "baselines",
    );
  }
  $("filter-seed").onchange = tables;
  $("filter-task").onchange = tables;
  tables();
  $("worst").onclick = () => {
    state.model = "late";
    state.seed = m.worst_zero_shot.seed;
    state.task = m.worst_zero_shot.task;
    state.target = null;
    state.color = null;
    ctx.changeRoute("pruefstand");
  };
  wire("export-both", async () => {
    const models = await Promise.all(
      ["initial", "late"].map((k) => ctx.model(k)),
    );
    const replays = await Promise.all(
      models.map((model) =>
        evaluate(
          model,
          "A",
          defaultHardware,
          state.seed,
          state.task,
          state.target,
        ),
      ),
    );
    download("werknull-lernvergleich-" + state.seed + ".json", {
      schema: "werknull.comparison.v1",
      checkpoints: ["initial", "late"],
      weights: models,
      replays,
    });
  });
  $("import-replay").onchange = async (e) => {
    try {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 5e6) throw Error("Maximale Dateigrösse 5 MB.");
      const saved = JSON.parse(await file.text()),
        ds = saved.replays || [saved],
        pair = (x) =>
          Array.isArray(x) && x.length === 2 && x.every(Number.isFinite);
      if (
        !Array.isArray(ds) ||
        !ds.length ||
        ds.length > 2 ||
        !ds.every(
          (d) =>
            d.schema === m.schema &&
            ["A", "B"].includes(d.arm) &&
            Number.isFinite(d.dt_s) &&
            d.dt_s > 0 &&
            pair(d.target_m) &&
            pair(d.link_m) &&
            Array.isArray(d.frames) &&
            d.frames.length > 0 &&
            d.frames.length <= 2000 &&
            d.frames.every(
              (f, i) =>
                f.tick === i &&
                Number.isFinite(f.t_s) &&
                Number.isFinite(f.error_mm) &&
                [
                  f.q_rad,
                  f.dq_rad_s,
                  f.tip_m,
                  f.encoder_rad,
                  f.delivered_nm,
                  f.requested_nm,
                ].every(pair),
            ),
        )
      )
        throw Error("Die Datei enthält kein gültiges WERKNULL-Replay.");
      if (
        ds.length === 2 &&
        (ds[0].frames.length !== ds[1].frames.length ||
          ds[0].dt_s !== ds[1].dt_s)
      )
        throw Error(
          "Zeitbasis und Episodenlänge müssen für synchrones Scrubbing übereinstimmen.",
        );
      if (rev() !== r) return;
      ctx.v.load(ds, {
        source: "Aufzeichnung",
        origin: "Lokale Datei · " + file.name,
        labels: ds.map((d, i) => [
          i ? "V" : "R",
          "Arm " + d.arm,
          "Dateiimport",
        ]),
      });
      $("instrument").scrollIntoView({ block: "start" });
      $("import-error").textContent = file.name + " geladen.";
    } catch (err) {
      $("import-error").textContent = err.message;
    }
  };
}
