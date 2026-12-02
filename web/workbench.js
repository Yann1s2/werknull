import { $, fmt, icon, spec, title, esc, download } from "./ui.js";
import { evaluate, evaluateMetrics, defaultHardware } from "./engine.js";
import { chartPanel, inspectorPanel } from "./analysis.js";
const parts = {
  encoder: {
    name: "Encoder",
    key: "encoder_bits",
    label: "Auflösung",
    unit: "Bit",
    min: 2,
    max: 20,
    step: 1,
    value: 9,
    description:
      "Wie verändert ein gröberer Encoder die Rückmeldung an die Steuerung?",
  },
  delay: {
    name: "Sensorverzögerung",
    key: "delay_ms",
    label: "Messverzögerung",
    unit: "ms",
    min: 0,
    max: 300,
    step: 5,
    value: 80,
    description:
      "Wie reagiert die Steuerung, wenn sie ältere Gelenkwinkel erhält?",
  },
  motor: {
    name: "Motor",
    key: "torque_nm",
    label: "Schulterlimit",
    unit: "Nm",
    min: 0,
    max: 16,
    step: 0.25,
    value: 3,
    description: "Wie viel Drehmoment braucht die gelernte Bewegung?",
  },
  payload: {
    name: "Werkzeuglast",
    key: "payload_kg",
    label: "Zusatzlast",
    unit: "kg",
    min: 0,
    max: 2,
    step: 0.025,
    value: 0.25,
    description:
      "Kann dieselbe Steuerung zusätzliche Masse an der Werkzeugspitze ausgleichen?",
  },
};
const dataKey = "werknull.experiments.v1";
function saved() {
  try {
    return JSON.parse(localStorage.getItem(dataKey) || "[]");
  } catch {
    return [];
  }
}
function remember(record) {
  try {
    localStorage.setItem(
      dataKey,
      JSON.stringify([record, ...saved()].slice(0, 12)),
    );
  } catch {}
}
function relative(result) {
  return result.success ? "gehalten" : "verfehlt";
}
export async function show(ctx) {
  const { state, v, charts, wire, rev } = ctx,
    version = rev(),
    model = await ctx.model();
  if (rev() !== version) return;
  const part = parts[state.experiment] || parts.encoder;
  let hw = {
    ...defaultHardware,
    [part.key]: state.hardwareChoices?.[state.experiment] ?? part.value,
  };
  let a,
    b,
    previous = [],
    generation = 0;
  ctx.clean(() => {
    generation++;
  });
  $("intro").innerHTML = title(
    "Hardwareversuch",
    "Werkbank.",
    "Ändere eine Komponente. Vergleiche beide Bewegungen mit demselben Checkpoint und Weltseed.",
    '<button class="solid" id="apply">' +
      icon("play") +
      'Variante prüfen</button><button class="quiet" id="reset">' +
      icon("rewind") +
      "Zur Baseline</button>",
  );
  $("after").innerHTML =
    '<div class="grid2"><section class="panel"><div class="panel-head"><h2>' +
    icon("wrench") +
    ' Komponente tauschen</h2><span class="micro">1 Faktor</span></div><div class="fields"><label class="field">Bauteil<select id="part">' +
    Object.entries(parts)
      .map(([k, p]) => '<option value="' + k + '">' + p.name + "</option>")
      .join("") +
    '</select></label><label class="field">Beide Maschinen<select id="hardware-arm"><option value="A">Arm A · kompakt</option><option value="B">Arm B · lang</option></select></label></div><p>' +
    part.description +
    '</p><label class="field">' +
    part.label +
    " (" +
    part.unit +
    ')<span class="knob-row"><input aria-label="' +
    part.label +
    ' als Regler" id="hw-range" type="range" min="' +
    part.min +
    '" max="' +
    part.max +
    '" step="' +
    part.step +
    '"><input id="hw-num" aria-label="' +
    part.label +
    ' als Zahl" type="number" min="' +
    part.min +
    '" max="' +
    part.max +
    '" step="' +
    part.step +
    '"></span></label><div class="inline"><button class="btn small" id="apply-below">Änderung prüfen</button><label class="check"><input type="checkbox" id="ghost">Vorige Spur einblenden</label></div><details><summary>Herkunftsmetadaten</summary><label class="field">Beispielland<select id="country"><option>Schweiz</option><option>Japan</option><option>China</option><option>Deutschland</option></select></label><p>Das Herkunftsland wird im Protokoll erfasst. Die Physik verwendet die technischen Parameter.</p></details></section><section class="panel"><div class="panel-head"><h2>' +
    icon("compare") +
    ' Paarvergleich</h2></div><div id="pair-spec"></div><button id="export-pair" class="btn small mt">' +
    icon("download") +
    'Versuch exportieren</button></section></div><div class="grid2">' +
    chartPanel() +
    inspectorPanel() +
    '</div><section class="panel lab-section"><div class="panel-head"><h2>Gepaarte Startzustände</h2></div><p>Prüfe beide Konfigurationen an denselben 32 neuen Weltseeds. Jeder Fehlversuch zählt mit.</p><button id="batch" class="btn">' +
    icon("grid") +
    'Mit 32 Startzuständen prüfen</button><div id="batch-out" aria-live="polite"></div></section><details class="panel lab-section"><summary>Gespeicherte Hardwareversuche dieses Browsers</summary><div id="saved-list"></div></details>';
  $("part").value = state.experiment;
  $("hardware-arm").value = state.hardwareArm;
  $("country").value = state.origin;
  const setKnob = (val) => {
    $("hw-range").value = val;
    $("hw-num").value = val;
    $("hw-range").style.setProperty(
      "--progress",
      (100 * (val - part.min)) / (part.max - part.min) + "%",
    );
  };
  setKnob(hw[part.key]);
  $("part").onchange = (e) => {
    state.experiment = e.target.value;
    ctx.changeRoute("werkbank");
  };
  $("hardware-arm").onchange = (e) => {
    state.hardwareArm = e.target.value;
    ctx.changeRoute("werkbank");
  };
  $("hw-range").oninput = (e) => setKnob(+e.target.value);
  $("hw-num").oninput = (e) => {
    if (e.target.value && e.target.checkValidity()) {
      $("hw-range").value = e.target.value;
      $("hw-range").style.setProperty(
        "--progress",
        (100 * (+e.target.value - part.min)) / (part.max - part.min) + "%",
      );
    }
  };
  $("country").onchange = (e) => {
    state.origin = e.target.value;
    display();
  };
  $("ghost").onchange = (e) => v.setGhost(e.target.checked);
  function config() {
    return {
      schema: "werknull.experiment.v1",
      arm: state.hardwareArm,
      task: state.task,
      target: state.target,
      seed: state.seed,
      model: state.model,
      model_hash: a.model_hash,
      optimizer_steps: a.optimizer_steps,
      baseline: { ...defaultHardware },
      variant: { ...hw },
      origin: state.origin,
      parameter: part.key,
    };
  }
  function display() {
    if (!a || !b) return;
    $("pair-spec").innerHTML =
      spec(
        part.label + " · Referenz / Variante",
        fmt(defaultHardware[part.key], part.step >= 1 ? 0 : 2) +
          " / " +
          fmt(hw[part.key], part.step >= 1 ? 0 : 2) +
          " " +
          part.unit,
      ) +
      spec(
        "Encoder · Auflösung / Alter",
        hw.encoder_bits + " Bit / " + hw.delay_ms + " ms",
      ) +
      spec(
        "Änderung gegenüber Serie",
        fmt(hw[part.key] - defaultHardware[part.key], part.step >= 1 ? 0 : 2) +
          " " +
          part.unit,
      ) +
      spec("Seed · Modellhash", a.seed + " · " + a.model_hash.slice(0, 10)) +
      spec(
        "Endfehler · Referenz / Variante",
        fmt(a.metrics.end_error_mm, 2) +
          " / " +
          fmt(b.metrics.end_error_mm, 2) +
          " mm",
      ) +
      spec(
        "Differenz im Endfehler",
        fmt(b.metrics.end_error_mm - a.metrics.end_error_mm, 2) + " mm",
      ) +
      spec("Ziel am Ende", relative(a.metrics) + " / " + relative(b.metrics)) +
      spec("Beispielland", esc(state.origin)) +
      "<details><summary>Konstant gehalten</summary>" +
      spec(
        "Maschine / Auftrag",
        "Arm " +
          a.arm +
          " · " +
          (a.task === "Reach" ? "Erreichen" : "Halten mit Impuls"),
      ) +
      spec(
        "Gemeinsames Ziel (x / y)",
        a.target_m.map((x) => fmt(x * 1000, 1)).join(" / ") + " mm",
      ) +
      spec(
        "Gleicher Start (Schulter / Ellbogen)",
        a.frames[0].q_rad.map((x) => fmt((x * 180) / Math.PI, 1)).join(" / ") +
          " °",
      ) +
      Object.values(parts)
        .filter((other) => other.key !== part.key)
        .map((other) =>
          spec(
            other.label,
            fmt(defaultHardware[other.key], other.step >= 1 ? 0 : 2) +
              " " +
              other.unit,
          ),
        )
        .join("") +
      spec(
        "Regeltakt / Horizont",
        fmt(a.dt_s * 1000, 0) + " ms / " + fmt(a.frames.at(-1).t_s, 2) + " s",
      ) +
      spec(
        "Optimizer vor / nach",
        a.optimizer_steps + " / " + b.optimizer_steps,
      ) +
      "</details>";
  }
  function showSaved() {
    const data = saved();
    $("saved-list").innerHTML = data.length
      ? data
          .map(
            (r, i) =>
              '<button class="linkrow" data-saved="' +
              i +
              '"><span>' +
              esc(r.parameter) +
              " · " +
              esc(r.variant[r.parameter]) +
              " · Seed " +
              esc(r.seed) +
              "</span>" +
              icon("chevron") +
              "</button>",
          )
          .join("")
      : "<p>Geprüfte Änderungen erscheinen hier.</p>";
    $("saved-list")
      .querySelectorAll("[data-saved]")
      .forEach(
        (el) =>
          (el.onclick = () => {
            const r = data[+el.dataset.saved];
            state.experiment =
              Object.keys(parts).find((k) => parts[k].key === r.parameter) ||
              "encoder";
            state.hardwareChoices ??= {};
            state.hardwareChoices[state.experiment] = r.variant[r.parameter];
            state.seed = r.seed;
            state.task = r.task;
            state.model = r.model;
            state.target = r.target || null;
            state.hardwareArm = r.arm;
            state.origin = r.origin;
            ctx.changeRoute("werkbank");
          }),
      );
  }
  async function apply(play, save = false) {
    if (!$("hw-num").checkValidity() || $("hw-num").value === "") {
      $("hw-num").reportValidity();
      return;
    }
    const run = ++generation;
    $("batch").disabled = false;
    $("batch-out").innerHTML = "";
    hw = { ...defaultHardware, [part.key]: +$("hw-num").value };
    state.hardwareChoices ??= {};
    state.hardwareChoices[state.experiment] = hw[part.key];
    const pair = await Promise.all(
      [defaultHardware, hw].map((h) =>
        evaluate(
          model,
          state.hardwareArm,
          h,
          state.seed,
          state.task,
          state.target,
        ),
      ),
    );
    if (run !== generation || rev() !== version) return;
    previous = b
      ? b.frames.map((f) => f.tip_m)
      : pair[0].frames.map((f) => f.tip_m);
    [a, b] = pair;
    v.load(pair, {
      source: "Evaluation",
      origin: "Rust/Wasm · Hardwareprüfung",
      title: "Hardwarevergleich",
      colors: [state.color, state.color],
      ghost: { B: previous },
      labels: [
        ["R", "Referenz", "Arm " + state.hardwareArm + " / Serie"],
        ["V", "Variante", "Arm " + state.hardwareArm + " / " + part.name],
      ],
    });
    v.setGhost($("ghost").checked);
    charts.bind(["Referenz", "Variante"]);
    charts.setChannel(
      part.key === "encoder_bits" || part.key === "delay_ms"
        ? "encoder"
        : "torque",
    );
    display();
    if (save) remember(config());
    showSaved();
    if (play) v.play(true);
  }
  wire("apply", () => apply(true, true));
  wire("apply-below", () => apply(true, true));
  wire("reset", () => {
    setKnob(defaultHardware[part.key]);
    return apply(false, true);
  });
  wire("export-pair", () =>
    download("werknull-hardware-" + state.seed + ".json", {
      config: config(),
      replays: [a, b],
    }),
  );
  $("batch").onclick = async () => {
    if (!a || !b) return;
    $("batch").disabled = true;
    $("batch-out").textContent = "Beide Konfigurationen werden geprüft …";
    const run = generation;
    const experiment = config();
    const first =
        2000000000 +
        (crypto.getRandomValues(new Uint32Array(1))[0] % 20000000) * 32,
      seeds = Array.from({ length: 32 }, (_, i) => first + i);
    const rows = [];
    try {
      // Share the already loaded Wasm instance. A paused or disconnected tab can
      // finish the same seed list without starting a new worker or fetching code.
      for (const seed of seeds) {
        if (rows.length % 4 === 0)
          await new Promise((resolve) => setTimeout(resolve, 0));
        if (generation !== run || rev() !== version) return;
        const pair = await Promise.all(
          [experiment.baseline, experiment.variant].map((hardware) =>
            evaluateMetrics(
              model,
              experiment.arm,
              hardware,
              seed,
              experiment.task,
              experiment.target,
            ),
          ),
        );
        rows.push({ seed, before: pair[0], after: pair[1] });
      }
      if (generation !== run || rev() !== version) return;
      const count = (key) => rows.filter((r) => r[key].success).length,
        mean = (key) =>
          rows.reduce((s, r) => s + r[key].end_error_mm, 0) / rows.length;
      $("batch-out").innerHTML =
        "<p><b>" +
        count("before") +
        "/32 → " +
        count("after") +
        "/32 gehalten.</b> Mittlerer Endfehler " +
        fmt(mean("before"), 2) +
        " → " +
        fmt(mean("after"), 2) +
        " mm. " +
        (count("before") === count("after") &&
        Math.abs(mean("after") - mean("before")) < 1
          ? "In diesem Versuch kaum ein Unterschied."
          : "") +
        '</p><button id="batch-export" class="btn small">' +
        icon("download") +
        '32 Paare exportieren</button><details><summary>Ergebnistabelle aller Startzustände</summary><div class="tablewrap"><table><thead><tr><th>Weltseed</th><th>Referenz</th><th>Variante</th><th>Δ Endfehler</th></tr></thead><tbody>' +
        rows
          .map(
            (r) =>
              "<tr><td>" +
              r.seed +
              "</td><td>" +
              relative(r.before) +
              " · " +
              fmt(r.before.end_error_mm) +
              " mm</td><td>" +
              relative(r.after) +
              " · " +
              fmt(r.after.end_error_mm) +
              " mm</td><td>" +
              fmt(r.after.end_error_mm - r.before.end_error_mm, 2) +
              " mm</td></tr>",
          )
          .join("") +
        "</tbody></table></div></details>";
      $("batch-export").onclick = () =>
        download("werknull-32-paare-" + first + ".json", {
          config: experiment,
          seeds,
          rows,
        });
    } catch (error) {
      if (generation === run && rev() === version)
        $("batch-out").textContent = error.message;
    } finally {
      if (generation === run && rev() === version) $("batch").disabled = false;
    }
  };
  await apply(false);
}
