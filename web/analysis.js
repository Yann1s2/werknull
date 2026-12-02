import { $, fmt, esc, icon, spec } from "./ui.js";
const channels = {
  error: ["Zielabstand", "mm", (f) => f.error_mm],
  encoder: ["Encoder", "°", (f, j) => (f.encoder_rad[j] * 180) / Math.PI],
  torque: ["Ist-Moment", "Nm", (f, j) => f.delivered_nm[j]],
};
export function chartPanel() {
  return (
    '<section class="panel"><div class="panel-head"><h2>' +
    icon("chart") +
    ' Messkurven</h2><label><select class="plain-select" id="channel" aria-label="Messgrösse"><option value="error">Zielabstand</option><option value="encoder">Encoder</option><option value="torque">Ist-Moment</option></select></label></div><div class="legend" id="legend"></div><canvas class="chartbox" id="chart" aria-label="Messkurven über die gemeinsame Simulationszeit"></canvas><div class="inline"><button class="btn small" id="peak">' +
    icon("focus") +
    'Grösste Abweichung</button><span id="peak-value" class="muted"></span></div><details id="chart-table"><summary>Messwerte als Tabelle</summary><div class="tablewrap" id="tabular"></div></details></section>'
  );
}
export function inspectorPanel() {
  return (
    '<section class="panel diagnostic" id="diagnostic"><div class="panel-head"><h2>' +
    icon("focus") +
    ' Gelenkinspektion</h2><span id="selected-tick" class="micro"></span></div><div class="inline"><label>Maschine <select id="inspect-arm" class="plain-select" aria-label="Maschine für Gelenkinspektion"><option value="0">A</option><option value="1">B</option></select></label><label>Gelenk <select id="inspect-joint" class="plain-select" aria-label="Gelenk"><option value="0">Schulter</option><option value="1">Ellbogen</option></select></label></div><div id="joint-spec"></div><div class="inline"><button id="probe-open" class="btn small">Messsonde in Szene</button><button id="joint-experiment" class="btn small">Antrieb prüfen</button></div></section>'
  );
}
const channelsReady = () =>
  Object.hasOwn(channels, $("channel")?.value || "error");
