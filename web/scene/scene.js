import * as T from './vendor/three.module.min.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { makeArm, makePalette, lengths, shoulderHeights, disposeObject } from './model.js';
import { stageLabels } from './annotations.js';
import { makeBreadboard } from './table.js';
import { createDiagram } from './diagram.js';

const PI = Math.PI;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const goalColors = { orange: 0xff5b16, blue: 0x216ca2, blau: 0x216ca2, gelb: 0xeaae05, yellow: 0xeaae05 };
const goalColor = (value) =>
  goalColors[value] ?? (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : goalColors.orange);
const hasPair = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);

function benchTexture(renderer) {
  const size = 256,
    canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d');
  c.fillStyle = '#bec1b3';
  c.fillRect(0, 0, size, size);
  // The tile is 200 mm square, with threaded mounting holes on a 50 mm pitch.
  // Seeded texture grain is decorative; episode randomness stays in the simulator.
  let noise = 987629;
  function next() {
    noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
    return noise / 4294967296;
  }
  for (let i = 0; i < 2900; i++) {
    c.fillStyle = i % 2 ? 'rgba(57,61,54,.027)' : 'rgba(255,255,249,.12)';
    c.fillRect(next() * size, next() * size, 1 + next() * 7, 1);
  }
  for (let x = 32; x < size; x += 64)
    for (let y = 32; y < size; y += 64) {
      const shade = c.createRadialGradient(x - 0.7, y - 0.8, 0.3, x, y, 3.85);
      shade.addColorStop(0, '#77796e');
      shade.addColorStop(0.41, '#777b70');
      shade.addColorStop(0.56, '#a7a99d');
      shade.addColorStop(0.77, '#dee0d4');
      shade.addColorStop(0.91, '#b5b8ab');
      shade.addColorStop(1, '#bec1b3');
      c.fillStyle = shade;
      c.beginPath();
      c.arc(x, y, 3.85, 0, PI * 2);
      c.fill();
    }
  const texture = new T.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.repeat.set(40, 40);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}

function contactTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d'),
    g = c.createRadialGradient(64, 64, 1, 64, 64, 64);
  g.addColorStop(0, 'rgba(43,45,38,.62)');
  g.addColorStop(0.28, 'rgba(45,46,39,.49)');
  g.addColorStop(0.56, 'rgba(49,49,42,.24)');
  g.addColorStop(0.8, 'rgba(54,55,46,.065)');
  g.addColorStop(1, 'rgba(54,55,46,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

function contactBoardTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const c = canvas.getContext('2d');
  // Layered rounded rectangles provide a near contact core and progressively
  // wider penumbra. This ambient component complements the directional shadow.
  for (let i = 36; i >= 0; i--) {
    const t = i / 36;
    c.fillStyle = 'rgba(35,40,32,' + (0.01 + 0.034 * (1 - t)) + ')';
    c.beginPath();
    c.roundRect(54 - i, 40 - i * 0.75, 398 + i * 2, 171 + i * 1.5, 10 + i * 0.6);
    c.fill();
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

function makeContact(root, material, width, depth, x, z) {
  const mesh = new T.Mesh(new T.PlaneGeometry(width, depth), material);
  mesh.position.set(x, 0.0008, z);
  mesh.rotation.x = -PI / 2;
  root.add(mesh);
  return mesh;
}

function goalMarker(p) {
  const g = new T.Group();
  const cube = new T.Mesh(new T.BoxGeometry(0.019, 0.019, 0.019), p.goal.clone());
  const occluded = new T.Mesh(
    cube.geometry,
    new T.MeshBasicMaterial({
      color: 0xf76a25,
      depthTest: true,
      depthWrite: false,
      depthFunc: T.GreaterDepth,
      transparent: true,
      opacity: 0.36,
    }),
  );
  occluded.renderOrder = 3;
  g.add(occluded);
  cube.castShadow = true;
  // Axis-parallel target (cube center equals the simulator's target).
  g.add(cube);
  const axes = [];
  const e = 0.021,
    d = 0.007;
  for (const sign of [-1, 1])
    for (const s2 of [-1, 1]) {
      const x = e * sign,
        y = e * s2;
      axes.push(x - sign * d, y, 0, x, y, 0, x, y, 0, x, y - s2 * d, 0);
    }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(axes, 3));
  const brackets = new T.LineSegments(
    geo,
    new T.LineBasicMaterial({
      color: 0xb54d23,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
    }),
  );
  // The four registration marks remain readable when the physical target lies
  // behind a link. The solid cube itself keeps ordinary depth occlusion.
  brackets.renderOrder = 4;
  g.add(brackets);
  const dropMat = new T.LineDashedMaterial({
    color: 0x726d58,
    dashSize: 0.008,
    gapSize: 0.007,
    transparent: true,
    opacity: 0.47,
  });
  const drop = new T.Line(
    new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3(0, -1, 0)]),
    dropMat,
  );
  g.add(drop);
  const foot = new T.Group(),
    ring = new T.Mesh(
      new T.RingGeometry(0.015, 0.0159, 36),
      new T.MeshBasicMaterial({ color: 0x928572, transparent: true, opacity: 0.63, side: T.DoubleSide }),
    );
  ring.rotation.x = -PI / 2;
  foot.add(ring);
  const seat = new T.Mesh(new T.CylinderGeometry(0.022, 0.028, 0.009, 32), p.edge);
  seat.position.y = 0.0045;
  seat.castShadow = seat.receiveShadow = true;
  foot.add(seat);
  const inset = new T.Mesh(new T.CylinderGeometry(0.0185, 0.019, 0.002, 32), p.case);
  inset.position.y = 0.01;
  foot.add(inset);
  const head = new T.Mesh(new T.CylinderGeometry(0.0095, 0.012, 0.0025, 32), p.silver);
  head.position.y = 0.012;
  foot.add(head);
  g.add(foot);
  return { root: g, cube, occluded, brackets, drop, foot };
}

