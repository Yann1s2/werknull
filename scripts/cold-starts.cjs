/* Measure complete first loads in fresh browsers with fresh private services. */
const { chromium } = require(process.env.WERKNULL_PLAYWRIGHT || "playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { once } = require("node:events");

const root = path.resolve(__dirname, "..");
const firstPort = Number(process.env.WERKNULL_TEST_PORT || 8180);
const trials = Number(process.argv[2] || 12);

async function trial(index, scratch) {
  const port = firstPort + index;
  const url = "http://127.0.0.1:" + port;
  const env = {
    ...process.env,
    WERKNULL_PORT: String(port),
    WERKNULL_STORE: path.join(scratch, String(index)),
  };
  const processes = ["serve", "worker"].map((role) =>
    spawn(path.join(root, "target/release/werknull-server"), [role], {
      cwd: root,
      env,
      stdio: "inherit",
    }),
  );
  let browser;
  try {
    let ready = false;
    for (let attempt = 0; attempt < 100 && !ready; attempt++) {
      if (processes.some((p) => p.exitCode !== null))
        throw new Error("Privater Dienst vorzeitig beendet");
      try {
        ready = (await (await fetch(url + "/api/lab")).json()).worker_online;
      } catch {}
      if (!ready) await delay(70);
    }
    if (!ready) throw new Error("Dienst nicht bereit");
    browser = await chromium.launch({
      channel: "chromium",
      args: ["--enable-unsafe-swiftshader"],
    });
    const page = await browser.newPage({
      viewport: { width: 1440, height: 980 },
      reducedMotion: "reduce",
    });
    const start = performance.now();
    await page.goto(url, { waitUntil: "load", timeout: 13000 });
    const load_ms = performance.now() - start;
    await page.locator("#start").waitFor();
    if (
      !(await page
        .locator(".wordmark img")
        .evaluate((image) => image.complete && image.naturalWidth > 0))
    )
      throw new Error("Wortmarke unvollständig");
    return {
      trial: index + 1,
      load_ms: Math.round(load_ms),
      interactive_ms: Math.round(performance.now() - start),
    };
  } finally {
    if (browser) await browser.close();
    await Promise.all(
      processes.map(async (p) => {
        if (p.exitCode === null && p.signalCode === null) {
          const exit = once(p, "exit");
          p.kill();
          await exit;
        }
      }),
    );
  }
}

(async () => {
  if (!Number.isInteger(trials) || trials < 1 || trials > 100)
    throw new Error("1 bis 100 Durchläufe erwartet");
  const scratch = await fs.mkdtemp(
    path.join(os.tmpdir(), "werknull-first-load-"),
  );
  const result = [];
  try {
    for (let i = 0; i < trials; i++) result.push(await trial(i, scratch));
    console.log(JSON.stringify(result, null, 2));
    if (process.env.WERKNULL_QA_REPORT)
      await fs.writeFile(
        process.env.WERKNULL_QA_REPORT,
        JSON.stringify(result, null, 2),
      );
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
