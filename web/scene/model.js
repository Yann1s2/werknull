import * as T from './vendor/three.module.min.js';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
export const lengths = { A: [0.28, 0.23], B: [0.32, 0.26] };
export const shoulderHeights = { A: 0.132, B: 0.147 };
const makeMaterial = (color, metalness, roughness) =>
  new T.MeshStandardMaterial({ color, metalness, roughness });

export function makePalette() {
  return {
    alloy: makeMaterial(0xb8b7a7, 0.78, 0.32),
    panel: makeMaterial(0xd0cdba, 0.67, 0.34),
    edge: makeMaterial(0x8a908b, 0.9, 0.25),
    silver: makeMaterial(0xc7ccca, 0.96, 0.23),
    iron: makeMaterial(0x303634, 0.7, 0.33),
    case: makeMaterial(0x202826, 0.48, 0.41),
    insert: makeMaterial(0x15191a, 0.12, 0.67),
    rubber: makeMaterial(0x242625, 0.06, 0.76),
    brass: makeMaterial(0xa98b54, 0.82, 0.29),
    copper: makeMaterial(0xac6237, 0.76, 0.37),
    amber: makeMaterial(0xd86c29, 0.52, 0.32),
    pcb: makeMaterial(0x3a4842, 0.38, 0.5),
    marking: makeMaterial(0x5b5c54, 0.12, 0.57),
    fixture: makeMaterial(0xaaa99e, 0.68, 0.49),
    goal: new T.MeshStandardMaterial({
      color: 0xff5b16,
      emissive: 0xff5a10,
      emissiveIntensity: 0.31,
      metalness: 0.2,
      roughness: 0.3,
    }),
  };
}

function group(parent, pos = [0, 0, 0]) {
  const object = new T.Group();
  object.position.fromArray(pos);
  parent.add(object);
  return object;
}
function part(parent, geometry, material, xyz = [0, 0, 0], rotation = [0, 0, 0]) {
  const mesh = new T.Mesh(geometry, material);
  mesh.position.fromArray(xyz);
  mesh.rotation.set(...rotation);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function box(parent, size, xyz, material, radius = 0.001, rotation) {
  const geo = radius
    ? new RoundedBoxGeometry(...size, 1, Math.min(radius, ...size.map((v) => v * 0.44)))
    : new T.BoxGeometry(...size);
  return part(parent, geo, material, xyz, rotation);
}
function cylinder(parent, xyz, radius, depth, material, axis = 'z', segments = 40, radius2 = radius) {
  const rotation = axis === 'y' ? [0, 0, 0] : axis === 'x' ? [0, 0, -Math.PI / 2] : [Math.PI / 2, 0, 0];
  return part(parent, new T.CylinderGeometry(radius, radius2, depth, segments), material, xyz, rotation);
}

// All profiles lie in the arm plane. The roundovers catch light along machined edges.
function profile(parent, points, z, thickness, material, bevel = 0.0017) {
  const shape = new T.Shape();
  const round = 0.16;
  const corner = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  let start = corner(points.at(-1), points[0], 1 - round);
  shape.moveTo(...start);
  points.forEach((p, i) => {
    const next = points[(i + 1) % points.length];
    const out = corner(p, next, round);
    shape.quadraticCurveTo(...p, ...out);
    shape.lineTo(...corner(p, next, 1 - round));
  });
  shape.closePath();
  const geo = new T.ExtrudeGeometry(shape, {
    depth: thickness,
    steps: 1,
    curveSegments: 4,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
  });
  return part(parent, geo, material, [0, 0, z - thickness / 2]);
}

function bolt(parent, xyz, radius, p, axis = 'z') {
  cylinder(parent, xyz, radius * 1.25, radius * 0.28, p.insert, axis, 12);
  const coord = axis === 'y' ? 1 : axis === 'x' ? 0 : 2;
  const head = xyz.slice();
  head[coord] += radius * 0.19;
  cylinder(parent, head, radius, radius * 0.39, p.silver, axis, 12);
  const socket = head.slice();
  socket[coord] += radius * 0.204;
  cylinder(parent, socket, radius * 0.52, radius * 0.04, p.insert, axis, 6);
}

function cord(parent, points, radius, material) {
  const path = new T.CatmullRomCurve3(
    points.map((x) => new T.Vector3(...x)),
    false,
    'centripetal',
  );
  return part(parent, new T.TubeGeometry(path, Math.max(12, points.length * 4), radius, 8, false), material);
}
function faceLabel(parent, text, xyz, width, height, ink = '#303735', vertical = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 112;
  const c = canvas.getContext('2d');
  c.fillStyle = ink;
  c.font = 'bold 69px Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, 256, 62, 488);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const mat = new T.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    toneMapped: false,
  });
  const label = part(
    parent,
    new T.PlaneGeometry(width, height),
    mat,
    xyz,
    vertical ? [0, 0, Math.PI / 2] : [0, 0, 0],
  );
  label.castShadow = label.receiveShadow = false;
}

