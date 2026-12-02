// Orthographic CPU fallback for browsers without WebGL2.
// It consumes the same poses, shoulder-relative coordinates and component data.
import { stageLabels } from './annotations.js';

export function createDiagram(container, options = {}) {
  const canvas = document.createElement('canvas'),
    c = canvas.getContext('2d');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Orthografische Roboterzeichnung mit aktuellen Simulationswinkeln');
  Object.assign(canvas.style, {
    width: '100%',
    height: '100%',
    display: 'block',
    position: 'absolute',
    inset: '0',
  });
  container.append(canvas);
  const annotations = stageLabels(container, options.onPick);
  let mode = options.mode ?? 'pair',
    selected = options.arm ?? 'A',
    preset = 'overview',
    cameraArm = selected,
    explode = mode === 'exploded' ? 1 : 0,
    zoom = 1;
  const morph = { A: 'A', B: 'B' },
    frames = { A: null, B: null },
    tracks = [{}, {}],
    points = {},
    hits = [];
  let lastScale = 1;
  let w = 1,
    h = 1,
    pending = 0,
    disposed = false;
  const lengths = { A: [0.28, 0.23], B: [0.32, 0.26] },
    height = { A: 0.132, B: 0.147 };
  function invalidate() {
    if (!pending && !disposed) pending = requestAnimationFrame(draw);
  }
  function resize() {
    w = Math.max(1, container.clientWidth);
    h = Math.max(1, container.clientHeight);
    const px = Math.min(devicePixelRatio || 1, 1.75);
    canvas.width = w * px;
    canvas.height = h * px;
    c.setTransform(px, 0, 0, px, 0, 0);
    invalidate();
  }
  function line(a, b, width, color, dash = []) {
    c.beginPath();
    c.moveTo(...a);
    c.lineTo(...b);
    c.lineWidth = width;
    c.strokeStyle = color;
    c.setLineDash(dash);
    c.stroke();
    c.setLineDash([]);
  }
  function disc(x, y, r, fill, stroke) {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = fill;
    c.fill();
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = 0.8;
      c.stroke();
    }
  }
  function link(a, b, r1, r2, color) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = Math.hypot(dx, dy),
      u = -dy / l,
      v = dx / l;
    const grad = c.createLinearGradient(a[0] + u * r1, a[1] + v * r1, a[0] - u * r1, a[1] - v * r1);
    grad.addColorStop(0, color);
    grad.addColorStop(0.62, color);
    grad.addColorStop(1, '#8c9188');
    c.beginPath();
    c.moveTo(a[0] + u * r1, a[1] + v * r1);
    c.lineTo(b[0] + u * r2, b[1] + v * r2);
    c.lineTo(b[0] - u * r2, b[1] - v * r2);
    c.lineTo(a[0] - u * r1, a[1] - v * r1);
    c.closePath();
    c.fillStyle = grad;
    c.fill();
    c.lineWidth = 1;
    c.strokeStyle = '#545953';
    c.stroke();
  }
  function draw() {
    if (disposed) return;
    if (pending) cancelAnimationFrame(pending);
    pending = 0;
    c.clearRect(0, 0, w, h);
    const bg = c.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#ecece3');
    bg.addColorStop(1, '#d9dacf');
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    const pair = mode === 'pair',
      narrow = pair && w / h < 1.23;
    const ids = pair ? (narrow ? ['B', 'A'] : ['A', 'B']) : [selected];
    const s =
      preset === 'workspace'
        ? Math.min(w / (pair ? 2.06 : 1.25), h / 1.25) * zoom
        : Math.min(w / (pair ? (narrow ? 0.8 : 1.37) : 0.7), h / (narrow ? 0.86 : 0.59)) *
          zoom *
          (preset === 'shoulder' || preset === 'elbow' ? 1.6 : 1);
    lastScale = s;
    hits.length = 0;
    annotations.clear();
    for (let y = h * 0.5; y < h; y += Math.max(10, s * 0.043))
      for (let x = 5; x < w; x += Math.max(11, s * 0.05))
        disc(x + (y % 38) * 0.4, y, Math.max(0.6, s * 0.0012), '#a8ad9f');
    for (const id of ids) {
      const f = frames[id];
      if (!f) continue;
      const l = f.lengths ?? lengths[morph[id]],
        sh = height[morph[id]];
      let ox = w * 0.5 - s * 0.15,
        floor = h * 0.5 + s * 0.235;
      if (pair) {
        ox = narrow
          ? id === 'A'
            ? w * 0.22
            : w * 0.44
          : id === 'A'
            ? w * 0.5 - s * 0.523
            : w * 0.5 + s * 0.181;
        if (narrow) floor = id === 'A' ? h * 0.84 : h * 0.47;
      }
      if (preset === 'workspace') {
        ox = w * 0.5 + (pair ? (id === 'A' ? -0.37 : 0.36) * s : 0);
        floor = h * 0.5 + 0.14 * s;
      }
      if (preset === 'shoulder' || preset === 'elbow') {
        const focus = frames[cameraArm];
        const otherOffset = pair && id !== cameraArm ? (id === 'A' ? -s * 0.7 : s * 0.7) : 0;
        const fx =
          preset === 'elbow' && focus
            ? (focus.lengths ?? lengths[morph[cameraArm]])[0] * Math.cos(focus.q[0])
            : 0;
        const fy =
          preset === 'elbow' && focus
            ? (focus.lengths ?? lengths[morph[cameraArm]])[0] * Math.sin(focus.q[0])
            : 0;
        ox = w * 0.47 - fx * s + otherOffset;
        floor = h * 0.5 + (fy + height[morph[cameraArm]]) * s;
      }
      const at = (x, y) => [ox + s * x, floor - s * (y + sh)];
      const shPt = at(0, 0),
        el = at(l[0] * Math.cos(f.q[0]), l[0] * Math.sin(f.q[0]));
      const tip = [el[0] + s * l[1] * Math.cos(f.q[0] + f.q[1]), el[1] - s * l[1] * Math.sin(f.q[0] + f.q[1])],
        goal = at(...f.target);
      points[id] = Object.fromEntries(
        Object.entries({ shoulder: shPt, elbow: el, tip, target: goal }).map(([k, v]) => [
          k,
          { x: v[0], y: v[1] },
        ]),
      );
      c.save();
      c.translate(ox + s * 0.06, floor);
      c.scale(s * 0.18, s * 0.037);
      const shadow = c.createRadialGradient(0, 0, 0.05, 0, 0, 1);
      shadow.addColorStop(0, '#8a8d80');
      shadow.addColorStop(1, '#8a8d8000');
      c.fillStyle = shadow;
      c.fillRect(-1, -1, 2, 2);
      c.restore();
      for (let i = 0; i < 2; i++) {
        const path = tracks[i]?.[id] ?? [];
        if (path.length < 2) continue;
        c.beginPath();
        path.forEach(([x, y], j) => {
          const pp = at(x, y);
          j ? c.lineTo(...pp) : c.moveTo(...pp);
        });
        c.lineWidth = 1;
        c.strokeStyle = i ? '#79796d' : id === 'A' ? '#b86b3a' : '#476c75';
        c.setLineDash(i || id === 'B' ? [4, 3] : []);
        c.stroke();
        c.setLineDash([]);
      }
      c.fillStyle = '#777b72';
      c.fillRect(ox - s * 0.113, floor - s * 0.018, s * 0.226, s * 0.018);
      c.fillStyle = '#393f3d';
      c.fillRect(ox - s * 0.075, floor - s * 0.05, s * 0.15, s * 0.032);
      link([ox, floor - s * 0.05], shPt, s * 0.06, s * 0.035, '#b5b7aa');
      link(
        shPt,
        el,
        s * (morph[id] === 'A' ? 0.045 : 0.051),
        s * 0.028,
        morph[id] === 'A' ? '#d6d5c7' : '#798079',
      );
      line(
        [shPt[0] * 0.72 + el[0] * 0.28, shPt[1] * 0.72 + el[1] * 0.28],
        [shPt[0] * 0.22 + el[0] * 0.78, shPt[1] * 0.22 + el[1] * 0.78],
        Math.max(1, s * 0.006),
        '#9c9e92',
      );
      const wrist = [el[0] * 0.24 + tip[0] * 0.76, el[1] * 0.24 + tip[1] * 0.76];
      link(el, wrist, s * 0.033, s * 0.016, '#d2d1c4');
      link(wrist, tip, s * 0.018, s * 0.005, '#414744');
      for (const [joint, pt, r] of [
        [0, shPt, s * (morph[id] === 'A' ? 0.047 : 0.052)],
        [1, el, s * 0.0345],
      ]) {
        for (const [factor, col] of [
          [1.08, '#3d4340'],
          [1, '#afb3a8'],
          [0.91, morph[id] === 'A' ? '#c6c7bb' : '#4f5652'],
          [0.7, '#898e85'],
          [0.64, '#c6c9be'],
          [0.51, '#424844'],
          [0.18, '#a6afa6'],
        ])
          disc(...pt, r * factor, col);
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          disc(pt[0] + r * 0.8 * Math.cos(a), pt[1] + r * 0.8 * Math.sin(a), r * 0.046, '#484d46');
        }
        hits.push({ x: pt[0], y: pt[1], r: Math.max(13, r), arm: id, joint, part: 'encoder' });
      }
      if (mode === 'exploded' && explode > 0) {
        const parts = {};
        const kinds = ['motor', 'magnet', 'gear', 'encoder'],
          colors = ['#343b38', '#a98f5e', '#9ea49b', '#59685c'];
        kinds.forEach((part, i) => {
          const t = (i + 1) * s * 0.06 * explode,
            px = shPt[0] + t,
            py = shPt[1] - t * 0.24;
          disc(px, py, s * 0.029, colors[i], '#666e64');
          disc(px, py, s * 0.011, '#bcc0b4');
          parts[part] = { x: px, y: py };
          hits.push({ x: px, y: py, r: Math.max(12, s * 0.03), arm: id, joint: 0, part });
        });
        if (preset === 'shoulder' && explode > 0.15) annotations.draw(parts, id, w, h);
      }
      if (mode !== 'exploded') {
        line(goal, [goal[0], floor], 0.8, '#999786', [3, 4]);
        c.fillStyle =
          { blau: '#326d9d', blue: '#326d9d', gelb: '#e6aa03', yellow: '#e6aa03' }[f.color] ??
          (/^#[0-9a-f]{6}$/i.test(f.color) ? f.color : '#ee672c');
        c.fillRect(goal[0] - s * 0.01, goal[1] - s * 0.01, s * 0.02, s * 0.02);
      }
      line([ox - s * 0.025, floor + 4], [ox + s * 0.025, floor + 4], 1, '#686d64');
      c.fillStyle = '#535950';
      c.font = '10px monospace';
      c.fillText('50 mm', ox - s * 0.025, floor + 16);
    }
  }
  function click(e) {
    const b = canvas.getBoundingClientRect(),
      x = e.clientX - b.left,
      y = e.clientY - b.top;
    const item = hits.toReversed().find((v) => Math.hypot(v.x - x, v.y - y) < v.r);
    if (item)
      options.onPick?.({
        arm: item.arm,
        joint: item.joint,
        part: item.part,
        clientX: e.clientX,
        clientY: e.clientY,
      });
  }
  canvas.addEventListener('click', click);
  const obs = new ResizeObserver(resize);
  obs.observe(container);
  resize();
  return {
    engine: '2D',
    setFrame(data) {
      for (const id of ['A', 'B']) {
        const f = data?.[id],
          q = f?.q ?? f?.q_rad,
          t = f?.target ?? f?.target_m;
        if (
          Array.isArray(q) &&
          q.length === 2 &&
          q.every(Number.isFinite) &&
          Array.isArray(t) &&
          t.length === 2 &&
          t.every(Number.isFinite)
        )
          frames[id] = { q: [...q], target: [...t], lengths: f.lengths ?? f.link_m, color: f.color };
      }
      invalidate();
    },
    setMorphologies(mapping) {
      for (const [id, value] of Object.entries(mapping ?? {}))
        if (lengths[id] && lengths[value]) {
          morph[id] = value;
          if (frames[id]) frames[id].lengths = lengths[value];
        }
      invalidate();
    },
    setMode(m, id = selected) {
      mode = m;
      selected = id;
      if (m !== 'pair') cameraArm = id;
      if (mode === 'exploded' && !explode) explode = 1;
      invalidate();
    },
    setTrails(p, ghost = false) {
      const bounded = {};
      for (const id of ['A', 'B']) {
        const src = p?.[id];
        if (!Array.isArray(src)) continue;
        const count = Math.min(src.length, 1300);
        bounded[id] = Array.from(
          { length: count },
          (_, i) => src[Math.floor((i * (src.length - 1)) / Math.max(1, count - 1))],
        )
          .filter((v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite))
          .map((v) => [...v]);
      }
      tracks[ghost ? 1 : 0] = bounded;
      invalidate();
    },
    setCamera(to, id = selected) {
      preset = to;
      cameraArm = id;
      zoom = 1;
      invalidate();
      options.onCameraChange?.(to);
    },
    setExplode(f) {
      explode = Math.min(1, Math.max(0, f));
      invalidate();
    },
    resetCamera() {
      preset = 'overview';
      zoom = 1;
      invalidate();
    },
    setZoom(f) {
      zoom = Math.max(0.55, Math.min(3, f));
      invalidate();
    },
    renderNow: draw,
    scalePixels(mm = 100) {
      draw();
      return mm * 0.001 * lastScale;
    },
    renderStats() {
      return { engine: '2D' };
    },
    getPhysicalTip(id = 'A') {
      const f = frames[id];
      if (!f) return null;
      const l = f.lengths ?? lengths[morph[id]],
        a = f.q[0],
        b = a + f.q[1];
      return [l[0] * Math.cos(a) + l[1] * Math.cos(b), l[0] * Math.sin(a) + l[1] * Math.sin(b)];
    },
    getScreenPoints(id = 'A') {
      draw();
      return points[id] ?? null;
    },
    dispose() {
      disposed = true;
      obs.disconnect();
      if (pending) cancelAnimationFrame(pending);
      canvas.removeEventListener('click', click);
      annotations.dispose();
      canvas.remove();
    },
  };
}
