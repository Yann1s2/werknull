import * as T from './vendor/three.module.min.js';

// An engraved optical breadboard. In local coordinates its top coincides with y = 0.
// The simulator starts at the robot shoulder, independent of the display jig.
export function makeBreadboard() {
  const width = 0.558,
    depth = 0.255,
    r = 0.012,
    thick = 0.014;
  const outline = new T.Shape();
  const x0 = -0.135,
    x1 = x0 + width,
    z0 = -depth / 2,
    z1 = depth / 2;
  outline.moveTo(x0 + r, z0);
  outline.lineTo(x1 - r, z0);
  outline.quadraticCurveTo(x1, z0, x1, z0 + r);
  outline.lineTo(x1, z1 - r);
  outline.quadraticCurveTo(x1, z1, x1 - r, z1);
  outline.lineTo(x0 + r, z1);
  outline.quadraticCurveTo(x0, z1, x0, z1 - r);
  outline.lineTo(x0, z0 + r);
  outline.quadraticCurveTo(x0, z0, x0 + r, z0);
  const root = new T.Group(),
    sides = new T.MeshStandardMaterial({ color: 0x70776d, metalness: 0.8, roughness: 0.36 });
  const edge = new T.Mesh(
    new T.ExtrudeGeometry(outline, {
      depth: thick,
      bevelEnabled: true,
      bevelSize: 0.001,
      bevelThickness: 0.001,
      bevelSegments: 2,
      curveSegments: 6,
    }),
    sides,
  );
  edge.rotation.x = -Math.PI / 2;
  edge.position.y = -thick - 0.001;
  edge.castShadow = edge.receiveShadow = true;
  root.add(edge);
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 732;
  const c = canvas.getContext('2d'),
    sx = canvas.width / width,
    sy = canvas.height / depth;
  c.fillStyle = '#979c90';
  c.fillRect(0, 0, canvas.width, canvas.height);
  let seed = 5238391;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 17000; i++) {
    c.fillStyle = i % 3 ? 'rgba(255,255,244,.11)' : 'rgba(49,53,49,.11)';
    c.fillRect(random() * canvas.width, random() * canvas.height, 1 + random() * 18, 0.6);
  }
  const xx = (x) => (x - x0) * sx,
    yy = (z) => (z + depth / 2) * sy;
  function hole(x, z, rad) {
    const px = xx(x),
      py = yy(z),
      rr = rad * sx;
    const gradient = c.createRadialGradient(px + rr * 0.19, py + rr * 0.23, 0, px, py, rr);
    gradient.addColorStop(0, '#3c423e');
    gradient.addColorStop(0.39, '#404742');
    gradient.addColorStop(0.59, '#666d65');
    gradient.addColorStop(0.68, '#8d9389');
    gradient.addColorStop(0.83, '#ced1c4');
    gradient.addColorStop(0.94, '#9b9e93');
    gradient.addColorStop(1, '#979c90');
    c.fillStyle = gradient;
    c.beginPath();
    c.arc(px, py, rr, 0, Math.PI * 2);
    c.fill();
  }
  for (let x = -0.1; x < 0.41; x += 0.05) for (let z = -0.1; z <= 0.105; z += 0.05) hole(x, z, 0.0035);
  // Etched index divisions sit on the near edge of the bench at a measured 10 mm pitch.
  const start = 0.11,
    end = 0.395,
    y = yy(0.111);
  c.lineWidth = 1.2;
  c.strokeStyle = '#60685e';
  c.beginPath();
  c.moveTo(xx(start), y);
  c.lineTo(xx(end), y);
  for (let i = 0; i < 29; i++) {
    const x = xx(start + i * 0.01);
    c.moveTo(x, y);
    c.lineTo(x, y - (i % 5 === 0 ? 13 : 6));
  }
  c.stroke();
  c.font = '15px monospace';
  c.fillStyle = '#50594f';
  for (let i = 0; i < 6; i++) c.fillText(String(i * 50), xx(start + i * 0.05) + 3, y - 13);
  c.fillText('mm', xx(0.398), y + 2);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  const topMat = new T.MeshStandardMaterial({ map: tex, metalness: 0.64, roughness: 0.45 });
  // UVs map the full rectangular engineering drawing onto the rounded top outline.
  const topGeo = new T.ShapeGeometry(outline, 8);
  const pos = topGeo.attributes.position,
    uv = topGeo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - x0) / width, (pos.getY(i) - z0) / depth);
  const top = new T.Mesh(topGeo, topMat);
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.00012;
  top.receiveShadow = true;
  root.add(top);
  return root;
}
