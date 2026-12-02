/* Keep one tab open; repeat the normal transfer, component and replay paths.
   Supply an explicit duration in minutes. JSONL is append-only, one line per completed cycle. */
const { chromium } = require(process.env.WERKNULL_PLAYWRIGHT || "playwright");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const url = process.env.WERKNULL_URL || "http://127.0.0.1:8137";
const out = process.env.WERKNULL_OUTPUT || "var/viewer-endurance.jsonl";
const minutes = Number(process.argv[2]);
if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 420)
  throw Error("Dauer in Minuten (0–420) angeben.");
async function main() {
  const deadline = Date.now() + minutes * 60000;
  const b = await chromium.launch({
    channel: "chromium",
    args: ["--enable-unsafe-swiftshader"],
  });
  const c = await b.newContext({
      viewport: { width: 1024, height: 768 },
      reducedMotion: "reduce",
    }),
    p = await c.newPage();
  const client = await c.newCDPSession(p),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await fs.mkdir(path.dirname(out), { recursive: true });
  const row = (x) =>
    fs.appendFile(
      out,
      JSON.stringify({ at: new Date().toISOString(), ...x }) + "\n",
    );
  try {
    await p.goto(url);
    await p.locator("#start").waitFor();
    await row({ start: true, minutes, browser: b.version() });
    let cycle = 0;
    while (Date.now() < deadline) {
      cycle++;
      await p.locator("#start").click();
      await p.waitForFunction(
        () =>
          document.querySelector("#mode-chip")?.textContent === "Evaluation",
      );
      await p.locator("#scrub").fill(String((cycle * 13) % 150));
      const tick = await p.locator("#selected-tick").textContent();
      assert.equal(tick, "Tick " + ((cycle * 13) % 150));
      await p.locator("#encoder").click();
      await p.waitForFunction(() =>
        document.querySelector("#pair-spec")?.textContent.includes("Endfehler"),
      );
      const bits = 5 + (cycle % 10);
      await p.locator("#hw-num").fill(String(bits));
      await p.locator("#apply-below").click();
      await p.waitForFunction(
        (bits) =>
          document
            .querySelector("#pair-spec")
            ?.textContent.includes("12 / " + bits + " Bit"),
        bits,
      );
      await p.locator("#batch").click();
      await p.locator("#batch-export").waitFor();
      const score = await p.locator("#batch-out b").textContent();
      await p.locator('nav [data-route="training"]').click();
      await p.locator("#stage-choice").selectOption({ index: cycle % 6 });
      await p.locator("#evaluation").click();
      await p.waitForFunction(
        () =>
          document.querySelector("#scene-title")?.textContent ===
          "Eingefrorene Policy",
      );
      await p.locator('nav [data-route="pruefstand"]').click();
      await p.locator("#start").waitFor();
      const n = await p.locator("#stage canvas[role=img]").count();
      assert.equal(n, 1);
      // Take the same post-GC measurement after every tenth round to isolate retained heap.
      const gc = cycle % 10 === 0 || cycle === 1;
      if (gc) await client.send("HeapProfiler.collectGarbage");
      const heap = await client.send("Runtime.getHeapUsage"),
        dom = await client.send("Memory.getDOMCounters");
      await row({
        cycle,
        bits,
        score,
        scene_canvases: n,
        post_gc: gc,
        heap_bytes: heap.usedSize,
        dom_nodes: dom.nodes,
        listeners: dom.jsEventListeners,
        errors: errors.slice(),
      });
      if (errors.length) throw Error(errors.join("; "));
      await p.evaluate(() => performance.clearResourceTimings());
      await new Promise((r) =>
        setTimeout(r, Math.max(0, Math.min(60000, deadline - Date.now()))),
      );
    }
    await row({ complete: true, cycles: cycle });
  } catch (e) {
    await row({ failure: e.message });
    throw e;
  } finally {
    await b.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
