const encoder = new TextEncoder();
const decoder = new TextDecoder();
let loading;

async function engine() {
  if (!loading) {
    loading = (async () => {
      const response = await fetch(new URL("./engine.wasm", import.meta.url));
      if (!response.ok)
        throw new Error("Rust-Simulation konnte nicht geladen werden.");
      const bytes = await response.arrayBuffer();
      return (await WebAssembly.instantiate(bytes, {})).instance.exports;
    })().catch((error) => {
      loading = undefined;
      throw error;
    });
  }
  return loading;
}

async function request(config) {
  const wasm = await engine();
  const input = encoder.encode(JSON.stringify(config));
  const addr = wasm.wk_input(input.length);
  if (!addr) throw new Error("Versuch überschreitet das Datenlimit.");
  new Uint8Array(wasm.memory.buffer, addr, input.length).set(input);
  const output = wasm.wk_evaluate();
  const result = JSON.parse(
    decoder.decode(
      new Uint8Array(wasm.memory.buffer, output, wasm.wk_output_len()),
    ),
  );
  if (result.error) throw new Error(result.error);
  return result;
}

export const defaultHardware = Object.freeze({
  torque_nm: 8,
  encoder_bits: 12,
  delay_ms: 0,
  payload_kg: 0,
});
export function evaluate(model, arm, hardware, seed, task, target = null) {
  return request({ model, arm, hardware, seed, task, target });
}
export function evaluateMetrics(
  model,
  arm,
  hardware,
  seed,
  task,
  target = null,
) {
  return request({ model, arm, hardware, seed, task, target, compact: true });
}

export function inspectNetwork(model, replay) {
  return request({
    model,
    arm: replay.arm,
    hardware: replay.hardware,
    seed: replay.seed,
    task: replay.task,
    target: replay.target_m,
    inspect: true,
  });
}
