const lines = {
  cube: '<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7 4.8l9 5"/>',
  play: '<path d="m7 4 13 8-13 8z" fill="currentColor" stroke-width="0"/>',
  pause: '<path d="M7 4v16m10-16v16" stroke-width="4"/>',
  rewind: '<path d="m17 5-10 7 10 7zM5 4v16"/>',
  camera:
    '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="3.5"/>',
  expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  path: '<path d="M3 17c5 0 3-9 8-9s3 9 8 9"/><circle cx="3" cy="17" r="1.5"/><circle cx="20" cy="17" r="1.5"/>',
  book: '<path d="M3 4h6q3 0 3 3 0-3 3-3h6v15h-6q-3 0-3 2-1-2-4-2H3zM12 7v14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-11v1"/>',
  chart: '<path d="M3 4v16h18M5 14l4-5 4 4 7-8"/>',
  chip: '<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/><rect x="9" y="9" width="6" height="6"/>',
  compare: '<path d="M3 7h16m-3-3 4 3-4 3M21 17H5m3-3-4 3 4 3"/>',
  wrench:
    '<path d="M19 3a6 6 0 0 0-7 7l-8 8a2 2 0 0 0 3 3l8-8a6 6 0 0 0 7-7l-4 4-4-4z"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  focus:
    '<circle cx="12" cy="12" r="6"/><path d="M12 1v6m0 10v6M1 12h6m10 0h6"/>',
  layers: '<path d="m12 3 10 5-10 5-10-5zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  flask: '<path d="M8 3h8m-6 0v6l-6 10q0 2 2 2h12q2 0 2-2L14 9V3M7 15h10"/>',
  grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
  file: '<path d="M5 2h9l5 5v15H5zM14 2v6h5M8 12h8m-8 4h6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
};
export const icon = (k) =>
  '<svg aria-hidden="true" class="icon" viewBox="0 0 24 24">' +
  (lines[k] || "") +
  "</svg>";
export const hydrate = (root = document) =>
  root
    .querySelectorAll("[data-icon]")
    .forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
export const $ = (id) => document.getElementById(id);
export const fmt = (n, dp = 1) =>
  Number.isFinite(n)
    ? n
        .toLocaleString("de-CH", {
          minimumFractionDigits: dp,
          maximumFractionDigits: dp,
        })
        .replace(".", ",")
    : "–";
export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export function spec(name, val) {
  return (
    '<div class="spec"><span class="name">' +
    name +
    '</span><span class="value">' +
    val +
    "</span></div>"
  );
}
export function title(kicker, name, desc, actions = "") {
  return (
    '<div class="intro"><div><div class="eyebrow"><i class="square"></i> <span>Robotiklabor</span> <span class="slash">/</span><span>' +
    kicker +
    "</span></div><h1>" +
    name +
    "</h1><p>" +
    desc +
    "</p></div>" +
    (actions ? '<div class="intro-actions">' + actions + "</div>" : "") +
    "</div>"
  );
}
export function download(name, data, mime = "application/json") {
  const a = document.createElement("a"),
    url = URL.createObjectURL(
      new Blob(
        [typeof data === "string" ? data : JSON.stringify(data, null, 2)],
        { type: mime },
      ),
    );
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
export async function json(url, init) {
  const privateRequest = typeof url === "string" && url.startsWith("/api/");
  const options =
    privateRequest && !init?.signal
      ? {
          ...init,
          signal: AbortSignal.timeout(init?.method === "POST" ? 8000 : 2800),
        }
      : init;
  const r = await fetch(url, options);
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => ({}))).error ||
        "Datenzugriff fehlgeschlagen (" + r.status + ").",
    );
  return r.json();
}
export function popup(html) {
  $("help-body").innerHTML = html;
  $("help").showModal();
}