function ring(parent, xyz, outer, inner, depth, material, segments = 64) {
  const shape = new T.Shape();
  shape.absarc(0, 0, outer, 0, TAU, false);
  const cut = new T.Path();
  cut.absarc(0, 0, inner, 0, TAU, true);
  shape.holes.push(cut);
  return part(
    parent,
    new T.ExtrudeGeometry(shape, { depth, steps: 1, curveSegments: segments / 4, bevelEnabled: false }),
    material,
    [xyz[0], xyz[1], xyz[2] - depth / 2],
  );
}

function trainStack(parent, r, front, p, b, query, explosion, joint, stages) {
  const add = (kind, offset, travel) => {
    const g = group(parent, [0, 0, offset]);
    query(g, joint, kind);
    if (joint === 0 && travel) explosion.push({ g, base: offset, travel });
    return g;
  };
  const motor = add('motor', 0, 0);
  cylinder(motor, [0, 0, 0], r * 0.99, front * 1.52, p.iron);
  cylinder(motor, [0, 0, -front * 0.62], r * 0.94, front * 0.28, p.case);
  for (let i = 0; i < 5; i++) {
    const z = -front * 0.65 + i * front * 0.22;
    cylinder(motor, [0, 0, z], r * 1.025, 0.0023, p.case, 'z', 48);
  }
  // A closed joint hides the machined interior. Its simple dark sleeve also avoids
  // issuing shadow and colour passes for fully occluded encoder / gearbox geometry.
  const collar = add('motor', front * 0.88, 0);
  cylinder(collar, [0, 0, 0], r * 0.981, front * 0.29, p.iron);
  ring(collar, [0, 0, front * 0.09], r * 0.999, r * 0.944, 0.0019, p.edge);
  const stator = add('motor', front * 0.96, 0);
  ring(stator, [0, 0, 0.0007], r * 0.98, r * 0.49, 0.006, p.iron);
  for (let i = 0; i < 9; i++) {
    const a = (TAU * i) / 9;
    const tooth = box(
      stator,
      [r * 0.295, r * 0.165, 0.007],
      [r * 0.72 * Math.cos(a), r * 0.72 * Math.sin(a), 0.004],
      p.copper,
      0.0012,
    );
    tooth.rotation.z = a;
    for (const n of [-1, 0, 1]) {
      const angle = a + n * 0.042;
      const winding = box(
        stator,
        [r * 0.21, r * 0.018, 0.0014],
        [r * 0.71 * Math.cos(angle), r * 0.71 * Math.sin(angle), 0.008],
        p.brass,
        0.0002,
      );
      winding.rotation.z = angle;
    }
  }
  cylinder(stator, [0, 0, 0.004], r * 0.32, 0.023, p.silver);
  const magnet = add('magnet', front * 0.75, 0.053);
  cylinder(magnet, [0, 0, 0], r * 0.75, 0.009, p.brass);
  // Segmented rotor magnets surround the steel shaft.
  for (let i = 0; i < 12; i++) {
    const a = (TAU * i) / 12;
    const block = box(
      magnet,
      [r * 0.19, r * 0.105, 0.009],
      [r * 0.72 * Math.cos(a), r * 0.72 * Math.sin(a), 0],
      p.edge,
      0.0005,
    );
    block.rotation.z = a + Math.PI / 2;
  }
  cylinder(magnet, [0, 0, 0.001], r * 0.25, 0.016, p.silver);

  const drive = add('gear', front * 0.87, 0.114);
  ring(drive, [0, 0, 0], r * 0.98, r * 0.41, 0.008, p.edge);
  ring(drive, [0, 0, 0.0048], r * 0.84, r * 0.43, 0.002, p.brass);
  for (let i = 0; i < 24; i++) {
    const a = (TAU * i) / 24;
    const tooth = box(
      drive,
      [r * 0.1, r * 0.09, 0.004],
      [r * 0.91 * Math.cos(a), r * 0.91 * Math.sin(a), 0.002],
      p.silver,
      0,
    );
    tooth.rotation.z = a;
  }
  const bearing = ring(drive, [0, 0, 0.008], r * 0.48, r * 0.27, 0.004, p.silver);
  bearing.scale.y = 0.78;
  // Elliptical wave generator inside the flexspline. Tooth counts are schematic.
  const race = ring(drive, [0, 0, 0.011], r * 0.39, r * 0.285, 0.001, p.iron);
  race.scale.y = 0.77;
  const encoder = add('encoder', front * 0.98, 0.181);
  ring(encoder, [0, 0, 0], r * 0.89, r * 0.33, 0.003, p.pcb);
  for (let i = 0; i < 30; i++) {
    const a = (TAU * i) / 30;
    const tick = box(
      encoder,
      [r * 0.14, r * 0.032, 0.001],
      [r * 0.7 * Math.cos(a), r * 0.7 * Math.sin(a), 0.0018],
      p.brass,
      0,
    );
    tick.rotation.z = a;
  }
  cylinder(encoder, [0, 0, 0.001], r * 0.3, 0.006, p.iron);
  box(encoder, [r * 0.21, r * 0.13, 0.0026], [r * 0.45, -r * 0.2, 0.003], p.case, 0.0005);
  for (let i = 0; i < 4; i++)
    for (const s of [-1, 1])
      box(
        encoder,
        [r * 0.018, r * 0.055, 0.001],
        [r * (0.38 + i * 0.049), r * (-0.2 + s * 0.092), 0.0023],
        p.brass,
        0,
      );

  const lid = add('encoder', front * 1.07, 0.26);
  stages.push({
    joint,
    collar,
    interior: [stator, magnet, drive, encoder],
    parts: { motor: stator, magnet, gear: drive, encoder },
    radius: r,
  });
  cylinder(lid, [0, 0, -0.001], r * 1.025, 0.006, p.insert);
  cylinder(lid, [0, 0, 0.003], r * 0.98, 0.005, p.silver);
  cylinder(lid, [0, 0, 0.007], r * 0.865, 0.005, b ? p.iron : p.alloy);
  ring(lid, [0, 0, 0.01], r * 0.718, r * 0.682, 0.0014, p.insert);
  ring(lid, [0, 0, 0.0106], r * 0.6, r * 0.585, 0.0009, p.silver);
  cylinder(lid, [0, 0, 0.01], r * 0.552, 0.004, b ? p.silver : p.case);
  cylinder(lid, [0, 0, 0.0123], r * 0.462, 0.0015, b ? p.case : p.iron);
  cylinder(lid, [0, 0, 0.0135], r * 0.138, 0.0025, p.silver);
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) * TAU) / 6;
    bolt(lid, [r * 0.786 * Math.cos(a), r * 0.786 * Math.sin(a), 0.01], r * 0.06, p);
  }
  const mark = box(lid, [r * 0.15, r * 0.056, 0.001], [r * 0.33, 0, 0.0134], p.amber, 0.0003);
  mark.rotation.z = 0.05;
}

