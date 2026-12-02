import {
  $,
  fmt,
  icon,
  hydrate,
  spec,
  title,
  json,
  esc,
  download,
  popup,
} from "./ui.js";
import { viewer } from "./viewer.js";
import { analysis, chartPanel, inspectorPanel } from "./analysis.js";
import { evaluate, defaultHardware } from "./engine.js";
import { renderFacts, renderResearch } from "./research.js";

const state = {
  route: "",
  base: [],
  manifest: null,
  model: "late",
  seed: 0,
  task: "Reach",
  target: null,
  color: null,
  hardware: { ...defaultHardware },
  hardwareArm: "A",
  origin: "Schweiz",
  experiment: "encoder",
  local: false,
  privateJob: null,
};
let charts,
  workbench,
  training,
  report,
  rev = 0,
  comparisonRequest = 0;
const v = viewer(
  (d, t) => charts?.update(d, t),
  (p) => {
    if (state.route === "wissen") {
      openPart(p.part);
      return;
    }
    charts?.pick(p);
  },
);
charts = analysis(v);
hydrate();
document.querySelector(".skip").onclick = (e) => {
  e.preventDefault();
  $("main").focus();
  $("main").scrollIntoView({ block: "start" });
};
window.addEventListener("werknull-motor", (e) => {
  state.hardwareArm = e.detail.arm;
  useExperiment("motor");
});
$("help").querySelector(".close").onclick = () => $("help").close();
$("help").addEventListener("close", () => {
  $("help-body").querySelector("video")?.pause();
});
$("help").onclick = (e) => {
  if (e.target === $("help")) $("help").close();
};
const modelFiles = new Map();
async function model(key = state.model) {
  const url = key.startsWith("job:")
    ? "/api/jobs/" + encodeURIComponent(key.slice(4)) + "/model"
    : "./data/" + key + ".json";
  if (key.startsWith("job:")) return json(url);
  if (!modelFiles.has(url)) {
    const value = await json(url);
    modelFiles.set(url, value);
  }
  return modelFiles.get(url);
}
function notify(s) {
  $("announce").textContent = s;
}
function fail(e) {
  popup(
    "<h2>Versuch unterbrochen</h2><p>" +
      esc(e.message || e) +
      '</p><button class="btn" onclick="this.closest(\'dialog\').close()">Zurück zum Labor</button>',
  );
}
function wire(id, fn) {
  const el = $(id);
  if (el)
    el.onclick = async () => {
      el.disabled = true;
      try {
        await fn();
      } catch (e) {
        fail(e);
      } finally {
        el.disabled = false;
      }
    };
}
const cleanups = [];
function changeRoute(name) {
  if (location.hash === "#" + name) render();
  else location.hash = name;
}
function useExperiment(key) {
  state.experiment = key;
  changeRoute("werkbank");
}
function openPart(part) {
  if (/encoder/i.test(part)) useExperiment("encoder");
  else if (/motor|magnet/i.test(part)) useExperiment("motor");
  else {
    const name = /gear/i.test(part)
      ? "Wellengetriebe"
      : /tool|grip/i.test(part)
        ? "Greifer"
        : "Kraftsensor";
    const detail = [...document.querySelectorAll(".wn-part")].find((e) =>
      e.querySelector("summary")?.textContent.includes(name),
    );
    if (detail) {
      detail.open = true;
      detail.scrollIntoView({ block: "center" });
      detail.querySelector("summary")?.focus({ preventScroll: true });
    }
  }
}
function explain() {
  popup(
    '<div class="eyebrow"><i class="square"></i> Versuchsaufbau</div><h2>Was passiert bei diesem Vergleich?</h2><p>Arm A hat gelernt, seine Werkzeugspitze am Ziel zu halten. Arm B hat längere Glieder und eine andere Massenverteilung. Beide erhalten denselben Auftrag und exakt dieselben Modellgewichte.</p><p>Starte den Versuch. Ziehe den Zeitcursor oder klicke auf eine Schulter, um Winkel, Encoder und Drehmoment am selben Tick zu vergleichen.</p><p><b>Erfolg</b> verlangt am Ende mindestens 0,30 s innerhalb von 20 mm bei höchstens 85 mm/s.</p><a class="btn" href="#protokoll" onclick="this.closest(\'dialog\').close()">Versuchsprotokoll öffnen</a>',
  );
}
function settings() {
  return '<details class="panel lab-section" id="setup"><summary>Prüfbedingungen und Auftragsmodus</summary><div class="fields"><label class="field">Modellstand<select id="model-choice"><option value="initial">Untrainiert</option><option value="early">Früh</option><option value="late">Trainiert auf A</option><option value="adapted">Angepasst auf B</option><option value="fresh-b">Frisch auf B</option></select></label><label class="field">Weltseed<input id="world-seed" type="number" min="0" max="4294967295" step="1"></label><label class="field">Auftrag<select id="task"><option value="Reach">Erreichen und halten</option><option value="Impulse">Halten mit Störimpuls</option></select></label></div><button class="btn" id="rerun">Bedingungen prüfen</button><hr><label class="field">Sprachauftrag<input id="command" placeholder="Berühre das linke blaue Ziel" maxlength="120"></label><div class="inline"><button class="btn small" id="command-run">Auftrag ausführen</button><span id="recognized" role="status"></span></div><small>Feste Grammatik für «Berühre das linke blaue Ziel» und «Halte über dem gelben Feld». Links/rechts und blau/gelb sind kombinierbar. Ohne Ortsangabe liegt das Haltefeld in der Mitte. Halten aktiviert den Störimpuls.</small></details>';
}
const selModelName = (key) =>
  ({
    initial: "Untrainiert",
    early: "Früher Checkpoint",
    late: "Checkpoint A",
    adapted: "Angepasst auf B",
    "fresh-b": "Frisch auf B",
  })[key] || "Privater Checkpoint";
