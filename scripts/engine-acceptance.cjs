const { chromium, webkit, firefox } = require(
  process.env.WERKNULL_PLAYWRIGHT || "playwright",
);
const fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
(async () => {
  const url = process.env.WERKNULL_URL || "http://127.0.0.1:8137",
    results = [];
  for (const [engine, type] of Object.entries({ chromium, webkit, firefox })) {
    let b;
    try {
      const opts =
        engine === "chromium"
          ? { channel: "chromium", args: ["--enable-unsafe-swiftshader"] }
          : {};
      b = await type.launch(opts);
      const p = await b.newPage({ viewport: { width: 768, height: 1024 } });
      p.setDefaultTimeout(13000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(url + "/#protokoll", {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      await p.locator("#verify").click();
      await p.locator("#verify-export").waitFor();
      assert.match(
        await p.locator("#parity").textContent(),
        /Arm B · bestätigt/,
      );
      await p.locator('nav [data-route="training"]').click();
      await p.locator("#evaluation").click();
      await p.locator("#activity-panel .neurons").waitFor();
      await p.locator("#scrub").fill("47");
      assert.match(
        await p.locator("#activity-panel [data-tick]").textContent(),
        /47/,
      );
      assert.equal(await p.locator(".neuron-row i").count(), 48);
      await p.locator('nav [data-route="pruefstand"]').click();
      await p.locator("#setup summary").click();
      await p.locator("#command").fill("Halte über dem gelben Feld");
      await p.locator("#command-run").click();
      await p.waitForFunction(() =>
        document
          .querySelector("#recognized")
          .textContent.includes("Mitte · gelb"),
      );
      await p.locator("#morphology").click();
      await p.locator("dialog[open]").waitFor();
      assert.match(await p.locator("#help-body").textContent(), /0,78/);
      await p.keyboard.press("Escape");
      await p.locator(".archive").click();
      await p.locator("#explode-distance").waitFor();
      const gear = p
        .getByRole("button", { name: "Getriebe", exact: false })
        .first();
      let gearOpen = false;
      await gear.waitFor();
      await gear.click();
      gearOpen = (await p.locator(".wn-part[open]").count()) > 0;
      assert.ok(gearOpen, "Getriebe muss den Stücklisteneintrag öffnen");
      await p.locator("#motor-link").click();
      await p.waitForFunction(() =>
        document.querySelector("#pair-spec")?.textContent.includes("Endfehler"),
      );
      assert.equal(await p.locator("#part").inputValue(), "motor");
      await p.locator("#hw-num").fill("0");
      await p.locator("#apply-below").click();
      await p.waitForFunction(() =>
        document
          .querySelector("#pair-spec")
          .textContent.includes("8,00 / 0,00 Nm"),
      );
      await p.locator("#hardware-arm").selectOption("B");
      await p.waitForFunction(() =>
        document.querySelector("#pair-spec")?.textContent.includes("Endfehler"),
      );
      await p.locator("#part").selectOption("delay");
      await p.waitForFunction(() =>
        document.querySelector("#pair-spec")?.textContent.includes("80 ms"),
      );
      await p.locator("#part").selectOption("payload");
      await p.waitForFunction(() =>
        document.querySelector("#pair-spec")?.textContent.includes("0,25 kg"),
      );
      await p.locator('nav [data-route="pruefstand"]').click();
      await p.locator("#film").click();
      await p.waitForFunction(
        () => document.querySelector("video")?.readyState >= 1,
      );
      const seconds = await p.locator("video").evaluate((v) => v.duration);
      assert.ok(seconds > 9 && seconds < 10);
      assert.deepEqual(errors, []);
      results.push({
        engine,
        version: b.version(),
        parity: true,
        neurons: 48,
        workbench: true,
        gearOpen,
        video_s: seconds,
        errors,
      });
    } catch (e) {
      results.push({ engine, error: e.stack });
    } finally {
      if (b) await b.close();
    }
  }
  if (process.env.WERKNULL_QA_REPORT)
    await fs.writeFile(
      process.env.WERKNULL_QA_REPORT,
      JSON.stringify(results, null, 2),
    );
  console.log(results);
  if (results.some((x) => x.error)) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