function bench(base, p, b, query) {
  const bed = group(base);
  query(bed, 0, 'mount');
  // Separate machined mounting shoe, insulating feet and two clamping slots.
  box(bed, [0.218, 0.01, 0.178], [0, 0.0055, 0], p.case, 0.0045);
  box(bed, [0.215, 0.014, 0.176], [0, 0.014, 0], p.edge, 0.005);
  box(bed, [0.211, 0.002, 0.172], [0, 0.022, 0], p.fixture, 0.0008);
  for (const x of [-0.084, 0.084])
    for (const z of [-0.063, 0.063]) {
      box(bed, [0.026, 0.0012, 0.012], [x, 0.023, z], p.insert, 0.001);
      bolt(bed, [x, 0.024, z], 0.0046, p, 'y');
    }

  cylinder(bed, [0, 0.034, 0], b ? 0.079 : 0.075, 0.019, p.case, 'y');
  cylinder(bed, [0, 0.044, 0], b ? 0.074 : 0.07, 0.004, p.silver, 'y');
  cylinder(bed, [0, 0.052, 0], b ? 0.073 : 0.068, 0.012, p.iron, 'y');
  cylinder(bed, [0, 0.061, 0], b ? 0.07 : 0.065, 0.007, p.alloy, 'y');
  const h = shoulderHeights[b ? 'B' : 'A'];
  const support = [
    [-0.057, 0.064],
    [-0.052, h + 0.005],
    [-0.039, h + 0.038],
    [-0.015, h + 0.05],
    [0.018, h + 0.049],
    [0.042, h + 0.027],
    [0.049, 0.079],
    [0.057, 0.065],
  ];
  profile(bed, support, -0.003, 0.076, b ? p.iron : p.alloy, 0.003);
  profile(bed, support, -0.044, 0.006, p.case, 0.001);
  profile(
    bed,
    [
      [-0.045, 0.066],
      [-0.046, h - 0.003],
      [-0.031, h + 0.025],
      [-0.013, h + 0.026],
      [0.017, h - 0.001],
      [0.024, 0.07],
    ],
    0.038,
    0.003,
    b ? p.case : p.panel,
    0.0012,
  );
  for (const x of [-0.04, 0.041]) bolt(bed, [x, 0.076, 0.0405], 0.0034, p);
  for (const side of [-1, 1]) {
    profile(
      bed,
      [
        [-0.054, 0.061],
        [-0.049, 0.082],
        [-0.036, 0.095],
        [-0.025, 0.064],
      ],
      side * 0.034,
      0.012,
      p.iron,
      0.0017,
    );
    profile(
      bed,
      [
        [0.034, 0.064],
        [0.035, 0.095],
        [0.048, 0.081],
        [0.054, 0.062],
      ],
      side * 0.033,
      0.013,
      p.edge,
      0.0013,
    );
  }
  // Cable gland and a fixed power lead lie against the fixture.
  box(bed, [0.028, 0.028, 0.031], [-0.052, 0.071, -0.023], p.case, 0.003);
  cylinder(bed, [-0.072, 0.071, -0.023], 0.009, 0.019, p.iron, 'x', 6);
  cord(
    bed,
    [
      [-0.079, 0.07, -0.023],
      [-0.113, 0.067, -0.029],
      [-0.134, 0.045, -0.065],
      [-0.151, 0.008, -0.103],
      [-0.182, 0.005, -0.12],
      [-0.202, 0.005, -0.114],
    ],
    0.0038,
    p.rubber,
  );
  for (let i = 0; i < 3; i++)
    box(bed, [0.025, 0.003, 0.0009], [-0.005, 0.073 + i * 0.005, 0.0384], p.insert, 0);
}

