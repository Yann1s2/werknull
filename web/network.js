import { fmt, icon } from "./ui.js";
export function networkPanel(container, frames, viewer) {
  container.innerHTML =
    '<div class="panel-head"><h2>' +
    icon("chip") +
    ' Netzaktivität</h2><span class="micro" data-tick></span></div><p>Die beiden verborgenen Schichten verarbeiten die aktuelle Beobachtung. Jedes Feld zeigt die Aktivierung eines Neurons zwischen −1 und +1.</p><div class="neurons"></div><div class="activation-scale"><span>−1 · negativ</span><i aria-hidden="true"></i><span>+1 · positiv</span></div><div class="spec"><span>Policy-Ausgabe · Schulter / Ellbogen</span><span class="value" data-actions></span></div><details><summary>Aktivierungen als Zahlen</summary><div class="tablewrap"><table><thead><tr><th>Neuron</th><th>Schicht 1</th><th>Schicht 2</th></tr></thead><tbody></tbody></table></div></details>';
  const grid = container.querySelector(".neurons"),
    table = container.querySelector("tbody"),
    rows = [];
  for (let j = 0; j < 2; j++) {
    const layer = document.createElement("div");
    layer.innerHTML = "<b>Schicht " + (j + 1) + "</b>";
    const pixels = document.createElement("div");
    pixels.className = "neuron-row";
    const cells = [];
    for (let i = 0; i < 24; i++) {
      const cell = document.createElement("i");
      pixels.append(cell);
      cells.push(cell);
    }
    layer.append(pixels);
    grid.append(layer);
    rows.push(cells);
  }
  let index = 0;
  const values = () => {
    const f = frames[index];
    table.innerHTML = f.first
      .map(
        (_, i) =>
          "<tr><td>" +
          String(i + 1) +
          "</td><td>" +
          fmt(f.first[i], 4) +
          "</td><td>" +
          fmt(f.second[i], 4) +
          "</td></tr>",
      )
      .join("");
  };
  container.querySelector("details").ontoggle = (e) => {
    if (e.target.open) values();
  };
  const color = (value) => {
    const neutral = [232, 234, 222],
      end = value >= 0 ? [201, 86, 43] : [54, 103, 128],
      x = Math.abs(value);
    return (
      "rgb(" +
      end
        .map((n, i) => Math.round(neutral[i] + (n - neutral[i]) * x))
        .join(",") +
      ")"
    );
  };
  const handler = (_, tick) => {
    const frame = frames[tick];
    if (!frame) return;
    index = tick;
    [frame.first, frame.second].forEach((layer, j) =>
      layer.forEach((x, i) => {
        rows[j][i].style.backgroundColor = color(x);
        rows[j][i].title = "Neuron " + (i + 1) + " · " + fmt(x, 4);
      }),
    );
    container.querySelector("[data-tick]").textContent = "Tick " + tick;
    container.querySelector("[data-actions]").textContent =
      frame.action.map((x) => fmt(x, 3)).join(" / ") + " (−1…+1)";
    if (container.querySelector("details").open) values();
  };
  handler(viewer.data, viewer.index);
  return viewer.onFrame(handler);
}
