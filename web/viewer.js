import { createScene } from "./scene/scene.js";
import { $, fmt, icon, esc } from "./ui.js";

export function viewer(onTick, onPick) {
  const rig = createScene($("stage"), { mode: "pair", onPick });
  let data = [],
    frame = 0,
    raf = 0,
    start = 0,
    playing = false,
    showTrail = false,
    oldTrails = {},
    ghost = false,
    mode = "pair",
    pausedView = false,
    liveMode = false;
  let source = "Aufzeichnung",
    colors = [null, null],
    liveArm = "A";
  const keys = ["A", "B"];
  function scaleBar() {
    const px = rig.scalePixels?.(100);
    if (Number.isFinite(px) && px > 3) {
      $("scale-text").textContent = "100 mm";
      $("scale-text").previousElementSibling.style.width = px + "px";
    }
  }
  window.addEventListener("resize", () => requestAnimationFrame(scaleBar));
  const frameListeners = new Set();
  function updateInstruments(data, tick) {
    onTick(data, tick);
    for (const listener of frameListeners) listener(data, tick);
  }
  const getFrames = () => data[0]?.frames || [];
  function chip(text) {
    $("mode-chip").textContent = text;
    $("mode-chip").dataset.source = text === "Live" ? "live" : "";
  }
  function trails() {
    const points = {};
    for (let i = 0; i < data.length; i++) {
      const d = data[i];
      points[mode === "single" ? d.arm : keys[i]] = showTrail
        ? d.frames.slice(0, frame + 1).map((f) => f.tip_m)
        : [];
    }
    rig.setTrails(points);
  }
  function draw() {
    if (!data.length) return;
    const poses = {};
    data.forEach((d, i) => {
      const f = d.frames[Math.min(frame, d.frames.length - 1)];
      poses[mode === "single" ? d.arm : keys[i]] = {
        q: f.q_rad,
        target: d.target_m,
        lengths: d.link_m,
        color: colors[i] || undefined,
      };
    });
    rig.setFrame(poses);
    scaleBar();
    if (showTrail) trails();
    rig.renderNow();
    $("scrub").value = frame;
    $("scrub").style.setProperty(
      "--progress",
      (100 * frame) / Math.max(1, getFrames().length - 1) + "%",
    );
    $("now").textContent = fmt(getFrames()[frame].t_s, 2);
    updateInstruments(data, frame);
  }
  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    playing = false;
    $("play").innerHTML = icon("play");
    $("play").setAttribute("aria-label", "Wiedergabe starten");
  }
  function seek(i) {
    stop();
    frame = Math.max(0, Math.min(getFrames().length - 1, i));
    draw();
  }
  function play(rewind = false) {
    if (!data.length || liveMode) return;
    stop();
    if (rewind || frame === getFrames().length - 1) frame = 0;
    playing = true;
    draw();
    const speed = Number($("speed").value),
      dt = data[0].dt_s || 0.02;
    start = performance.now() - (frame * dt * 1000) / speed;
    $("play").innerHTML = icon("pause");
    $("play").setAttribute("aria-label", "Ansicht anhalten");
    const loop = (t) => {
      if (!playing) return;
      const next = Math.min(
        getFrames().length - 1,
        Math.max(0, Math.floor(((t - start) * speed) / (dt * 1000))),
      );
      if (next !== frame) {
        frame = next;
        draw();
      }
      if (frame >= getFrames().length - 1) {
        stop();
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }
  function labels(items) {
    $("arm-labels").innerHTML = items
      .map(
        ([a, b, c]) =>
          '<div class="scene-label"><span class="letter">' +
          esc(a) +
          "</span><span><strong>" +
          esc(b) +
          "</strong><small>" +
          esc(c) +
          "</small></span></div>",
      )
      .join("");
  }
  function load(items, opts = {}) {
    stop();
    liveMode = false;
    pausedView = false;
    data = items;
    frame = Math.min(opts.index || 0, getFrames().length - 1);
    mode = opts.mode || (items.length === 2 ? "pair" : "single");
    source = opts.source || "Aufzeichnung";
    colors = opts.colors || [];
    $("instrument").hidden = false;
    $("poster").hidden = true;
    $("scene-loading").hidden = true;
    $("scrub").disabled = false;
    $("rewind").disabled = false;
    $("scrub").max = getFrames().length - 1;
    $("end").textContent = fmt(getFrames().at(-1).t_s, 2) + " s";
    rig.setMorphologies?.({ A: items[0].arm, B: items[1]?.arm || "B" });
    rig.setMode(mode, items[0].arm);
    chip(source);
    const hash = items[0].model_hash;
    $("scene-source").textContent =
      (opts.origin || "Rust · CPU / Referenzlauf") +
      (hash ? " · MLP #" + hash.slice(0, 8) : "");
    $("scene-source").title = hash ? "Eingefrorener Modellhash " + hash : "";

    $("scene-title").textContent = opts.title || "Simulationsraum";
    labels(
      opts.labels ||
        items.map((d) => [
          d.arm,
          "Arm " + d.arm,
          d.arm === "A" ? "Kompaktarm" : "Langarm",
        ]),
    );
    oldTrails = opts.ghost || {};
    rig.setTrails(ghost ? oldTrails : { A: [], B: [] }, true);
    trails();
    draw();
  }
  function live(snapshot, pause = false) {
    if (pausedView && !pause) return;
    if (!liveMode) {
      stop();
      mode = "single";
      liveArm = snapshot.arm;
      rig.setMorphologies?.({ A: "A", B: "B" });
      rig.setMode("single", liveArm);
      rig.setTrails({ A: [], B: [] });
      rig.setTrails({ A: [], B: [] }, true);
      liveMode = true;
    }
    const f = snapshot.frame;
    data = [
      {
        arm: snapshot.arm,
        target_m: snapshot.target_m,
        frames: [f],
        link_m: snapshot.arm === "A" ? [0.28, 0.23] : [0.32, 0.26],
      },
    ];
    frame = 0;
    rig.setFrame({
      [snapshot.arm]: {
        q: f.q_rad,
        target: snapshot.target_m,
        lengths: data[0].link_m,
      },
    });
    rig.renderNow();
    $("instrument").hidden = false;
    $("poster").hidden = true;
    $("scene-loading").hidden = true;
    $("scene-title").textContent = "Trainingswelt";
    chip(pausedView ? "Angehalten" : "Live");
    labels([
      [snapshot.arm, "Arm " + snapshot.arm, "Welt " + snapshot.world_seed],
    ]);
    $("now").textContent = fmt(f.t_s, 2);
    $("end").textContent = "3,00 s";
    $("scrub").max = 150;
    $("scrub").value = f.tick;
    $("scrub").style.setProperty("--progress", f.tick / 1.5 + "%");
    $("scrub").disabled = true;
    $("rewind").disabled = true;
    $("play").innerHTML = icon(pausedView ? "play" : "pause");
    $("play").setAttribute(
      "aria-label",
      pausedView ? "Zurück zu Live" : "Ansicht anhalten",
    );
    $("scene-source").textContent = "Rust-Worker · Welt " + snapshot.world_seed;
    updateInstruments(data, 0);
  }
  function pauseLive() {
    pausedView = !pausedView;
    chip(pausedView ? "Angehalten" : "Wartet auf Worker");
    $("play").innerHTML = icon(pausedView ? "play" : "pause");
    $("play").setAttribute(
      "aria-label",
      pausedView ? "Zurück zu Live" : "Ansicht anhalten",
    );
  }
  $("play").onclick = () =>
    liveMode ? pauseLive() : playing ? stop() : play();
  $("rewind").onclick = () => seek(0);
  $("scrub").oninput = (e) => seek(Number(e.target.value));
  $("speed").onchange = () => {
    if (playing) play();
  };
  $("trace").onclick = () => {
    showTrail = !showTrail;
    $("trace").setAttribute("aria-pressed", String(showTrail));
    trails();
  };
  $("camera").onchange = (e) => {
    rig.setCamera(e.target.value, mode === "single" ? liveArm : "A");
    scaleBar();
  };
  $("expand").onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await $("instrument").requestFullscreen();
    } catch {
      $("instrument").classList.toggle("enlarged");
    }
  };
  document.addEventListener("keydown", (e) => {
    if (
      $("instrument").hidden ||
      $("help").open ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      /INPUT|SELECT|TEXTAREA|BUTTON|A|SUMMARY/.test(e.target.tagName)
    )
      return;
    if (e.code === "Space") {
      e.preventDefault();
      $("play").click();
    }
    if (!liveMode && ["ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      seek(frame + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 10 : 1));
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && playing) stop();
  });
  return {
    rig,
    onFrame(listener) {
      frameListeners.add(listener);
      return () => frameListeners.delete(listener);
    },
    load,
    play,
    seek,
    stop,
    live,
    chip,
    labels,
    freeze: () => {
      if (liveMode) {
        if (!pausedView) pauseLive();
      } else stop();
    },
    resetCamera: () => {
      rig.resetCamera();
      $("camera").value = "overview";
    },
    setGhost: (v) => {
      ghost = v;
      rig.setTrails(v ? oldTrails : { A: [], B: [] }, true);
    },
    get index() {
      return frame;
    },
    get data() {
      return data;
    },
    get frozen() {
      return pausedView;
    },
    resetLive: () => {
      liveMode = false;
      pausedView = false;
    },
    armCamera: (preset, arm) => {
      rig.setCamera(preset, arm);
      $("camera").value = preset;
    },
  };
}