function trace(dashed, ghost) {
  const mat =
    dashed || ghost
      ? new T.LineDashedMaterial({
          color: ghost ? 0x605e51 : 0x335e68,
          dashSize: 0.007,
          gapSize: 0.0047,
          transparent: true,
          opacity: ghost ? 0.45 : 0.92,
        })
      : new T.LineBasicMaterial({ color: 0xc55728, transparent: true, opacity: 0.94 });
  const points = new Float32Array(1300 * 3),
    geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(points, 3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute(
    'lineDistance',
    new T.BufferAttribute(new Float32Array(1300), 1).setUsage(T.DynamicDrawUsage),
  );
  geo.setDrawRange(0, 0);
  const line = new T.Line(geo, mat);
  line.frustumCulled = false;
  return line;
}

function updateTrace(line, path, offset) {
  const p = line.geometry.getAttribute('position'),
    d = line.geometry.getAttribute('lineDistance');
  const coords = Array.isArray(path) ? path : [];
  const count = Math.min(p.count, coords.length);
  let last = null,
    traveled = 0,
    n = 0;
  for (let i = 0; i < count; i++) {
    const xy = coords[Math.floor((i * (coords.length - 1)) / Math.max(count - 1, 1))];
    if (!hasPair(xy)) continue;
    if (last) traveled += Math.hypot(xy[0] - last[0], xy[1] - last[1]);
    p.setXYZ(n, xy[0], xy[1] + offset, 0.001);
    d.setX(n, traveled);
    last = xy;
    n++;
  }
  p.needsUpdate = d.needsUpdate = true;
  line.geometry.setDrawRange(0, n);
}

function getPose(frame) {
  if (!frame) return null;
  const q = frame.q ?? frame.q_rad,
    target = frame.target ?? frame.target_m,
    link = frame.lengths ?? frame.link_m;
  if (!hasPair(q) || !hasPair(target)) return null;
  return {
    q,
    target,
    color: frame.color ?? 'orange',
    lengths: hasPair(link) && link.every((x) => x > 0.04 && x < 1) ? link : null,
  };
}

export function createScene(container, options = {}) {
  if (!(container instanceof HTMLElement)) throw new TypeError('Der Viewer benötigt ein HTML-Element.');
  const canvas = document.createElement('canvas');
  canvas.setAttribute(
    'aria-label',
    'Roboteransicht. Ziehen dreht die Kamera. Gelenke lassen sich durch Anklicken untersuchen.',
  );
  canvas.setAttribute('role', 'img');
  Object.assign(canvas.style, {
    width: '100%',
    height: '100%',
    display: 'block',
    touchAction: 'pan-y',
    position: 'absolute',
    inset: '0',
    cursor: 'grab',
  });
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  container.append(canvas);
  let renderer;
  try {
    renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'low-power',
      preserveDrawingBuffer: false,
    });
  } catch {
    canvas.remove();
    return createDiagram(container, options);
  }
  let mode = options.mode ?? 'pair',
    selected = options.arm ?? 'A';
  let disposed = false,
    pending = 0,
    width = 1,
    height = 1,
    explode = mode === 'exploded' ? 1 : 0;
  let cameraPreset = 'overview',
    cameraArm = selected,
    yaw = -0.25,
    pitch = 0.265,
    zoom = 1;
  const world = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
  const center = new T.Vector3(),
    towards = new T.Vector3();
  const annotations = stageLabels(container, options.onPick);
  const mats = makePalette();
  world.background = new T.Color(0xd3d5c8);
  world.fog = new T.FogExp2(0xd3d5c8, 0.072);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.87;
  const pmrem = new T.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  // Negative fill on two studio walls keeps graphite housings and brushed bevels
  // distinct while the emissive panels supply broad reflection highlights.
  room.children[1].material.color.set(0x9b9e96);
  room.children[2].material.color.set(0x50544f);
  room.children[0].intensity = 670;
  // A front strip-box and a broad side bounce card create identifiable reflections
  // across machined surfaces. They are part of the environment bake only.
  const softBox = (xyz, scale, level, tint) => {
    const card = new T.Mesh(
      new T.BoxGeometry(1, 1, 1),
      new T.MeshBasicMaterial({ color: new T.Color(tint).multiplyScalar(level) }),
    );
    card.position.fromArray(xyz);
    card.scale.fromArray(scale);
    room.add(card);
  };
  softBox([4.7, 0.7, 12.5], [7.1, 10, 0.15], 3.25, 0xfffcf2);
  softBox([-11.8, 4.5, 1.5], [0.15, 11, 7], 1.8, 0xe5eff4);
  const env = pmrem.fromScene(room, 0.025);
  world.environment = env.texture;
  world.environmentIntensity = 0.78;
  room.dispose();
  pmrem.dispose();
  const sky = new T.HemisphereLight(0xfefff5, 0x5c6359, 0.39);
  world.add(sky);
  const key = new T.DirectionalLight(0xfff5e2, 2.5);
  key.position.set(-0.95, 1.65, 1.5);
  key.castShadow = true;
  world.add(key);
  key.shadow.mapSize.set(1536, 1536);
  Object.assign(key.shadow.camera, { left: -1.06, right: 1.06, top: 0.81, bottom: -0.81, near: 0.4, far: 5 });
  key.shadow.normalBias = 0.00065;
  key.shadow.bias = -0.0001;
  key.shadow.radius = 4.5;
  const rim = new T.DirectionalLight(0xe3edf2, 0.78);
  rim.position.set(0.7, 0.8, -1.6);
  world.add(rim);
  const deskMap = benchTexture(renderer),
    contactMap = contactTexture();
  const floorMat = new T.MeshStandardMaterial({ map: deskMap, roughness: 0.86, metalness: 0.13 });
  const floor = new T.Mesh(new T.PlaneGeometry(8, 8), floorMat);
  floor.rotation.x = -PI / 2;
  floor.position.y = -0.018;
  floor.receiveShadow = true;
  world.add(floor);
  const boardMap = contactBoardTexture();
  const contactMat = new T.MeshBasicMaterial({
    map: contactMap,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const arms = {};
  for (const id of ['A', 'B']) {
    const root = new T.Group();
    world.add(root);
    const model = makeArm(id, mats);
    const target = goalMarker(mats);
    const path = trace(id === 'B', false),
      ghost = trace(true, true);
    const board = makeBreadboard();
    root.add(model.base, target.root, path, ghost, board);
    makeContact(root, contactMat, 0.31, 0.227, 0.001, 0.001);
    const boardMat = contactMat.clone();
    boardMat.map = boardMap;
    boardMat.opacity = 0.74;
    const boardShadow = makeContact(root, boardMat, 0.72, 0.38, 0.15, -0.004);
    boardShadow.position.y = -0.0176;
    const projected = makeContact(root, contactMat.clone(), 0.34, 0.13, 0.09, 0.01);
    projected.material.opacity = 0.26;
    arms[id] = { root, model, board, morph: id, target, path, ghost, projected, pose: null };
  }
  // The scene starts empty until the first real frame arrives.
  const pickRay = new T.Raycaster();
  function active(id) {
    return mode === 'pair' || id === selected;
  }
  function arrange() {
    const cutaway = cameraPreset === 'workspace';
    floor.visible = !cutaway;
    const narrow = mode === 'pair' && width / height < 1.23 && !cutaway;
    for (const [id, item] of Object.entries(arms)) {
      item.root.visible = active(id) && !!item.pose;
      for (const mesh of item.root.children)
        if (mesh !== item.model.base && mesh !== item.target.root && mesh !== item.path && mesh !== item.ghost)
          mesh.visible = !cutaway;
      item.target.foot.visible = !cutaway;
      item.target.drop.visible = !cutaway;
      item.target.root.visible = item.path.visible = item.ghost.visible = mode !== 'exploded';
      const dx = mode === 'pair' ? (id === 'A' ? -0.37 : 0.36) : 0;
      // On portrait displays both full rigs stay visible. The rear fixture is physically
      // offset on the tabletop; its own shoulder-relative coordinates are unchanged.
      item.root.position.set(
        narrow ? (id === 'A' ? -0.32 : 0.3) : dx,
        0,
        narrow ? (id === 'A' ? 0.32 : -0.305) : 0,
      );
      for (const stage of item.model.stages) {
        const open = stage.joint === 0 && mode === 'exploded' && explode > 0.00001;
        stage.collar.visible = !open;
        for (const subassembly of stage.interior)
          subassembly.visible = open || options.drawSealedInterior === true;
      }
      item.model.explosion.forEach(({ g, base, travel }) => {
        g.position.z = base + (mode === 'exploded' ? explode : 0) * travel;
      });
    }
  }
  function updateCamera() {
    const ratio = width / height,
      pair = mode === 'pair';
    const slim = pair && ratio < 1.23;
    const inspecting = cameraPreset === 'shoulder' || cameraPreset === 'elbow';
    const isFront = cameraPreset === 'front' || cameraPreset === 'workspace';
    const viewPitch = isFront ? 0.008 : slim && cameraPreset === 'overview' ? Math.max(pitch, 0.49) : pitch;
    const viewYaw = isFront ? 0 : slim && cameraPreset === 'overview' ? yaw + 0.17 : yaw;
    let span, fit;
    if (inspecting) {
      const m = arms[cameraArm].model,
        pivot = cameraPreset === 'shoulder' ? m.coarse : m.distal;
      pivot.getWorldPosition(center);
      if (mode === 'exploded') {
        center.z += 0.135 * explode;
      }
      span = mode === 'exploded' ? 0.31 : 0.24;
      fit = 0.29;
    } else {
      center.set(
        pair ? (slim ? 0.13 : 0.136) : 0.118,
        slim ? 0.225 : pair ? 0.213 : 0.202,
        mode === 'exploded' ? 0.055 : 0,
      );
      span = slim ? 0.87 : pair ? 0.692 : 0.63;
      fit = slim ? 1.27 : pair ? 1.49 : 0.725;
      if (mode === 'exploded') {
        span = 0.58;
        fit = 0.78;
      }
    }
    if (cameraPreset === 'workspace') {
      // The dynamics do not include a tabletop collider. This fixed section view
      // covers the full reachable disc even in a failed, untrained episode.
      center.set(0, 0.14, 0);
      span = 1.25;
      fit = pair ? 2.06 : 1.25;
    }
    const half = (Math.max(span, fit / ratio) * 0.5) / zoom;
    camera.top = half;
    camera.bottom = -half;
    camera.left = -half * ratio;
    camera.right = half * ratio;
    camera.position.set(
      center.x + 2.6 * Math.sin(viewYaw) * Math.cos(viewPitch),
      center.y + 2.6 * Math.sin(viewPitch),
      center.z + 2.6 * Math.cos(viewYaw) * Math.cos(viewPitch),
    );
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  function renderNow() {
    if (disposed) return;
    if (pending) cancelAnimationFrame(pending);
    pending = 0;
    updateCamera();
    renderer.render(world, camera);
    if (mode === 'exploded' && cameraPreset === 'shoulder' && explode > 0.15) {
      const stage = arms[selected].model.stages[0],
        layer = stage.parts,
        pts = {};
      const radius = stage.radius,
        anchors = {
          motor: [radius * 0.7, 0, 0.009],
          magnet: [radius * 0.72, 0, 0.004],
          gear: [radius * 0.82, radius * 0.11, 0.005],
          encoder: [radius * 0.72, 0, 0.003],
        };
      for (const [part, node] of Object.entries(layer)) {
        towards.fromArray(anchors[part]);
        node.localToWorld(towards);
        towards.project(camera);
        pts[part] = { x: ((towards.x + 1) * width) / 2, y: ((1 - towards.y) * height) / 2 };
      }
      annotations.draw(pts, selected, width, height);
    } else annotations.clear();
  }
  function invalidate() {
    if (!disposed && !pending) pending = requestAnimationFrame(renderNow);
  }
  function resize() {
    if (disposed) return;
    width = Math.max(1, container.clientWidth);
    height = Math.max(1, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, options.pixelRatio ?? 1.65));
    renderer.setSize(width, height, false);
    arrange();
    invalidate();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  function setFrame(frames) {
    let dirty = false;
    for (const [id, item] of Object.entries(arms)) {
      const frame = getPose(frames?.[id]);
      if (!frame) continue;
      const old = item.pose;
      if (
        old &&
        old.q[0] === frame.q[0] &&
        old.q[1] === frame.q[1] &&
        old.target[0] === frame.target[0] &&
        old.target[1] === frame.target[1] &&
        old.color === frame.color &&
        (!frame.lengths || frame.lengths.every((v, i) => v === item.model.lengths[i]))
      )
        continue;
      const l = frame.lengths ?? lengths[item.morph];
      if (l.some((v, i) => Math.abs(v - item.model.lengths[i]) > 0.000001)) {
        item.root.remove(item.model.base);
        disposeObject(item.model.base);
        item.model = makeArm(item.morph, mats, l, id);
        item.root.add(item.model.base);
      }
      item.pose = { q: [...frame.q], target: [...frame.target], lengths: l, color: frame.color };
      const tint = goalColor(frame.color);
      item.target.cube.material.color.set(tint);
      item.target.cube.material.emissive.set(tint);
      item.target.occluded.material.color.set(tint);
      item.target.brackets.material.color.set(tint).multiplyScalar(0.61);
      item.model.coarse.rotation.z = frame.q[0];
      item.model.distal.rotation.z = frame.q[1];
      const h = frame.target[1] + shoulderHeights[item.morph];
      item.target.root.position.set(frame.target[0], h, 0);
      const attr = item.target.drop.geometry.attributes.position;
      attr.setXYZ(1, 0, -h + 0.002, 0);
      attr.needsUpdate = true;
      item.target.drop.computeLineDistances();
      item.target.foot.position.y = -h + 0.001;
      item.projected.position.x =
        (l[0] * Math.cos(frame.q[0]) + 0.47 * l[1] * Math.cos(frame.q[0] + frame.q[1])) * 0.48;
      item.root.visible = active(id);
      dirty = true;
    }
    if (dirty) {
      arrange();
      invalidate();
    }
  }
  function setMode(value, id = selected) {
    if (!['single', 'pair', 'exploded'].includes(value) || !arms[id]) return;
    mode = value;
    selected = id;
    if (value !== 'pair') cameraArm = id;
    if (value === 'exploded' && explode === 0) explode = 1;
    arrange();
    invalidate();
  }
  const fixedCamera = () => cameraPreset === 'front' || cameraPreset === 'workspace';
  function setCamera(value, id = selected) {
    if (!['overview', 'front', 'shoulder', 'elbow', 'workspace'].includes(value) || !arms[id]) return;
    cameraPreset = value;
    canvas.style.cursor = fixedCamera() ? 'default' : 'grab';
    cameraArm = id;
    zoom = 1;
    yaw = value === 'shoulder' && mode === 'exploded' ? 0.96 : -0.25;
    pitch = value === 'shoulder' || value === 'elbow' ? 0.2 : 0.265;
    if (mode === 'exploded' && value === 'overview') yaw = 0.62;
    arrange();
    invalidate();
    options.onCameraChange?.(value);
  }
  let drag = null,
    suppressUntil = 0,
    lastHover = 0;
  function hitAt(e) {
    const bounds = canvas.getBoundingClientRect();
    pickRay.setFromCamera(
      {
        x: ((e.clientX - bounds.left) / bounds.width) * 2 - 1,
        y: (-(e.clientY - bounds.top) / bounds.height) * 2 + 1,
      },
      camera,
    );
    const roots = Object.values(arms)
      .filter((a) => a.root.visible)
      .map((a) => a.model.base);
    const hits = pickRay.intersectObjects(roots, true);
    for (const h of hits) {
      let g = h.object;
      while (g && !g.userData.pick) g = g.parent;
      let visible = true;
      for (let o = h.object; o; o = o.parent)
        if (!o.visible) {
          visible = false;
          break;
        }
      if (g && visible) return { ...g.userData.pick, clientX: e.clientX, clientY: e.clientY };
    }
    return null;
  }
  function down(e) {
    if (drag || e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, startYaw: yaw, startPitch: pitch, moved: false };
    canvas.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (!drag) {
      // Keep keyboard and touch paths free of hover work.
      if (e.pointerType === 'mouse' && performance.now() - lastHover > 45) {
        lastHover = performance.now();
        canvas.style.cursor = hitAt(e) ? 'pointer' : fixedCamera() ? 'default' : 'grab';
      }
      return;
    }
    if (e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    if (fixedCamera()) return;
    yaw = clamp(drag.startYaw - dx * 0.006, -1.1, 1.1);
    pitch = clamp(drag.startPitch + dy * 0.0045, 0.03, 0.98);
    canvas.style.cursor = 'grabbing';
    invalidate();
  }
  function up(e) {
    if (!drag || drag.id !== e.pointerId) return;
    const hadDrag = drag.moved;
    drag = null;
    canvas.style.cursor = fixedCamera() ? 'default' : 'grab';
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    if (hadDrag) {
      suppressUntil = performance.now() + 100;
      if (!fixedCamera()) options.onCameraChange?.('manual');
    } else if (e.type === 'pointerup' && performance.now() > suppressUntil) {
      const hit = hitAt(e);
      if (hit) options.onPick?.(hit);
    }
  }
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  let substitute = null;
  function contextLost(ev) {
    ev.preventDefault();
    if (disposed || substitute) return;
    annotations.clear();
    observer.disconnect();
    if (pending) cancelAnimationFrame(pending);
    pending = 0;
    canvas.style.visibility = 'hidden';
    substitute = createDiagram(container, { ...options, mode, arm: selected });
    substitute.setMorphologies(Object.fromEntries(Object.entries(arms).map(([id, a]) => [id, a.morph])));
    substitute.setFrame(Object.fromEntries(Object.entries(arms).map(([id, a]) => [id, a.pose])));
    substitute.setExplode(explode);
    substitute.setCamera(cameraPreset, cameraArm);
    for (const ghost of [false, true]) {
      const paths = {};
      for (const [id, item] of Object.entries(arms)) {
        const geom = item[ghost ? 'ghost' : 'path'].geometry,
          pos = geom.attributes.position;
        paths[id] = Array.from({ length: geom.drawRange.count }, (_, i) => [
          pos.getX(i),
          pos.getY(i) - shoulderHeights[item.morph],
        ]);
      }
      substitute.setTrails(paths, ghost);
    }
  }
  canvas.addEventListener('webglcontextlost', contextLost);
  function dispose() {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    if (pending) cancelAnimationFrame(pending);
    canvas.removeEventListener('webglcontextlost', contextLost);
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', up);
    substitute?.dispose();
    annotations.dispose();
    const geometries = new Set(),
      materials = new Set(),
      textures = new Set();
    world.traverse((o) => {
      if (o.geometry) geometries.add(o.geometry);
      if (o.material) for (const m of [].concat(o.material)) materials.add(m);
    });
    for (const m of materials) {
      for (const v of Object.values(m)) if (v?.isTexture) textures.add(v);
      m.dispose();
    }
    for (const t of textures) t.dispose();
    for (const g of geometries) g.dispose();
    env.dispose();
    key.shadow.dispose();
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    canvas.remove();
  }
  resize();
  arrange();
  const api = {
    get engine() {
      return substitute ? '2D' : 'WebGL2';
    },
    setFrame,
    setMode,
    setCamera,
    renderNow,
    setMorphologies(mapping) {
      for (const [slot, morph] of Object.entries(mapping ?? {})) {
        const item = arms[slot];
        if (!item || !lengths[morph] || item.morph === morph) continue;
        const old = item.pose;
        item.morph = morph;
        item.pose = null;
        item.root.remove(item.model.base);
        disposeObject(item.model.base);
        item.model = makeArm(morph, mats, lengths[morph], slot);
        item.root.add(item.model.base);
        item.path.geometry.setDrawRange(0, 0);
        item.ghost.geometry.setDrawRange(0, 0);
        if (old) setFrame({ [slot]: { ...old, lengths: lengths[morph] } });
      }
      arrange();
      invalidate();
    },
    resetCamera() {
      setCamera('overview', selected);
    },
    setExplode(fraction) {
      if (!Number.isFinite(fraction)) return;
      explode = clamp(fraction, 0, 1);
      arrange();
      invalidate();
    },
    setZoom(factor) {
      if (!Number.isFinite(factor)) return;
      zoom = clamp(factor, 0.55, 3.0);
      invalidate();
    },
    setTrails(paths, ghost = false) {
      for (const [id, a] of Object.entries(arms))
        updateTrace(ghost ? a.ghost : a.path, paths?.[id], shoulderHeights[a.morph]);
      invalidate();
    },
    scalePixels(mm = 100) {
      if (!Number.isFinite(mm) || mm <= 0) return 0;
      updateCamera();
      towards.set(mm * 0.001, 0, 0).project(camera);
      const x = towards.x;
      towards.set(0, 0, 0).project(camera);
      return (Math.abs(x - towards.x) * width) / 2;
    },
    renderStats() {
      return {
        ...renderer.info.render,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
      };
    },
    getPhysicalTip(id = 'A') {
      const a = arms[id];
      if (!a?.pose) return null;
      a.model.tcp.getWorldPosition(towards);
      a.root.worldToLocal(towards);
      return [towards.x, towards.y - shoulderHeights[a.morph]];
    },
    getScreenPoints(id = 'A') {
      const arm = arms[id];
      if (!arm || !arm.root.visible) return null;
      updateCamera();
      const project = (node) => {
        node.getWorldPosition(towards);
        towards.project(camera);
        return { x: ((towards.x + 1) * width) / 2, y: ((1 - towards.y) * height) / 2 };
      };
      return {
        shoulder: project(arm.model.coarse),
        elbow: project(arm.model.distal),
        tip: project(arm.model.tcp),
        target: project(arm.target.root),
      };
    },
    dispose,
  };
  for (const name of [
    'setFrame',
    'setMode',
    'setMorphologies',
    'setCamera',
    'resetCamera',
    'setExplode',
    'setZoom',
    'setTrails',
    'renderNow',
    'getScreenPoints',
    'getPhysicalTip',
    'scalePixels',
    'renderStats',
  ]) {
    const original = api[name];
    api[name] = (...args) => (substitute ? substitute[name](...args) : original(...args));
  }
  return api;
}