function body(parent, length, first, b, p, query) {
  const joint = first ? 0 : 1;
  const shell = group(parent);
  query(shell, joint, first ? 'link' : 'forearm');
  const r = first ? (b ? 0.053 : 0.045) : 0.032;
  const face = first ? (b ? 0.034 : 0.032) : 0.024;
  const end = first ? length - 0.02 : length * 0.715;
  const shape = first
    ? [
        [-r * 0.74, -r * 0.62],
        [-r * 0.78, r * 0.67],
        [-r * 0.22, r * 1.15],
        [r * 0.72, r * 1.08],
        [length * 0.33, r * 0.74],
        [length * 0.7, r * 0.52],
        [end, r * 0.65],
        [length + 0.009, r * 0.35],
        [length + 0.013, -r * 0.3],
        [end, -r * 0.61],
        [length * 0.71, -r * 0.45],
        [length * 0.38, -r * 0.54],
        [r * 0.7, -r * 0.96],
      ]
    : [
        [-r * 0.64, -r * 0.74],
        [-r * 0.8, r * 0.64],
        [-r * 0.2, r * 1.03],
        [r * 0.73, r * 1.01],
        [length * 0.43, r * 0.73],
        [end, r * 0.57],
        [end + 0.007, -r * 0.46],
        [length * 0.42, -r * 0.55],
        [r * 0.75, -r * 0.82],
      ];
  profile(shell, shape, 0, face * 1.72, b && first ? p.case : p.alloy, 0.0023);
  if (first) {
    for (const side of [-1, 1]) {
      // Raised tapered covers leave a visible black gasket and fork clearance at the elbow.
      const trim = [
        [r * 0.2, -r * 0.74],
        [r * 0.08, r * 0.62],
        [r * 0.78, r * 0.89],
        [length * 0.35, r * 0.63],
        [length * 0.72, r * 0.43],
        [length - 0.024, r * 0.39],
        [length - 0.015, 0],
        [length - 0.038, -r * 0.36],
        [length * 0.43, -r * 0.4],
        [length * 0.28, -r * 0.52],
      ];
      profile(shell, trim, side * (face * 0.92), 0.004, p.insert, 0.0013);
      profile(
        shell,
        trim.map(([x, y]) => [x + 0.001, y * 0.94]),
        side * (face * 0.92 + 0.004),
        0.003,
        b ? p.edge : p.panel,
        0.0011,
      );
    }
    const x1 = length * 0.44,
      x2 = length * 0.75;
    const ribShape = [
      [x1, -r * 0.22],
      [x1 + 0.01, -r * 0.31],
      [x2, -r * 0.17],
      [x2 + 0.005, -r * 0.04],
      [x2 - 0.006, r * 0.035],
      [x1 + 0.021, -r * 0.042],
    ];
    profile(shell, ribShape, face * 0.92 + 0.0067, 0.001, b ? p.case : p.edge, 0.0004);
    for (const x of [length * 0.27, length * 0.795]) {
      bolt(shell, [x, r * 0.33, face * 0.92 + 0.0065], 0.0027, p);
    }
    const labelOnFront = face * 0.92 + 0.0071;
    faceLabel(
      shell,
      b ? 'WERKNULL / B' : 'WERKNULL / A',
      [length * 0.48, r * 0.23, labelOnFront],
      length * 0.25,
      0.012,
      b ? '#f1efe4' : '#42453f',
    );
    // Harness is on the rear of the arm with two clearly visible retention clips.
    cord(
      shell,
      [
        [0.007, r * 0.85, -face * 0.92],
        [0.045, r * 1.26, -face * 1.12],
        [length * 0.26, r * 0.99, -face * 1.2],
        [length * 0.74, r * 0.78, -face * 1.23],
        [length - 0.023, r * 0.87, -face * 1.18],
        [length + 0.007, r * 0.99, -face],
        [length + 0.015, r * 0.76, -face * 0.98],
        [length + 0.019, r * 0.52, -face],
      ],
      0.0056,
      p.rubber,
    );
    for (const f of [0.3, 0.65]) {
      box(shell, [0.008, 0.015, 0.012], [f * length, (1.13 - f * 0.46) * r, -face * 1.18], p.iron, 0.0018);
    }
    // Pairs of countersunk fasteners and a datum insert locate the replaceable cover.
    for (const x of [length * 0.275, length * 0.745])
      bolt(shell, [x, -r * 0.27, face * 0.92 + 0.0065], 0.002, p);
    const backRail = [
      [length * 0.25, -r * 0.69],
      [length * 0.66, -r * 0.57],
      [length * 0.75, -r * 0.4],
      [length * 0.73, -r * 0.32],
      [length * 0.29, -r * 0.46],
    ];
    profile(shell, backRail, 0.006, 0.019, p.iron, 0.0007);
    if (b) {
      // Exposed parallel truss in the heavier link.
      cord(
        shell,
        [
          [0.062, -r * 0.59, 0.004],
          [length * 0.45, -r * 0.74, 0.004],
          [length - 0.035, -r * 0.51, 0.004],
        ],
        0.0062,
        p.silver,
      );
    }
    return;
  }
  const cap = [
    [0.011, -r * 0.68],
    [0.005, r * 0.6],
    [r * 0.79, r * 0.89],
    [length * 0.4, r * 0.64],
    [end - 0.003, r * 0.49],
    [end, r * 0.03],
    [length * 0.6, -r * 0.34],
    [length * 0.42, -r * 0.43],
    [r * 0.9, -r * 0.67],
  ];
  profile(shell, cap, face * 0.94, 0.003, p.panel, 0.0008);
  for (const f of [0.29, 0.59]) bolt(shell, [length * f, 0.002, face * 0.94 + 0.0022], 0.0024, p);
  for (let i = 0; i < 4; i++) {
    const vent = box(
      shell,
      [0.0035, r * 0.6, 0.001],
      [length * 0.28 + i * 0.006, r * 0.11, face * 0.94 + 0.0021],
      p.iron,
      0.0004,
    );
    vent.rotation.z = -0.24;
  }
  cord(
    shell,
    [
      [0.018, -r * 0.84, -0.014],
      [0.043, -r * 1.2, -0.012],
      [length * 0.43, -r * 0.84, -0.017],
      [length * 0.67, -r * 0.6, -0.013],
      [length * 0.72, -r * 0.39, -0.009],
    ],
    0.0034,
    p.case,
  );
  const hand = group(parent);
  query(hand, joint, 'tool');
  const wristX = length * 0.73;
  box(hand, [length * 0.14, 0.031, 0.039], [wristX - 0.006, 0, 0], p.iron, 0.003);
  cylinder(hand, [wristX + 0.005, 0, 0], 0.022, 0.017, p.case, 'x', 32);
  cylinder(hand, [wristX + 0.015, 0, 0], 0.022, 0.004, p.edge, 'x', 32);
  cylinder(hand, [wristX + 0.019, 0, 0], 0.019, 0.004, p.brass, 'x', 32);
  box(hand, [0.024, 0.034, 0.03], [wristX + 0.031, 0, 0], p.case, 0.003);
  // The fixed passive pointer has no actuator; the TCP is centered between finger tips.
  for (const s of [-1, 1]) {
    const finger = [
      [wristX + 0.031, s * 0.008],
      [wristX + 0.031, s * 0.017],
      [length - 0.014, s * 0.017],
      [length, s * 0.0065],
      [length, s * 0.003],
      [length - 0.016, s * 0.009],
    ];
    profile(hand, finger, 0, 0.012, p.iron, 0.00065);
    box(hand, [0.012, 0.0028, 0.0125], [length - 0.006, s * 0.006, 0], p.case, 0.00045, [0, 0, -s * 0.24]);
    bolt(hand, [wristX + 0.037, s * 0.009, 0.016], 0.0022, p);
  }
}

