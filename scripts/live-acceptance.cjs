const { chromium } = require(process.env.WERKNULL_PLAYWRIGHT || "playwright");
const fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
const url = process.env.WERKNULL_URL || "http://127.0.0.1:8137";
(async () => {
  const browser = await chromium.launch({
    channel: "chromium",
    args: ["--enable-unsafe-swiftshader"],
  });
  const c = await browser.newContext({
      viewport: { width: 1200, height: 900 },
    }),
    p = await c.newPage(),
    errors = [],
    out = {};
  p.on("pageerror", (e) => errors.push(e.message));
  try {
    await p.goto(url + "/#training");
    await p.locator("#job-updates").fill("35");
    await p.locator("#job-seed").fill("191");
    await p.locator("#job-approach").selectOption("bc");
    await p.locator("#submit-job").click();
    await p.waitForFunction(
      () => document.querySelector("#mode-chip")?.textContent === "Live",
    );
    const id = new URL(p.url()).hash.split("job=")[1];
    assert.ok(id);
    out.id = id;
    await p.locator("#matrix").click();
    assert.ok(await p.locator("#matrix-note").isVisible());
    await p.locator("#main-camera").click();
    await p.locator("#play").click();
    assert.equal(await p.locator("#mode-chip").textContent(), "Angehalten");
    const frozen = await p.locator("#now").textContent();
    const spectator = await c.newPage();
    await spectator.goto(url + "/#training?job=" + id);
    await spectator.waitForFunction(
      () => document.querySelector("#mode-chip")?.textContent === "Live",
    );
    assert.equal(await p.locator("#now").textContent(), frozen);
    await p.locator("#play").click();
    await p.waitForFunction(
      () => document.querySelector("#mode-chip")?.textContent === "Live",
    );
    out.two_spectators = true;
    await c.setOffline(true);
    await p.waitForFunction(() =>
      document
        .querySelector("#telemetry-state")
        ?.textContent.includes("Verbindung unterbrochen"),
    );
    const offlineTick = await p.locator("#selected-tick").textContent();
    await p.waitForTimeout(1700);
    assert.equal(await p.locator("#selected-tick").textContent(), offlineTick);
    await c.setOffline(false);
    await p.waitForFunction(
      () => document.querySelector("#mode-chip")?.textContent === "Live",
    );
    out.reconnect = true;
    const savedUrl = p.url();
    await spectator.close();
    await p.close();
    await new Promise((r) => setTimeout(r, 2300));
    const fresh = await c.newPage();
    await fresh.goto(savedUrl);
    await fresh.waitForFunction(
      () => document.querySelector("#mode-chip")?.textContent === "Live",
    );
    const jobs = await (await fresh.request.get(url + "/api/jobs")).json();
    assert.equal(jobs.filter((x) => x.config.id === id).length, 1);
    out.browser_closed = true;
    await fresh.locator("#stop-job").click();
    await fresh.waitForFunction(
      () => document.querySelector("#job-status")?.textContent === "gestoppt",
    );
    await fresh.locator("#fork-job").click();
    assert.equal(await fresh.locator("#job-arm").inputValue(), "B");
    assert.equal(await fresh.locator("#job-start").inputValue(), "job-" + id);
    await fresh.locator("#job-updates").fill("3");
    await fresh.locator("#job-pace").selectOption("fast");
    await fresh.locator("#submit-job").click();
    await fresh.waitForFunction(
      () => document.querySelector("#job-status")?.textContent === "fertig",
    );
    await fresh.locator("#job-result").click();
    await fresh.waitForFunction(() =>
      document
        .querySelector("#trial-record")
        ?.textContent.includes("Privater Checkpoint"),
    );
    out.adapted = true;
    assert.deepEqual(errors, []);
    console.log(out);
  } finally {
    if (process.env.WERKNULL_QA_REPORT)
      await fs.writeFile(
        process.env.WERKNULL_QA_REPORT,
        JSON.stringify({ out, errors }, null, 2),
      );
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
