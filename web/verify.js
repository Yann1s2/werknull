import { evaluate } from "./engine.js";
export async function weightHash(model) {
  const encoder = new TextEncoder(),
    schema = encoder.encode(model.schema),
    norm = encoder.encode(model.normalization);
  const bytes = new Uint8Array(
    schema.length + norm.length + 2 + 8 * model.weights.length,
  );
  bytes.set(schema, 0);
  bytes.set(norm, schema.length + 1);
  const view = new DataView(bytes.buffer),
    offset = schema.length + norm.length + 2;
  model.weights.forEach((w, i) => view.setFloat64(offset + 8 * i, w, true));
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function verifyReference(model, replays) {
  const hash = await weightHash(model),
    rows = [];
  for (const reference of replays) {
    const check = await evaluate(
      model,
      reference.arm,
      reference.hardware,
      reference.seed,
      reference.task,
    );
    if (reference.frames.length !== check.frames.length)
      throw Error("Unterschiedliche Zahl von Frames.");
    let maxAngle = 0,
      maxError = 0;
    for (let i = 0; i < reference.frames.length; i++) {
      const a = reference.frames[i],
        b = check.frames[i];
      if (a.tick !== b.tick || Math.abs(a.t_s - b.t_s) > 1e-12)
        throw Error("Unterschiedliche Zeitbasis.");
      maxAngle = Math.max(
        maxAngle,
        ...a.q_rad.map((val, j) => Math.abs(b.q_rad[j] - val)),
      );
      maxError = Math.max(maxError, Math.abs(a.error_mm - b.error_mm));
    }
    rows.push({
      arm: reference.arm,
      frames: check.frames.length,
      max_angle_rad: maxAngle,
      max_error_mm: maxError,
      weight_hash: hash,
      passed:
        hash === reference.model_hash &&
        hash === check.model_hash &&
        check.optimizer_steps === reference.optimizer_steps &&
        check.metrics.success === reference.metrics.success &&
        maxAngle <= 1e-7 &&
        maxError <= 1e-6,
    });
  }
  return rows;
}