// Merge equally shaded static pieces *within* each pickable rigid component.
// Joint links, encoder/gear/rotor stages and interactive hit regions remain independent.
function batch(node) {
  for (const child of [...node.children]) if (child.isGroup) batch(child);
  const byMaterial = new Map();
  for (const child of [...node.children]) {
    if (!child.isMesh || child.material.transparent) continue;
    const key = child.material;
    if (!byMaterial.has(key)) byMaterial.set(key, []);
    byMaterial.get(key).push(child);
  }
  for (const [mat, meshes] of byMaterial) {
    if (meshes.length < 2) continue;
    const geos = meshes.map((mesh) => {
      mesh.updateMatrix();
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      g.applyMatrix4(mesh.matrix);
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    meshes.forEach((m) => {
      node.remove(m);
      m.geometry.dispose();
    });
    const m = part(node, merged, mat);
    m.castShadow = m.receiveShadow = true;
  }
}

export function makeArm(id, p, suppliedLengths = lengths[id], slot = id) {
  const base = new T.Group(),
    coarse = group(base, [0, shoulderHeights[id], 0]);
  const distal = group(coarse, [suppliedLengths[0], 0, 0]);
  const tcp = group(distal, [suppliedLengths[1], 0, 0]);
  const explosion = [],
    stages = [];
  const query = (g, joint, partName) => {
    g.userData.pick = { arm: slot, joint, part: partName };
  };
  const b = id === 'B';
  bench(base, p, b, query);
  body(coarse, suppliedLengths[0], true, b, p, query);
  body(distal, suppliedLengths[1], false, b, p, query);
  trainStack(coarse, b ? 0.052 : 0.046, b ? 0.052 : 0.049, p, b, query, explosion, 0, stages);
  trainStack(distal, b ? 0.036 : 0.034, 0.04, p, b, query, explosion, 1, stages);
  batch(base);
  return { id, base, coarse, distal, tcp, explosion, stages, lengths: [...suppliedLengths] };
}

export function disposeObject(object) {
  const mats = new Set();
  const geos = new Set();
  object.traverse((o) => {
    if (o.geometry) geos.add(o.geometry);
    if (o.material) for (const m of [].concat(o.material)) mats.add(m);
  });
  geos.forEach((g) => g.dispose());
  for (const m of mats) {
    if (m.map && m.transparent) {
      m.map.dispose();
      m.dispose();
    }
  }
}
