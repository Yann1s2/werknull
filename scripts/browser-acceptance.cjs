/* Run against a private, disposable lab. Browser dependencies are separate from the app. */
const { chromium } = require(process.env.WERKNULL_PLAYWRIGHT || "playwright");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const address = process.env.WERKNULL_URL || "http://127.0.0.1:8137";
const out = process.env.WERKNULL_QA_OUT || "var/browser-acceptance";
async function main() {
  await fs.mkdir(out, { recursive: true });
  const browser = await chromium.launch({
    channel: "chromium",
    args: ["--enable-unsafe-swiftshader"],
  });
  const log = [],
    errors = [];
  let checks = 0;
  try {
    for (const width of [1440, 768, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: width === 390 ? 844 : 980 },
        deviceScaleFactor: 1,
        reducedMotion: "reduce",
      });
      const p = await context.newPage();
      p.setDefaultTimeout(13000);
      p.on("pageerror", (e) => {
        errors.push(e.stack || String(e));
        console.error(e.stack || e);
      });
      const check = (cond, label) => {
        assert.ok(cond, label);
        log.push({ width, label });
        checks++;
      };
      const fit = async (label) =>
        check(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          label + " passt in das Fenster",
        );
      await p.goto(address);
      await p.locator("#start").waitFor();
      await p.evaluate(() => document.fonts.ready);
      await fit("Prüfstand");
      check(
        (await p.locator("#mode-chip").textContent()) === "Aufzeichnung",
        "Frisches Profil liest Referenz-Replay",
      );
      await p.locator("#how").click();
      check(await p.locator("dialog[open]").isVisible(), "Erklärung offen");
      await p.keyboard.press("Escape");
      await p.locator("#start").click();
      await p.waitForFunction(
        () =>
          document.querySelector("#mode-chip")?.textContent === "Evaluation",
      );
      await p.locator("#scrub").fill("45");
      await p.locator("#scrub").press("ArrowRight");
      check(
        (await p.locator("#selected-tick").textContent()).includes("46"),
        "Zeitcursor und Gelenkwert synchron",
      );
      await p.locator("#trace").click();
      await p.locator("#peak").click();
      check(
        !!(await p.locator("#peak-value").innerText()),
        "Maximum der Abweichung gefunden",
      );
      if (width === 1440) {
        await p.evaluate(() => scrollTo(0, 0));
        await p.screenshot({ path: path.join(out, "transfer.png") });
      }
      await p.locator("#setup summary").click();
      await p.locator("#model-choice").selectOption("initial");
      await p.locator("#rerun").click();
      await p.waitForFunction(() =>
        document
          .querySelector("#trial-record")
          ?.textContent.includes("Untrainiert"),
      );
      await p.locator("#command").fill("Hebe den Tisch an");
      const before = await p.locator("#trial-record").innerText();
      await p.locator("#command-run").click();
      check(
        (await p.locator("#recognized").innerText()).includes("Unbekannter"),
        "Unbekannter Auftrag abgewiesen",
      );
      check(
        before === (await p.locator("#trial-record").innerText()),
        "Keine neue Konfiguration nach unbekanntem Auftrag",
      );
      await p.locator("#model-choice").selectOption("late");
      await p.locator("#command").fill("Halte über dem rechten gelben Feld");
      await p.locator("#command-run").click();
      check(
        (await p.locator("#recognized").innerText()).includes("rechts · gelb"),
        "Grammatik übersetzt Verb, Position, Farbe",
      );
      await p.locator("#encoder").click();
      await p.locator("#hw-num").waitFor();
      await p.waitForFunction(() =>
        document.querySelector("#pair-spec")?.textContent.includes("Bit"),
      );
      check(
        (await p.locator("#hw-num").inputValue()) === "9",
        "Ein Klick dupliziert 12→9 Bit",
      );
      await fit("Werkbank");
      if (width === 1440) {
        await p.evaluate(() => scrollTo(0, 0));
        await p.screenshot({ path: path.join(out, "werkbank.png") });
      }
      await p.locator("#hw-num").fill("7");
      await p.locator("#apply-below").click();
      await p.locator("#scrub").fill("56");
      await p.locator("#inspect-arm").selectOption("1");
      await p.locator("#channel").selectOption("encoder");
      check(
        (await p.locator("#selected-tick").textContent()).includes("56"),
        "Hardwarediagnose am gewählten Frame",
      );
      if (width === 1440) {
        await p.locator("#diagnostic").scrollIntoViewIfNeeded();
        await p.screenshot({ path: path.join(out, "hardwarediagnose.png") });
      }
      await p.locator("#batch").click();
      await p.locator("#batch-export").waitFor();
      check(
        (await p.locator("#batch-out").innerText()).includes("/32"),
        "32 Paare tatsächlich berechnet",
      );
      const dl = p.waitForEvent("download");
      await p.locator("#batch-export").click();
      const result = await dl;
      const batch = JSON.parse(await fs.readFile(await result.path()));
      check(
        batch.rows.length === 32 && new Set(batch.seeds).size === 32,
        "Paarweiser Export vollständig",
      );
      await p.locator("#reset").click();
      check(
        (await p.locator("#hw-num").inputValue()) === "12",
        "Baseline wiederhergestellt",
      );
      await p.locator(".archive").click();
      await p.locator(".wn-fact summary").first().click();
      check(
        await p.locator(".wn-fact[open] a").first().isVisible(),
        "Originalquelle öffnet sich per Fakt",
      );
      await fit("Bibliothek");
      await p.locator('nav [data-route="training"]').click();
      await p.locator("#stage-choice").waitFor();
      await p.locator("#stage-choice").selectOption({ index: 3 });
      await p.locator("#evaluation").click();
      await p.waitForFunction(
        () =>
          document.querySelector("#scene-title")?.textContent ===
          "Eingefrorene Policy",
      );
      check(
        (await p.locator("#learning-metrics").innerText()).includes(
          "Validierung",
        ),
        "Lernchronik und Validierung geladen",
      );
      await p.locator("#compare-stages").click();
      await p.waitForFunction(
        () =>
          document.querySelector("#scene-title")?.textContent ===
          "Früher und später Checkpoint",
      );
      await fit("Trainingssaal");
      await p.locator('nav [data-route="protokoll"]').click();
      await p.locator("#filter-seed").selectOption("29");
      await p.locator("#filter-task").selectOption("Impulse");
      check(
        (await p.locator("#study-table").innerText()).includes("/32"),
        "Filter verwendet echte Seedgruppe",
      );
      await fit("Versuchsprotokoll");
      const dl2 = p.waitForEvent("download");
      await p.locator("#export-both").click();
      const payload = JSON.parse(await fs.readFile(await (await dl2).path()));
      check(
        payload.replays[0].seed === payload.replays[1].seed &&
          payload.replays[0].model_hash !== payload.replays[1].model_hash,
        "Untrainiertes und trainiertes Modell mit gleichem Seed exportiert",
      );
      await p
        .locator("#import-replay")
        .setInputFiles({
          name: "vergleich.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(payload)),
        });
      await p.waitForFunction(() =>
        document
          .querySelector("#import-error")
          ?.textContent.includes("geladen"),
      );
      check(
        await p.locator("#instrument").isVisible(),
        "Eigene Datei abspielbar",
      );
      if (width === 390) {
        await p.locator('nav [data-route="pruefstand"]').click();
        await p.locator("#start").waitFor();
        await p.evaluate(
          () => (document.documentElement.style.fontSize = "150%"),
        );
        await fit("Prüfstand bei 150% Schrift");
        await p.screenshot({ path: path.join(out, "mobile-large-text.png") });
      }
      await context.close();
    }
    assert.deepEqual(errors, [], "Browserfehler");
  } finally {
    await fs.writeFile(
      path.join(out, "acceptance.json"),
      JSON.stringify({ checks, errors, log }, null, 2),
    );
    await browser.close();
  }
  console.log(checks + " Prüfungen bestanden.");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
