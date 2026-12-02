import { evaluateMetrics } from "./engine.js";
self.onmessage = async (event) => {
  try {
    const { model, arm, baseline, variant, seeds, task, target } = event.data,
      rows = [];
    for (const seed of seeds) {
      const before = await evaluateMetrics(
        model,
        arm,
        baseline,
        seed,
        task,
        target,
      );
      const after = await evaluateMetrics(
        model,
        arm,
        variant,
        seed,
        task,
        target,
      );
      rows.push({ seed, before, after });
    }
    postMessage({ rows });
  } catch (e) {
    postMessage({ error: e.message });
  }
};
