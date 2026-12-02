import { networkPanel } from "./network.js";
import { $, fmt, esc, icon, spec, title, json, popup, download } from "./ui.js";
import { inspectNetwork, evaluate, defaultHardware } from "./engine.js";
import { chartPanel, inspectorPanel } from "./analysis.js";
let learning;
const closed = (s) => ["fertig", "gestoppt", "fehlgeschlagen"].includes(s);
function privateHelp() {
  popup(
    '<div class="eyebrow">Privates Labor</div><h2>Eigenen Rust-Worker starten</h2><p>Die öffentliche Vorschau spielt gespeicherte Versuchsdaten ab. Trainingsjobs laufen in deinem privaten Labor weiter, auch wenn du den Tab schliesst.</p><p>Im Projektverzeichnis ausführen</p><pre class="terminal">./scripts/lab.sh</pre><p><a class="btn primary" href="http://127.0.0.1:8137/#training">Lokalen Trainingssaal öffnen</a></p><a href="https://github.com/Yann1s2/werknull" target="_blank" rel="noopener">Rust-Workspace auf GitHub</a>',
  );
}
export async function show(ctx) {
  const { state, v, charts, wire, rev } = ctx,
    version = rev();
  let alive = true,
    view = "chronik",
    jobId =
      new URLSearchParams(location.hash.split("?")[1]).get("job") ||
      state.privateJob ||
      "",
    job,
    epoch = 0,
    timer = 0,
    lastRender = 0,
    lastState = "",
    stage = 0,
    stageView = "experience",
    pendingStart = null;
  let archive = [],
    removeActivity = () => {};
  ctx.clean(() => {
    removeActivity();
    $("instrument").classList.remove("world-matrix");
    $("stage").classList.remove("matrix-one");
    alive = false;
    clearTimeout(timer);
    epoch++;
  });
  const disconnected = () => {
    if (alive && view === "live") {
      v.chip("Verbindung unterbrochen");
      $("telemetry-state").textContent =
        "Verbindung unterbrochen · letzter vollständiger Zustand";
    }
  };
  window.addEventListener("offline", disconnected);
  ctx.clean(() => window.removeEventListener("offline", disconnected));
  const active = (e) =>
    alive && version === rev() && (e == null || epoch === e);
  learning ??= await json("./data/learning.json");
  if (!active()) return;
  const stages = learning.stages;
  $("intro").innerHTML = title(
    "Neuronales Lernen",
    "Trainingssaal.",
    "Verfolge, welche Erfahrungen das Netz sammelt und wie sich seine Bewegungen mit jedem Lernstand ändern.",
    '<button class="solid" id="new-job">' +
      icon("play") +
      'Eigenen Lauf starten</button><a class="quiet" href="#protokoll">' +
      icon("file") +
      "Studienergebnisse</a>",
  );
  $("before").innerHTML =
    '<div class="training-switch inline"><div class="tabstrip" aria-label="Datenstrom"><button id="archive-view" aria-pressed="true">Lernchronik</button><button id="live-view" aria-pressed="false">Privater Worker</button></div><span id="telemetry-state" class="muted" role="status"></span></div>';
  $("after").innerHTML =
    '<div class="grid2"><section class="panel" id="session-info"></section><section class="panel" id="job-config"><div class="panel-head"><h2>' +
    icon("flask") +
    ' Trainingsauftrag</h2></div><div id="job-form"></div></section></div><section class="panel lab-section" id="activity-panel" hidden></section><div class="grid2">' +
    chartPanel() +
    inspectorPanel() +
    '</div><section class="panel lab-section" id="job-index"><div class="panel-head"><h2>Gespeicherte Jobs</h2><button class="btn small" id="refresh-jobs">Aktualisieren</button></div><div id="jobs-list"></div></section>';
  const form =
    '<div class="fields"><label class="field">Maschine<select id="job-arm"><option>A</option><option>B</option></select></label><label class="field">Startgewicht<select id="job-start"><option value="initial">Frisch initialisieren</option><option value="late">Kopie von Checkpoint A</option></select></label><label class="field">Lernverfahren<select id="job-approach"><option value="bc-ppo">Imitation + PPO</option><option value="ppo">PPO</option><option value="bc">Imitation</option></select></label><label class="field">Wiedergabetempo<select id="job-pace"><option value="watch">Beobachten</option><option value="fast">Schnell rechnen</option></select></label><label class="field">Modellseed<input id="job-seed" type="number" value="17" min="0" max="4294967295" required></label><label class="field">Lernrunden<input id="job-updates" type="number" value="24" min="1" max="120" required></label></div><button id="submit-job" class="btn primary">' +
    icon("play") +
    'CPU-Training starten</button><p class="muted">Ein Worker · maximal 120 Lernrunden, 15 min pro Job und 24 gespeicherte Jobs. Beobachten drosselt eine echte Trainingswelt.</p>';
  $("job-form").innerHTML = state.local
    ? form
    : '<p>Die Lernchronik stammt vom nativen M2-Worker. Im privaten Labor kannst du mit eigenen Seeds trainieren, den Job stoppen und seinen Checkpoint wieder laden.</p><button class="btn" id="private-help">' +
      icon("flask") +
      "Privates Labor öffnen</button>";
  $("job-index").hidden = !state.local;
  function switchTo(name) {
    removeActivity();
    removeActivity = () => {};
    $("activity-panel").hidden = true;
    $("instrument").classList.remove("world-matrix");
    $("stage").classList.remove("matrix-one");
    view = name;
    epoch++;
    v.stop();
    v.resetLive();
    $("archive-view").setAttribute("aria-pressed", name === "chronik");
    $("live-view").setAttribute("aria-pressed", name === "live");
    $("telemetry-state").textContent = "";
    clearTimeout(timer);
    lastState = "";
    lastRender = 0;
  }
  function stageControls() {
    $("session-info").innerHTML =
      '<div class="panel-head"><h2>' +
      icon("layers") +
      ' Lernstand</h2><span class="micro">Seed ' +
      state.manifest.model_seed +
      '</span></div><label class="field">Gesicherter Optimizerstand<select id="stage-choice">' +
      stages
        .map(
          (s, i) =>
            '<option value="' +
            i +
            '">' +
            s.iteration +
            " Updates · " +
            s.validation_successes +
            "/" +
            s.validation_n +
            " Validierungsfälle</option>",
        )
        .join("") +
      '</select></label><div class="tabstrip mt"><button id="experience">Datensammlung</button><button id="evaluation">Gelernte Policy</button></div><div id="learning-metrics"></div><div class="inline"><button class="btn small" id="next-stage">Nächster Lernstand</button><button class="btn small" id="compare-stages">Früh und spät vergleichen</button></div>';
    $("stage-choice").onchange = (e) => {
      stage = +e.target.value;
      showStage();
    };
    $("next-stage").onclick = () => {
      stage = (stage + 1) % stages.length;
      showStage();
    };
    $("experience").onclick = () => {
      stageView = "experience";
      showStage();
    };
    $("evaluation").onclick = () => {
      stageView = "evaluation";
      showStage();
    };
    wire("compare-stages", stageCompare);
  }
  async function showStage() {
    switchTo("chronik");
    const e = epoch,
      s = stages[stage];
    stageControls();
    $("stage-choice").value = stage;
    $("experience").setAttribute("aria-pressed", stageView === "experience");
    $("evaluation").setAttribute("aria-pressed", stageView === "evaluation");
    const recorded = stageView === "experience";
    const d = recorded
      ? {
          arm: s.arm,
          target_m: s.target_m,
          frames: s.frames,
          dt_s: 0.02,
          link_m: [0.28, 0.23],
          seed: s.world_seed,
        }
      : await json("./data/" + s.evaluation_file);
    if (!active(e)) return;
    v.load([d], {
      source: "Aufzeichnung",
      title: recorded ? "Erfahrungssammlung" : "Eingefrorene Policy",
      origin: recorded
        ? "Rust · Trainingsaufzeichnung"
        : "Rust · Validierungsreplay",
      labels: [
        ["A", recorded ? "Demonstration" : "Arm A", "Update " + s.iteration],
      ],
    });
    charts.bind(["Arm A"]);
    $("telemetry-state").textContent =
      s.iteration + " / " + stages.at(-1).iteration + " Updates";
    $("learning-metrics").innerHTML =
      "<p>" +
      (recorded
        ? "Die Trainingssteuerung sammelt Beobachtungen und Lehraktionen."
        : "Das eingefrorene Netz steuert den Arm auf einem festen Validierungsziel.") +
      "</p>" +
      spec(
        "Validierung · gehalten",
        s.validation_successes + " / " + s.validation_n,
      ) +
      spec("Demonstrationsschritte", String(s.demo_steps)) +
      spec("Gradientennorm", fmt(s.grad_norm, 5)) +
      spec("Verlust", fmt(s.loss, 5)) +
      '<a class="linkrow" href="./data/' +
      esc(s.checkpoint_file) +
      '" download>Checkpoint herunterladen ' +
      icon("download") +
      "</a>";
    if (!recorded) {
      const checkpoint = await json("./data/" + s.checkpoint_file);
      const frames = await inspectNetwork(checkpoint, d);
      if (!active(e)) return;
      $("activity-panel").hidden = false;
      removeActivity = networkPanel($("activity-panel"), frames, v);
    }
  }
  async function stageCompare() {
    switchTo("chronik");
    const e = epoch,
      m = await Promise.all([ctx.model("early"), ctx.model("late")]);
    const pair = await Promise.all(
      m.map((mm) =>
        evaluate(
          mm,
          "A",
          defaultHardware,
          state.seed,
          state.task,
          state.target,
        ),
      ),
    );
    if (!active(e)) return;
    v.load(pair, {
      source: "Evaluation",
      title: "Früher und später Checkpoint",
      origin: "Rust/Wasm · gleicher Weltseed",
      labels: [
        ["F", "Früher Checkpoint", "Arm A"],
        ["S", "Später Checkpoint", "Arm A"],
      ],
    });
    charts.bind(["Früh", "Spät"]);
    $("telemetry-state").textContent = "Gleicher Start · Seed " + state.seed;
    v.play(true);
  }
  async function loadJobs() {
    if (!state.local || !active()) return;
    try {
      archive = await json("/api/jobs");
      if (!active()) return;
      $("jobs-list").innerHTML = archive.length
        ? archive
            .map(
              (j) =>
                '<button class="linkrow" data-id="' +
                esc(j.config.id) +
                '"><span>' +
                esc(j.config.arm) +
                " · Seed " +
                j.config.seed +
                " · " +
                esc(j.config.approach) +
                "</span><span>" +
                esc(j.state) +
                " · " +
                j.iteration +
                "/" +
                j.config.updates +
                "</span></button>",
            )
            .join("")
        : "<p>Der private Worker wartet auf seinen ersten Auftrag.</p>";
      $("jobs-list")
        .querySelectorAll("[data-id]")
        .forEach((el) => (el.onclick = () => observe(el.dataset.id)));
      const old = $("job-start").value;
      $("job-start")
        .querySelectorAll("[data-private]")
        .forEach((e) => e.remove());
      for (const s of archive.filter((j) =>
        ["fertig", "gestoppt"].includes(j.state),
      )) {
        const opt = new Option(
          "Kopie · " + s.config.id.slice(-8) + " / " + s.config.arm,
          "job-" + s.config.id,
        );
        opt.dataset.private = "1";
        $("job-start").add(opt);
      }
      $("job-start").value = [...$("job-start").options].some(
        (o) => o.value === old,
      )
        ? old
        : "initial";
    } catch {
      $("jobs-list").textContent =
        "Verbindung zum privaten Server unterbrochen.";
    }
  }
  function watchControls(s) {
    $("session-info").innerHTML =
      '<div class="panel-head"><h2>' +
      icon("flask") +
      ' Worker 01</h2><span class="micro" id="job-status"></span></div><div class="inline"><div class="tabstrip"><button id="main-camera" aria-pressed="true">Hauptkamera</button><button id="matrix" aria-pressed="false">Weltmatrix</button></div></div><div id="matrix-note" hidden class="info-box">Eine beobachtete Welt auf Worker 01. Die Rollouts werden auf diesem CPU-Backend nacheinander gesammelt.</div><div id="progress"></div><div class="inline"><button id="stop-job" class="btn small">Training stoppen</button><button id="job-result" class="btn small">Checkpoint im Prüfstand</button><button id="fork-job" class="btn small">Auf B nachtrainieren</button></div>';
    const matrix = (on) => {
      $("instrument").classList.toggle("world-matrix", on);
      $("matrix-note").hidden = !on;
      $("main-camera").setAttribute("aria-pressed", !on);
      $("matrix").setAttribute("aria-pressed", on);
      $("stage").classList.toggle("matrix-one", on);
    };
    $("main-camera").onclick = () => matrix(false);
    $("matrix").onclick = () => matrix(true);
    wire("stop-job", async () => {
      await json("/api/jobs/" + jobId + "/stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      $("job-status").textContent = "stoppt";
    });
    $("job-result").onclick = () => {
      state.model = "job:" + jobId;
      ctx.changeRoute("pruefstand");
    };
    $("fork-job").onclick = async () => {
      $("job-arm").value = "B";
      if (![...$("job-start").options].some((o) => o.value === "job-" + jobId))
        $("job-start").add(
          new Option("Kopie · " + jobId.slice(-8), "job-" + jobId),
        );
      $("job-start").value = "job-" + jobId;
      $("job-config").scrollIntoView({ block: "center" });
      $("submit-job").focus({ preventScroll: true });
    };
  }
  async function poll() {
    const e = epoch;
    if (!active(e) || view !== "live") return;
    try {
      const s = await json("/api/jobs/" + jobId);
      if (!active(e)) return;
      job = s;
      $("job-status").textContent = s.state;
      $("stop-job").hidden = closed(s.state) || s.state === "stoppt";
      $("job-result").hidden = $("fork-job").hidden = ![
        "fertig",
        "gestoppt",
      ].includes(s.state);
      const m = s.metrics || {};
      $("progress").innerHTML =
        spec("Vorgang", esc(s.config.id)) +
        spec("Lernrunden", s.iteration + " / " + s.config.updates) +
        spec(
          "Umgebungs- / Optimizerschritte",
          (m.env_steps ?? 0) + " / " + (m.optimizer_steps ?? 0),
        ) +
        spec("Gradientennorm", fmt(m.grad_norm, 5)) +
        (s.error ? "<p>" + esc(s.error) + "</p>" : "");
      if (closed(s.state)) {
        if (lastState !== s.state) {
          if (v.frozen) {
            $("telemetry-state").textContent =
              s.state + " · ausgewählter Frame angehalten";
            const open = document.createElement("button");
            open.className = "btn small";
            open.textContent = "Gesicherten Rollout öffnen";
            open.onclick = () => observe(jobId);
            $("telemetry-state").append(" ", open);
            await loadJobs();
            lastState = s.state;
            return;
          }
          if (s.iteration > 0) {
            const r = await json("/api/jobs/" + jobId + "/rollout");
            if (!active(e)) return;
            r.link_m = s.config.arm === "A" ? [0.28, 0.23] : [0.32, 0.26];
            r.dt_s = 0.02;
            v.load([r], {
              title: "Letzter gesicherter Rollout",
              origin: "Privater Worker · Aufzeichnung",
              labels: [[r.arm, "Arm " + r.arm, "Welt " + r.seed]],
            });
            charts.bind(["Arm " + r.arm]);
          } else {
            $("instrument").hidden = true;
          }
          $("telemetry-state").textContent = s.state + " · Zustand gesichert";
          await loadJobs();
        }
        lastState = s.state;
        return;
      }
      if (
        s.state === "wartend" ||
        (s.state === "stoppt" && s.iteration === 0)
      ) {
        v.chip("Wartet auf Worker");
        $("telemetry-state").textContent = s.state + " · " + s.config.id;
        $("instrument").hidden = true;
      } else {
        let snap;
        try {
          snap = await json("/api/jobs/" + jobId + "/live");
        } catch {
          snap = null;
        }
        if (!active(e)) return;
        if (snap) {
          const age = snap.age_ms ?? Date.now() - snap.updated,
            stale = age > 1600;
          if (!stale && (!v.frozen || !lastRender)) v.live(snap);
          if (stale && !v.frozen) v.chip("Verbindung verzögert");
          if (lastRender === 0) charts.bind(["Arm " + snap.arm]);
          lastRender = snap.updated;
          $("telemetry-state").textContent =
            (v.frozen ? "Ansicht angehalten · " : "") +
            "Letzter Workerzustand " +
            new Date(snap.updated).toLocaleTimeString("de-CH") +
            " · " +
            Math.max(0, age) +
            " ms";
        } else {
          $("telemetry-state").textContent =
            "Wartet auf ersten vollständigen Workerzustand";
        }
      }
      lastState = s.state;
    } catch {
      if (!active(e)) return;
      v.chip("Verbindung unterbrochen");
      $("telemetry-state").textContent =
        "Verbindung unterbrochen · erneuter Abruf läuft";
    }
    if (active(e)) timer = setTimeout(poll, 110);
  }
  async function observe(id) {
    if (!state.local) {
      privateHelp();
      return;
    }
    switchTo("live");
    jobId = id;
    state.privateJob = id;
    if (!id) {
      $("instrument").hidden = true;
      $("session-info").innerHTML =
        "<h2>Wartet auf Worker</h2><p>Starte einen Trainingsauftrag oder öffne einen gespeicherten Job.</p>";
      return;
    }
    history.replaceState(null, "", "#training?job=" + encodeURIComponent(id));
    watchControls();
    await poll();
  }
  $("archive-view").onclick = () => {
    history.replaceState(null, "", "#training");
    showStage().catch(ctx.fail);
  };
  $("live-view").onclick = () => observe(jobId || archive[0]?.config.id || "");
  $("private-help")?.addEventListener("click", privateHelp);
  $("new-job").onclick = () => {
    if (!state.local) {
      privateHelp();
      return;
    }
    $("job-config").scrollIntoView({ block: "center" });
    $("job-arm").focus({ preventScroll: true });
  };
  if (state.local) {
    $("job-form").oninput = () => {
      pendingStart = null;
    };
    wire("submit-job", async () => {
      const inputs = [$("job-seed"), $("job-updates")];
      if (inputs.some((i) => !i.reportValidity())) return;
      pendingStart ??= {
        id: crypto.randomUUID(),
        seed: +$("job-seed").value,
        arm: $("job-arm").value,
        updates: +$("job-updates").value,
        approach: $("job-approach").value,
        pace: $("job-pace").value,
        start: $("job-start").value,
      };
      const s = await json("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pendingStart),
      });
      pendingStart = null;
      if (!active()) return;
      await loadJobs();
      await observe(s.config.id);
      $("instrument").scrollIntoView({ block: "center" });
    });
    wire("refresh-jobs", loadJobs);
    await loadJobs();
  }
  if (!active()) return;
  if (state.local && jobId) await observe(jobId);
  else await showStage();
}