function connectSettings() {
  if (state.model.startsWith("job:"))
    $("model-choice").add(new Option("Privater Checkpoint", state.model));
  $("model-choice").value = state.model;
  $("world-seed").value = state.seed;
  $("task").value = state.task;
  const setParams = () => {
    if (!$("world-seed").checkValidity() || !$("world-seed").value) {
      $("world-seed").reportValidity();
      throw Error(
        "Der Weltseed muss eine ganze Zahl von 0 bis 4294967295 sein.",
      );
    }
    state.model = $("model-choice").value;
    state.seed = Number($("world-seed").value);
    state.task = $("task").value;
  };
  wire("rerun", async () => {
    setParams();
    state.target = null;
    state.color = null;
    await runCompare();
  });
  wire("command-run", async () => {
    const cmd = $("command")
      .value.trim()
      .toLowerCase()
      .replace(/[.!?]$/, "");
    const reach = /^berühre das (linke|rechte) (blaue|gelbe) ziel$/.exec(cmd),
      hold = /^halte über dem (?:(linken|rechten) )?(blauen|gelben) feld$/.exec(
        cmd,
      );
    if (!reach && !hold) {
      $("recognized").textContent =
        "Unbekannter Auftrag. Verwende eines der beiden Satzmuster.";
      return;
    }
    const match = reach || hold,
      left = match[1]?.startsWith("link"),
      center = !match[1],
      blue = match[2].startsWith("blau");
    setParams();
    state.task = reach ? "Reach" : "Impulse";
    state.target = center ? [0.31, 0.21] : left ? [0.25, 0.19] : [0.37, 0.23];
    state.color = blue ? "blue" : "yellow";
    $("task").value = state.task;
    $("recognized").textContent =
      (reach ? "Erreichen" : "Halten mit Impuls") +
      " · " +
      (center ? "Mitte" : left ? "links" : "rechts") +
      " · " +
      (blue ? "blau" : "gelb") +
      " · x/y " +
      state.target.map((n) => fmt(n, 2)).join(" / ") +
      " m";
    await runCompare(true);
  });
  $("command").onkeydown = (e) => {
    if (e.key === "Enter") $("command-run").click();
  };
}
function trialRecord(checkpoint) {
  const d = v.data[0],
    e = v.data[1];
  if (!d || !e || !$("trial-record")) return;
  $("trial-record").innerHTML =
    spec(
      "Datenquelle",
      v.data === state.base ? "Native Aufzeichnung" : "Rust/Wasm · Browser",
    ) +
    spec(
      "Modell",
      selModelName(checkpoint) + " · " + esc(state.manifest.model),
    ) +
    spec("Weltseed", String(d.seed)) +
    spec(
      "Modellhash A / B",
      d.model_hash === e.model_hash
        ? d.model_hash.slice(0, 12) + " · identisch"
        : "Verschiedene Gewichte",
    ) +
    spec(
      "Endfehler A / B",
      fmt(d.metrics.end_error_mm) + " / " + fmt(e.metrics.end_error_mm) + " mm",
    );
}
async function runCompare(start = true) {
  const n = rev,
    request = ++comparisonRequest,
    { seed, task, target, model: checkpoint } = state;
  const m = await model(checkpoint);
  const pair = await Promise.all(
    ["A", "B"].map((a) => evaluate(m, a, defaultHardware, seed, task, target)),
  );
  if (n !== rev || request !== comparisonRequest) return;
  v.load(pair, {
    source: "Evaluation",
    origin: "Rust/Wasm · lokal berechnet",
    colors: [state.color, state.color],
  });
  charts.bind();
  trialRecord(checkpoint);
  if (start) v.play(true);
  notify("Beide Morphologien mit identischem Checkpoint berechnet.");
}
function comparison() {
  $("intro").innerHTML = title(
    "Transferversuch",
    "Eine Steuerung. Zwei Roboter.",
    "Bleibt eine gelernte Bewegung erhalten, wenn sich der Roboterarm verändert?",
    '<button class="solid" id="start">' +
      icon("play") +
      'Dieselbe Steuerung testen</button><button class="quiet" id="how">' +
      icon("info") +
      "Wie funktioniert es?</button>",
  );
  $("after").innerHTML =
    '<div class="grid2">' +
    chartPanel() +
    '<section class="panel"><div class="panel-head"><h2>' +
    icon("chip") +
    ' Versuchsaufbau</h2><span class="micro">Zero-Shot</span></div><div id="trial-record"></div><button class="btn small mt" id="morphology">Körperdaten vergleichen</button></section></div><div class="grid2">' +
    inspectorPanel() +
    '<section class="panel"><div class="panel-head"><h2>Weiter untersuchen</h2></div><button class="linkrow" id="encoder"><span>' +
    icon("wrench") +
    "Reichen 9 Encoderbits statt 12?</span>" +
    icon("chevron") +
    '</button><a class="linkrow" href="#training"><span>' +
    icon("flask") +
    "Eigenen Lauf starten</span>" +
    icon("chevron") +
    '</a><button id="film" class="linkrow"><span>' +
    icon("play") +
    "Aufzeichnung ansehen</span>" +
    icon("chevron") +
    '</button><a class="linkrow" href="#protokoll"><span>' +
    icon("file") +
    "Rohdaten und Modellgewichte</span>" +
    icon("chevron") +
    "</a></section></div>" +
    settings() +
    '<section class="panel lab-section"><div class="panel-head"><h2>Hardware hinter der Bewegung</h2><a href="#wissen">Bibliothek</a></div><div id="facts"></div><button class="btn" id="expl-link">' +
    icon("layers") +
    "Explosionsansicht öffnen</button></section>";
  $("how").onclick = explain;
  wire("morphology", async () => {
    const { physics } = await json("./data/contract.json");
    const parameters = [
      [
        "Gliedlänge",
        (a) => a.length_m.map((x) => fmt(1000 * x, 0)).join(" / ") + " mm",
      ],
      [
        "Gliedmasse",
        (a) => a.mass_kg.map((x) => fmt(x, 2)).join(" / ") + " kg",
      ],
      [
        "Schwerpunkt ab proximaler Achse",
        (a) =>
          a.com_fraction
            .map((x, i) => fmt(x * a.length_m[i] * 1000, 1))
            .join(" / ") + " mm",
      ],
      [
        "Trägheit um den Schwerpunkt",
        (a) =>
          a.mass_kg
            .map((m, i) =>
              fmt(
                (m * a.length_m[i] ** 2) / 12 +
                  a.inertia_added_to_mL2_over12_kg_m2[i],
                5,
              ),
            )
            .join(" / ") + " kg·m²",
      ],
      [
        "Viskose Dämpfung",
        (a) =>
          a.viscous_friction_nm_s_per_rad.map((x) => fmt(x, 3)).join(" / ") +
          " Nm·s/rad",
      ],
    ];
    popup(
      '<div class="eyebrow">Kinematische Familie · 2R</div><h2>Arm A und Arm B</h2><div class="tablewrap"><table><thead><tr><th>Eigenschaft</th><th>Arm A</th><th>Arm B</th></tr></thead><tbody>' +
        parameters
          .map(
            ([label, get]) =>
              "<tr><th>" +
              label +
              "</th><td>" +
              get(physics.A) +
              "</td><td>" +
              get(physics.B) +
              "</td></tr>",
          )
          .join("") +
        '</tbody></table></div><p>Werte stehen in der Reihenfolge Schulter / Ellbogen. Die kalibrierte Geometrie des Simulators liefert den relativen Werkzeugfehler für beide Arme. Das Netz erhält die Gliedlängen und Massen nicht als separate Eingaben.</p><a href="./versuchsbericht.html#haltemoment">Warum B aus dem Ziel driftet</a> · <a href="./data/contract.json" download>Datenvertrag herunterladen</a>',
    );
  });
  $("film").onclick = () =>
    popup(
      '<h2>Der erste Transferversuch</h2><video controls playsinline preload="metadata" poster="./media/referenz.jpg" style="width:100%" src="./media/transferversuch.mp4"></video><p>Bildschirmaufnahme aus dem Prüfstand · Weltseed ' +
        state.manifest.demo_seed +
        " · Modellseed " +
        state.manifest.model_seed +
        " · Wiedergabe mit halber Geschwindigkeit.</p>",
    );
  $("encoder").onclick = () => useExperiment("encoder");
  $("expl-link").onclick = () => changeRoute("wissen");
  renderFacts($("facts"));
  v.load(state.base);
  charts.bind();
  trialRecord("late");
  connectSettings();
  wire("start", () => runCompare(true));
  if (
    state.model !== "late" ||
    state.seed !== state.manifest.demo_seed ||
    state.task !== "Reach" ||
    state.target
  )
    runCompare(false).catch(fail);
}
async function render() {
  const route = location.hash.slice(1).split("?")[0] || "pruefstand",
    routeVersion = ++rev;
  cleanups.splice(0).forEach((fn) => fn());
  charts.closeProbe();
  v.stop();
  v.resetLive();
  state.route = route;
  $("before").innerHTML = "";
  $("after").innerHTML = "";
  $("intro").innerHTML = "";
  $("instrument").hidden = true;
  document.querySelectorAll("[data-route]").forEach((a) => {
    if (a.dataset.route === route) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  document.title =
    "WERKNULL · " +
    ({
      pruefstand: "Prüfstand",
      werkbank: "Werkbank",
      training: "Trainingssaal",
      protokoll: "Versuchsprotokoll",
      wissen: "Bibliothek",
    }[route] || "Prüfstand");
  const ctx = {
    state,
    v,
    charts,
    model,
    changeRoute,
    rev: () => rev,
    clean: (fn) => cleanups.push(fn),
    wire,
    fail,
    useExperiment,
    notify,
  };
  try {
    if (route === "werkbank") {
      workbench ??= await import("./workbench.js");
      if (routeVersion === rev) await workbench.show(ctx);
    } else if (route === "training") {
      training ??= await import("./training.js");
      if (routeVersion === rev) await training.show(ctx);
    } else if (route === "protokoll") {
      report ??= await import("./report.js");
      if (routeVersion === rev) await report.show(ctx);
    } else if (route === "wissen") {
      $("intro").innerHTML = title(
        "Bibliothek",
        "Hardware im Detail.",
        "Öffne den Antrieb und untersuche, welche Komponente die Bewegung beeinflusst.",
      );
      const prior = $("camera").value;
      v.load([state.base[0]], {
        mode: "exploded",
        title: "Explosionsansicht",
        labels: [["A", "Arm A", "Baugruppe Schulter"]],
      });
      v.rig.setExplode(1);
      v.armCamera("shoulder", "A");
      $("instrument").classList.add("exploded");
      cleanups.push(() => {
        $("instrument").classList.remove("exploded");
        v.rig.setExplode(0);
        v.armCamera(prior, "A");
      });
      $("before").innerHTML =
        '<div class="inline"><label for="explode-distance">Baugruppe öffnen</label><input type="range" id="explode-distance" min="0" max="100" value="100"><button id="motor-link" class="btn small">Motor prüfen</button><button id="encoder-link" class="btn small">Encoder prüfen</button></div>';
      $("explode-distance").oninput = (e) =>
        v.rig.setExplode(Number(e.target.value) / 100);
      $("motor-link").onclick = () => useExperiment("motor");
      $("encoder-link").onclick = () => useExperiment("encoder");
      renderResearch($("after"), {
        experiment: useExperiment,
        explode: () => {
          $("instrument").scrollIntoView();
          $("explode-distance").value = 100;
          v.rig.setExplode(1);
        },
      });
    } else comparison();
  } catch (e) {
    fail(e);
  }
}
async function boot() {
  try {
    const [a, b, manifest] = await Promise.all(
      ["a", "b", "manifest"].map((s) => json("./data/" + s + ".json")),
    );
    state.base = [a, b];
    state.manifest = manifest;
    state.seed = a.seed;
    state.local =
      ["127.0.0.1", "localhost"].includes(location.hostname) &&
      (await json("/api/lab")
        .then((s) => s.private === true)
        .catch(() => false));
    window.addEventListener("hashchange", () => {
      window.scrollTo(0, 0);
      render();
    });
    await render();
  } catch (e) {
    $("scene-loading").textContent =
      "Referenzlauf konnte nicht geladen werden.";
    fail(e);
  }
}
boot();
