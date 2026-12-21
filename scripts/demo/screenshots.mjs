/**
 * Captures the three README screenshots from the running web app (pnpm dev:web on port 5199).
 * Seeds the same library as record.mjs, then frames each view at 1440px wide in the dark theme.
 */
import { chromium } from "@playwright/test";
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_URL, seedLibrary } from "./seed.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "docs", "screenshots");
const WIDTH = 1440;

mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: 1000 },
    colorScheme: "dark",
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  const seeded = await seedLibrary(page);
  if (seeded.total !== 11) throw new Error(`Expected 11 seeded resources, got ${seeded.total}`);
  await page.waitForTimeout(1600);

  const report = {};

  // 1. Deck overview: header, sidebar and two complete rows of cards.
  {
    const metrics = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('[data-testid="resource-card"]')];
      const sixth = cards[5]?.getBoundingClientRect();
      const seventh = cards[6]?.getBoundingClientRect();
      return {
        cards: cards.length,
        secondRowBottom: sixth ? Math.ceil(sixth.bottom) : null,
        thirdRowTop: seventh ? Math.floor(seventh.top) : Number.POSITIVE_INFINITY,
        scrollHeight: document.documentElement.scrollHeight,
      };
    });
    if (!metrics.secondRowBottom) throw new Error("Deck overview did not render six cards");
    // End just above the third row: two complete rows, no peeking card tops.
    const height = Math.min(metrics.secondRowBottom + 12, metrics.thirdRowTop - 2);
    await page.setViewportSize({ width: WIDTH, height });
    await page.waitForTimeout(700);
    const file = path.join(OUT, "deck-overview.png");
    await page.screenshot({ path: file });
    report["deck-overview.png"] = { width: WIDTH, height, bytes: statSync(file).size };
  }

  // 2. Collections mosaic: three generated covers, nothing else on screen.
  {
    await page.setViewportSize({ width: WIDTH, height: 620 });
    await page.goto(`${APP_URL}/?view=collections`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("text=collections in this library");
    await page.waitForFunction(
      () => document.querySelectorAll("[aria-label^='Open collection ']").length === 3,
    );
    await page.waitForTimeout(1400);
    const file = path.join(OUT, "collections-mosaic.png");
    await page.screenshot({ path: file });
    report["collections-mosaic.png"] = { width: WIDTH, height: 620, bytes: statSync(file).size };
  }

  // 3. Settings / export: Appearance, Import and the backup reminder + export buttons.
  {
    await page.setViewportSize({ width: WIDTH, height: 620 });
    await page.goto(`${APP_URL}/?view=settings`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("text=Preferences are stored locally");
    await page.waitForTimeout(1800);
    const metrics = await page.evaluate(() => {
      const heading = [...document.querySelectorAll("h2, h3")].find(
        (node) => node.textContent.trim() === "Export",
      );
      const section = heading?.closest("section") ?? heading?.parentElement;
      const rect = section?.getBoundingClientRect();
      const next = section?.nextElementSibling?.getBoundingClientRect();
      return {
        exportBottom: rect ? Math.ceil(rect.bottom) : null,
        nextSectionTop: next ? Math.ceil(next.top) : null,
      };
    });
    // Frame ends right after the Export section, before the next section heading.
    const height = metrics.nextSectionTop ? metrics.nextSectionTop - 1 : 680;
    await page.setViewportSize({ width: WIDTH, height });
    await page.waitForTimeout(500);
    const file = path.join(OUT, "settings-export.png");
    await page.screenshot({ path: file });
    report["settings-export.png"] = {
      width: WIDTH,
      height,
      bytes: statSync(file).size,
      ...metrics,
    };
  }

  if (errors.length > 0) throw new Error(`App errors during capture:\n${errors.join("\n")}`);
  console.log(JSON.stringify(report, null, 2));
  await context.close();
} finally {
  await browser.close();
}
