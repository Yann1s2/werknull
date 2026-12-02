import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
const web = new URL('../web/', import.meta.url);
const load = async (name) => JSON.parse(await readFile(new URL('data/' + name, web), 'utf8'));
const model = await load('late.json');
const {instance} = await WebAssembly.instantiate(await readFile(new URL('engine.wasm', web)));
const wasm = instance.exports;
const enc = new TextEncoder();
const dec = new TextDecoder();
function evaluate(config) {
  const input = enc.encode(JSON.stringify({model, ...config}));
  const addr = wasm.wk_input(input.length);
  if (!addr) throw Error('Wasm input allocation failed');
  new Uint8Array(wasm.memory.buffer, addr, input.length).set(input);
  const out = wasm.wk_evaluate();
  return JSON.parse(dec.decode(new Uint8Array(wasm.memory.buffer, out, wasm.wk_output_len())));
}
const result = {};
for (const arm of ['A', 'B']) {
  const native = await load(arm.toLowerCase() + '.json');
  const replay = evaluate({arm, hardware:native.hardware, seed:native.seed, task:native.task});
  const error = Math.max(...native.frames.map((f, i) => Math.abs(f.error_mm - replay.frames[i].error_mm)));
  const angle = Math.max(...native.frames.flatMap((f, i) => f.q_rad.map((q, j) => Math.abs(q - replay.frames[i].q_rad[j]))));
  result[arm] = {max_error_delta_mm:error, max_joint_delta_rad:angle, hash_match:native.model_hash === replay.model_hash,
    same_success:native.metrics.success === replay.metrics.success, n_frames:replay.frames.length};
  if (error > 1e-6 || angle > 1e-7 || !result[arm].hash_match || !result[arm].same_success || replay.frames.length !== native.frames.length) {
    throw Error('Native and Wasm replays differ outside tolerance. ' + JSON.stringify(result));
  }
}
const baseline = await load('a.json');
for (const invalid of [{encoder_bits:1}, {delay_ms:400}, {payload_kg:-1}]) {
  const rejected = evaluate({arm:'A', hardware:{...baseline.hardware, ...invalid}, seed:81000, task:'Reach'});
  if (!rejected.error) throw Error('Wasm accepted unsupported hardware');
}
const start = performance.now();
for (let seed = 90000; seed < 90032; seed++) {
  for (const bits of [12,9]) {
    const metric = evaluate({arm:'A', hardware:{...baseline.hardware, encoder_bits:bits}, seed, task:'Reach', compact:true});
    if (!Number.isFinite(metric.end_error_mm)) throw Error('Invalid evaluation');
  }
}
result.batch64_wall_ms = performance.now() - start;
console.log(JSON.stringify(result));