export function analysis(v) {
  let cached = null,
    selected = 0,
    joint = 0,
    channel = "error",
    index = 0,
    labels = ["Arm A", "Arm B"];
  let probe = false;
  function closeProbe() {
    probe = false;
    $("probe").hidden = true;
  }
  $("probe-close").onclick = closeProbe;
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeProbe();
  });
  const bind = (names = ["Arm A", "Arm B"]) => {
    closeProbe();
    labels = names;
    cached = null;
    selected = Math.min(selected, labels.length - 1);
    if ($("probe-open"))
      $("probe-open").onclick = () => {
        const slot = selected ? "B" : "A";
        pick({ arm: slot, joint });
        $("instrument").scrollIntoView({ block: "center" });
      };
    if ($("joint-experiment"))
      $("joint-experiment").onclick = () =>
        window.dispatchEvent(
          new CustomEvent("werknull-motor", {
            detail: { arm: v.data[selected]?.arm || "A" },
          }),
        );
    if ($("channel")) {
      $("channel").value = channel;
      $("channel").onchange = (e) => {
        channel = e.target.value;
        update(v.data, v.index);
      };
    }
    if ($("inspect-arm")) {
      $("inspect-arm").innerHTML = labels
        .map((s, i) => '<option value="' + i + '">' + esc(s) + "</option>")
        .join("");
      $("inspect-arm").value = selected;
      $("inspect-joint").value = joint;
      $("inspect-arm").onchange = (e) => {
        selected = +e.target.value;
        update(v.data, v.index);
      };
      $("inspect-joint").onchange = (e) => {
        joint = +e.target.value;
        update(v.data, v.index);
      };
    }
    if ($("chart-table"))
      $("chart-table").ontoggle = () => {
        if ($("chart-table").open) table();
      };
    if ($("peak"))
      $("peak").onclick = () => {
        if (!cached?.[1]) return;
        const p = peak();
        v.seek(p[0]);
        $("peak-value").textContent =
          "Δ " + fmt(p[1]) + " " + channels[channel][1];
      };
    if ($("chart"))
      $("chart").onclick = (e) => {
        const r = e.target.getBoundingClientRect();
        v.seek(
          Math.round(
            Math.max(
              0,
              Math.min(1, (e.clientX - r.left - 42) / (r.width - 52)),
            ) *
              (cached?.[0].frames.length - 1),
          ),
        );
      };
    if ($("legend"))
      $("legend").innerHTML = labels
        .map(
          (s, i) =>
            '<span><i class="' + (i ? "b" : "") + '"></i>' + esc(s) + "</span>",
        )
        .join("");
    if (v.data.length) update(v.data, v.index);
  };
  function peak() {
    let pos = 0,
      max = -1;
    const fn = channels[channel][2];
    for (let i = 0; i < cached[0].frames.length; i++) {
      const delta = Math.abs(
        fn(cached[0].frames[i], joint) - fn(cached[1].frames[i], joint),
      );
      if (delta > max) {
        max = delta;
        pos = i;
      }
    }
    return [pos, max];
  }
  function table() {
    if (!cached?.length || !$("tabular")) return;
    const [name, unit, fn] = channels[channel];
    $("tabular").innerHTML =
      "<table><thead><tr><th>Zeit (s)</th>" +
      cached
        .map(
          (_, i) =>
            "<th>" +
            esc(labels[i] || "Arm") +
            " · " +
            name +
            " (" +
            unit +
            ")</th>",
        )
        .join("") +
      "</tr></thead><tbody>" +
      cached[0].frames
        .map(
          (f, i) =>
            "<tr><td>" +
            fmt(f.t_s, 2) +
            "</td>" +
            cached
              .map(
                (d) =>
                  '<td class="num">' +
                  fmt(fn(d.frames[i] || f, joint), 2) +
                  "</td>",
              )
              .join("") +
            "</tr>",
        )
        .join("") +
      "</tbody></table>";
  }
  function update(data, tick) {
    if (!data?.length || !channelsReady()) return;
    const changed = data !== cached;
    cached = data;
    index = tick;
    const item = data[Math.min(selected, data.length - 1)],
      f = item.frames[tick];
    if (!f) return;
    if ($("selected-tick")) {
      $("selected-tick").textContent = "Tick " + f.tick;
      $("joint-spec").innerHTML =
        spec("Sollmoment", fmt(f.requested_nm[joint], 2) + " Nm") +
        spec("Geliefertes Moment", fmt(f.delivered_nm[joint], 2) + " Nm") +
        spec(
          "Encoderwert",
          fmt((f.encoder_rad[joint] * 180) / Math.PI, 2) + " °",
        ) +
        spec("Wahrer Winkel", fmt((f.q_rad[joint] * 180) / Math.PI, 2) + " °");
    }
    if (probe) {
      const name = joint ? "Ellbogen" : "Schulter",
        slot = data.length === 1 ? item.arm : selected ? "B" : "A";
      $("probe-name").textContent =
        (labels[selected] || "Arm " + item.arm) + " · " + name;
      $("probe-tick").textContent =
        "Tick " + f.tick + " / " + fmt(f.t_s, 2) + " s";
      $("probe-values").innerHTML =
        spec("Soll", fmt(f.requested_nm[joint], 2) + " Nm") +
        spec("Ist", fmt(f.delivered_nm[joint], 2) + " Nm") +
        spec("Encoder", fmt((f.encoder_rad[joint] * 180) / Math.PI, 2) + " °");
      const points = v.rig.getScreenPoints?.(slot),
        pos = points?.[joint ? "elbow" : "shoulder"];
      if (pos) {
        const box = $("viewport"),
          popover = $("probe");
        popover.style.left =
          Math.max(
            5,
            Math.min(box.clientWidth - popover.offsetWidth - 5, pos.x + 17),
          ) + "px";
        popover.style.top =
          Math.max(
            8,
            Math.min(
              box.clientHeight - popover.offsetHeight - 8,
              pos.y - popover.offsetHeight / 2,
            ),
          ) + "px";
      }
    }
    if (changed && $("chart-table")?.open) table();
    if ($("chart")) {
      const canvas = $("chart"),
        w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(2, devicePixelRatio),
        ctx = canvas.getContext("2d");
      if (
        canvas.width !== Math.round(w * dpr) ||
        canvas.height !== Math.round(h * dpr)
      ) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const [, unit, fn] = channels[channel],
        series = data.map((d) => d.frames.map((f) => fn(f, joint))),
        values = series.flat(),
        min = Math.min(0, ...values),
        max = Math.max(1, ...values),
        range = max - min || 1,
        step = Math.pow(10, Math.floor(Math.log10(range))) / 2;
      const lo = Math.floor(min / step) * step,
        hi = Math.ceil(max / step) * step,
        left = 44,
        right = w - 11,
        top = 16,
        bottom = h - 24;
      const x = (i) =>
          left + ((right - left) * i) / Math.max(1, series[0].length - 1),
        y = (value) => bottom - ((value - lo) / (hi - lo)) * (bottom - top);
      ctx.font = '11px "IBM Plex Mono",monospace';
      ctx.fillStyle = "#61695d";
      ctx.strokeStyle = "#dfe3d7";
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const val = lo + ((hi - lo) * i) / 3,
          yy = y(val);
        ctx.beginPath();
        ctx.moveTo(left, yy);
        ctx.lineTo(right, yy);
        ctx.stroke();
        ctx.textAlign = "right";
        ctx.fillText(fmt(val, Math.abs(hi) < 10 ? 1 : 0), left - 6, yy + 3);
      }
      ctx.textAlign = "left";
      ctx.fillText(unit, 0, 11);
      for (let i = 0; i < 4; i++) {
        ctx.textAlign = i === 3 ? "right" : "center";
        ctx.fillText(
          fmt(((data[0].frames.at(-1)?.t_s || 0) * i) / 3, 1) + " s",
          left + ((right - left) * i) / 3,
          h - 3,
        );
      }
      series.forEach((s, i) => {
        ctx.beginPath();
        ctx.strokeStyle = i ? "#426f82" : "#d05a2c";
        ctx.lineWidth = 2.5;
        ctx.setLineDash(i ? [6, 4] : []);
        s.forEach((n, j) => {
          if (j === 0) ctx.moveTo(x(j), y(n));
          else {
            if (channel === "encoder") ctx.lineTo(x(j), y(s[j - 1]));
            ctx.lineTo(x(j), y(n));
          }
        });
        ctx.stroke();
      });
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = "#6b7264";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x(tick), top);
      ctx.lineTo(x(tick), bottom);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < series.length; i++) {
        ctx.fillStyle = i ? "#426f82" : "#d05a2c";
        ctx.beginPath();
        ctx.arc(x(tick), y(series[i][tick]), 3.2, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  }
  function pick({ arm, joint: j }) {
    v.freeze();
    selected = v.data.length === 1 ? 0 : arm === "B" ? 1 : 0;
    joint = Number(j) === 1 ? 1 : 0;
    if ($("inspect-arm")) {
      probe = true;
      $("probe").hidden = false;
      $("inspect-arm").value = selected;
      $("inspect-joint").value = joint;
      update(v.data, v.index);
    }
  }
  window.addEventListener("resize", () => {
    if (cached && $("chart")) update(cached, index);
  });
  return {
    bind,
    update,
    pick,
    closeProbe,
    setChannel: (c) => {
      channel = c;
      if ($("channel")) $("channel").value = c;
      update(v.data, v.index);
    },
  };
}
