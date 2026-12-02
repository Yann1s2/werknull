// The callouts are actual buttons; keyboard and pointer selection share one handler.
// They are updated from projected model positions and disappear in assembled views.
export function stageLabels(host, onPick) {
  const names = { motor: 'Motor', magnet: 'Magnet', gear: 'Getriebe', encoder: 'Encoder' };
  const layer = document.createElement('div');
  layer.setAttribute('aria-label', 'Bauteile der Schulter');
  Object.assign(layer.style, { position: 'absolute', inset: '0', pointerEvents: 'none', display: 'none' });
  const leaders = document.createElement('canvas');
  leaders.setAttribute('aria-hidden', 'true');
  Object.assign(leaders.style, { width: '100%', height: '100%', display: 'block' });
  layer.append(leaders);
  host.append(layer);
  const buttons = {};
  let activeArm = 'A';
  for (const [part, name] of Object.entries(names)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.setAttribute('aria-label', name + ' der Schulter untersuchen');
    Object.assign(b.style, {
      position: 'absolute',
      transform: 'translate(-50%,0)',
      border: '1px solid #959d8e',
      borderRadius: '3px',
      padding: '2px 7px',
      minHeight: '26px',
      background: '#f5f5ebf5',
      color: '#293229',
      font: '500 .76rem/1.2 var(--mono, monospace)',
      pointerEvents: 'auto',
      whiteSpace: 'nowrap',
      cursor: 'pointer',
    });
    b.addEventListener('click', () => {
      const rect = b.getBoundingClientRect();
      onPick?.({ arm: activeArm, joint: 0, part, clientX: rect.left + rect.width / 2, clientY: rect.bottom });
    });
    buttons[part] = b;
    layer.append(b);
  }
  return {
    clear() {
      layer.style.display = 'none';
    },
    draw(points, arm, w, h) {
      activeArm = arm;
      layer.style.display = 'block';
      const sx = Math.min(devicePixelRatio || 1, 1.65);
      if (leaders.width !== Math.round(w * sx) || leaders.height !== Math.round(h * sx)) {
        leaders.width = Math.round(w * sx);
        leaders.height = Math.round(h * sx);
      }
      const c = leaders.getContext('2d');
      c.setTransform(sx, 0, 0, sx, 0, 0);
      c.clearRect(0, 0, w, h);
      c.strokeStyle = 'rgba(58,68,57,.72)';
      c.lineWidth = 0.9;
      c.fillStyle = '#e6e8db';
      const sorted = Object.entries(points).sort((a, b) => a[1].x - b[1].x);
      const total = Object.values(buttons).reduce((sum, b) => sum + b.offsetWidth + 8, 0);
      const maxRow = Math.max(262, Math.min(w - 14, 620));
      const twoRows = total > w - 7;
      for (let i = 0; i < sorted.length; i++) {
        const [part, pt] = sorted[i],
          b = buttons[part];
        const col = twoRows ? i % 2 : i;
        const columns = twoRows ? 2 : 4;
        const x = (w - maxRow) / 2 + ((col + 0.5) * maxRow) / columns;
        const y = twoRows
          ? 40 + Math.floor(i / 2) * (b.offsetHeight + 3)
          : Math.max(42, Math.min(82, h * 0.14));
        b.style.left = x + 'px';
        b.style.top = y + 'px';
        const startY = y + b.offsetHeight;
        c.beginPath();
        c.moveTo(x, startY);
        c.lineTo(x, startY + 7);
        c.lineTo(pt.x, pt.y);
        c.stroke();
        c.beginPath();
        c.arc(pt.x, pt.y, 2.1, 0, 2 * Math.PI);
        c.fill();
        c.stroke();
      }
    },
    dispose() {
      layer.remove();
    },
  };
}
