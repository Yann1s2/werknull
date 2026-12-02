import { createScene } from './scene.js';

const el = (id) => document.getElementById(id);
const nextFrame = () => new Promise((done) => requestAnimationFrame(done));
const quantile = (sorted, fraction) => sorted[Math.floor((sorted.length - 1) * fraction)];
function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { n: sorted.length, p50_ms: quantile(sorted, 0.5), p95_ms: quantile(sorted, 0.95) };
}

async function runPass(stage, data, baseline) {
  const start = performance.now();
  const rig = createScene(stage, { mode: 'pair', pixelRatio: 1, drawSealedInterior: baseline });
  try {
    if (rig.engine !== 'WebGL2')
      throw new Error('Die GPU-Messung benötigt WebGL 2. Für diesen Browser steht die 2D-Ansicht bereit.');
    const gl = stage.querySelector('canvas').getContext('webgl2'),
      debug = gl.getExtension('WEBGL_debug_renderer_info');
    const device = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const setup_ms = performance.now() - start;
    const interval_ms = [],
      submit_ms = [],
      max_tip_error_m = { A: 0, B: 0 };
    let last;
    for (let i = 0; i < data[0].frames.length; i++) {
      await nextFrame();
      if (document.hidden)
        throw new Error(
          'Der Tab war im Hintergrund. Bitte für einen vergleichbaren Durchgang im Vordergrund wiederholen.',
        );
      const now = performance.now();
      if (i > 12) interval_ms.push(now - last);
      last = now;
      const begin = performance.now();
      const pair = {};
      for (const d of data) pair[d.arm] = { q: d.frames[i].q_rad, target: d.target_m, lengths: d.link_m };
      rig.setFrame(pair);
      rig.renderNow();
      if (i > 12) submit_ms.push(performance.now() - begin);
      for (const d of data) {
        const tip = rig.getPhysicalTip(d.arm),
          ref = d.frames[i].tip_m;
        max_tip_error_m[d.arm] = Math.max(max_tip_error_m[d.arm], Math.hypot(tip[0] - ref[0], tip[1] - ref[1]));
      }
    }
    const info = rig.renderStats();
    return {
      baseline,
      device,
      css_px: [stage.clientWidth, stage.clientHeight],
      drawing_buffer_px: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      setup_ms,
      interval_ms,
      submit_ms,
      max_tip_error_m,
      draw_calls: info.calls,
      triangles: info.triangles,
    };
  } finally {
    rig.dispose();
  }
}

let objectUrl = null;
el('start').addEventListener('click', async () => {
  el('start').disabled = true;
  el('result').hidden = el('file').hidden = true;
  el('stage').hidden = false;
  el('status').textContent = 'Aufgezeichnete Zustände werden geladen.';
  try {
    const data = await Promise.all(
      ['a', 'b'].map(async (id) => {
        const res = await fetch('../data/' + id + '.json');
        if (!res.ok) throw new Error('Die Aufzeichnung konnte nicht geladen werden.');
        return res.json();
      }),
    );
    if (data[0].model_hash !== data[1].model_hash)
      throw new Error('Die beiden Replays enthalten verschiedene Checkpoints.');
    const report = {
      schema: 'werknull.browser-benchmark.v1',
      recorded_utc: new Date().toISOString(),
      browser: navigator.userAgent,
      three: '0.181.0',
      scene: 'dual-arm',
      seed: data[0].seed,
      model_sha256: data[0].model_hash,
      frames_per_pass: data[0].frames.length,
      skip_through_index: 12,
      passes: [],
    };
    for (const baseline of [true, false, false, true]) {
      el('status').textContent = 'Durchgang ' + (report.passes.length + 1) + ' von 4';
      await nextFrame();
      report.passes.push(await runPass(el('stage'), data, baseline));
    }
    report.summary = [true, false].map((baseline) => {
      const set = report.passes.filter((p) => p.baseline === baseline);
      return {
        mode: baseline ? 'Innengeometrie mitzeichnen' : 'Geschlossene Innengeometrie ausblenden',
        calls: set[0].draw_calls,
        triangles: set[0].triangles,
        raf: summarize(set.flatMap((p) => p.interval_ms)),
        submit: summarize(set.flatMap((p) => p.submit_ms)),
      };
    });
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
    el('file').href = objectUrl;
    const ms = (x) => x.toLocaleString('de-CH', { minimumFractionDigits: 1, maximumFractionDigits: 2 }) + ' ms';
    el('result').textContent = report.summary
      .map(
        (s) =>
          s.mode +
          '\n' +
          s.calls +
          ' Zeichenaufrufe · ' +
          s.triangles +
          ' Dreiecke\nBildabstand p50 / p95   ' +
          ms(s.raf.p50_ms) +
          ' / ' +
          ms(s.raf.p95_ms) +
          '\nJS-Submit p50 / p95     ' +
          ms(s.submit.p50_ms) +
          ' / ' +
          ms(s.submit.p95_ms),
      )
      .join('\n\n');
    el('file').hidden = el('result').hidden = false;
    el('status').textContent =
      'Messung abgeschlossen. ' +
      report.passes[0].device +
      ' · ' +
      report.passes[0].drawing_buffer_px.join(' × ') +
      ' px.';
  } catch (error) {
    el('status').textContent = error.message;
  } finally {
    el('stage').hidden = true;
    el('start').disabled = false;
  }
});
