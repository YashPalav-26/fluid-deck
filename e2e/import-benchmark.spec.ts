/**
 * M9-030 / M9-031 — real-browser large-import benchmark.
 *
 * Measurement, not acceptance: it drives the real Import dialog in Chromium,
 * writes 10,000 deterministic bookmarks into real IndexedDB, repeats the run
 * (`IMPORT_BENCH_RUNS`, default 5) against a fresh browser context each time, and
 * writes raw runs plus median/p95 into `docs/M9_IMPORT_BENCHMARK_RESULTS.json`.
 *
 * Phases measured (all wall clock, from the browser):
 *   parse+validate+preview  file chosen -> preview counts visible
 *   commit                  "Import now" -> success summary
 *   batch intervals         polled from the live progress element (100 ms grid)
 * Responsiveness: long tasks (PerformanceObserver) and the largest
 * requestAnimationFrame gap during the commit, i.e. how long the UI was frozen.
 *
 * Run: pnpm exec playwright test --config=playwright.benchmark.config.ts
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";

const APP_URL = "http://127.0.0.1:5199";
const RESULTS_PATH = path.resolve("docs/M9_IMPORT_BENCHMARK_RESULTS.json");
const RESOURCE_COUNT = Number(process.env.IMPORT_BENCH_RESOURCES ?? 10_000);
const RUNS = Number(process.env.IMPORT_BENCH_RUNS ?? 5);

interface BenchProbe {
  longTasks: Array<{ start: number; duration: number }>;
  frames: number[];
  sampling: boolean;
}

declare global {
  interface Window {
    __importBench?: BenchProbe;
  }
}

/** Deterministic Netscape export: 10 parents x 50 children, 200 tags, 0-3 tags/item. */
function buildNetscapeHtml(count: number): string {
  let state = 20261201 >>> 0;
  const rng = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const words = [
    "alpha",
    "beta",
    "gamma",
    "delta",
    "epsilon",
    "zeta",
    "eta",
    "theta",
    "iota",
    "kappa",
  ];
  const types = ["article", "video", "tool", "other"];
  const domains = Array.from({ length: 50 }, (_, index) => `domain${index + 1}.example.com`);
  const tagNames = Array.from({ length: 200 }, (_, index) => `tag-${index + 1}`);

  const lines: string[] = [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    "<TITLE>Bookmarks</TITLE>",
    "<H1>Bookmarks</H1>",
    "<DL><p>",
  ];

  const perFolder = Math.max(1, Math.ceil(count / 500));

  let index = 0;
  for (let parent = 0; parent < 10; parent += 1) {
    lines.push(`    <DT><H3>Collection ${parent + 1}</H3>`);
    lines.push("    <DL><p>");
    for (let child = 0; child < 50; child += 1) {
      lines.push(`        <DT><H3>Collection ${parent + 1}-${child + 1}</H3>`);
      lines.push("        <DL><p>");
      for (let offset = 0; offset < perFolder && index < count; offset += 1) {
        const domain = domains[Math.floor(rng() * domains.length)]!;
        const type = types[Math.floor(rng() * types.length)]!;
        const wordCount = 1 + Math.floor(rng() * 3);
        const tags: string[] = [];
        for (let tag = 0; tag < wordCount; tag += 1) {
          const name = tagNames[Math.floor(rng() * tagNames.length)]!;
          if (!tags.includes(name)) tags.push(name);
        }
        const title = `Benchmark item ${index} ${words[Math.floor(rng() * words.length)]}`;
        const addDate = 1700000000 + index * 60;
        lines.push(
          `            <DT><A HREF="https://${domain}/bench/${type}/${index}" ADD_DATE="${addDate}" TAGS="${tags.join(",")}">${title}</A>`,
        );
        index += 1;
      }
      lines.push("        </DL><p>");
    }
    lines.push("    </DL><p>");
  }
  lines.push("</DL><p>");
  return lines.join("\n");
}

const percentile = (values: number[], p: number): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[rank]!;
};

const round = (value: number) => Math.round(value * 10) / 10;

async function installProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const probe: BenchProbe = { longTasks: [], frames: [], sampling: false };
    window.__importBench = probe;
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          probe.longTasks.push({ start: entry.startTime, duration: entry.duration });
        }
      }).observe({ type: "longtask", buffered: false });
    } catch {
      // longtask is Chromium-only; the frame gap still measures freezes.
    }
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      probe.frames.push(now - last);
      last = now;
      if (probe.sampling) requestAnimationFrame(tick);
    };
    probe.sampling = true;
    requestAnimationFrame(tick);
  });
}

async function readProbe(page: Page) {
  return page.evaluate(() => {
    const probe = window.__importBench;
    if (!probe) return { longTasks: [], frames: [], sampling: false };
    probe.sampling = false;
    return { longTasks: probe.longTasks, frames: probe.frames, sampling: probe.sampling };
  });
}

async function runOnce(browser: Browser, html: string, run: number) {
  const context = await browser.newContext({ baseURL: APP_URL });
  const page = await context.newPage();
  try {
    await page.goto("/");
    const settings = page.getByRole("button", { name: "Settings" });
    await settings.waitFor({ state: "visible", timeout: 30_000 });
    await installProbe(page);
    const heapBefore = await page.evaluate(
      () =>
        (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
          ?.usedJSHeapSize ?? 0,
    );

    const startedAt = Date.now();
    await settings.click();
    await page.getByRole("button", { name: "Import bookmarks" }).click();
    const dialog = page.getByRole("dialog", { name: "Import bookmarks" });
    await dialog.waitFor({ state: "visible" });

    const uploadedAt = Date.now();
    await dialog
      .getByLabel("Bookmark file")
      .setInputFiles({ name: "benchmark.html", mimeType: "text/html", buffer: Buffer.from(html) });
    await expect(dialog.getByText("New resources")).toBeVisible({ timeout: 300_000 });
    const previewedAt = Date.now();
    await expect(dialog.locator("dd").first()).toHaveText(String(RESOURCE_COUNT));

    const commitStartedAt = Date.now();
    await dialog.getByRole("button", { name: "Import now" }).click();

    const batches: Array<{ processed: number; at: number }> = [];
    const summary = dialog.getByText(new RegExp(`Imported ${RESOURCE_COUNT} new resources`));
    let settled = false;
    const done = summary.waitFor({ timeout: 1_800_000 }).then(() => {
      settled = true;
    });
    void done.catch(() => undefined);
    while (!settled) {
      const processed = await page.evaluate(() => {
        const element = document.querySelector('progress[aria-label="Import progress"]');
        return element === null ? null : Number(element.getAttribute("value") ?? "0");
      });
      if (processed !== null && processed > 0) {
        if (batches.length === 0 || batches[batches.length - 1]!.processed !== processed) {
          batches.push({ processed, at: Date.now() });
        }
      }
      await page.waitForTimeout(100);
    }
    await done;
    const committedAt = Date.now();

    const heapAfter = await page.evaluate(
      () =>
        (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
          ?.usedJSHeapSize ?? 0,
    );
    const stored = await page.evaluate(async () => {
      const open = indexedDB.open("fluid-deck");
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const count = (store: string) =>
        new Promise<number>((resolve, reject) => {
          const request = database.transaction(store, "readonly").objectStore(store).count();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const [resources, resourceTags, collections, tags] = await Promise.all([
        count("resources"),
        count("resourceTags"),
        count("collections"),
        count("tags"),
      ]);
      database.close();
      return { resources, resourceTags, collections, tags };
    });
    const probe = await readProbe(page);

    const batchIntervals = batches
      .slice(1)
      .map((batch, position) => batch.at - batches[position]!.at);
    const maxFrameGap = probe.frames.length === 0 ? 0 : Math.max(...probe.frames);
    const longTaskTotal = probe.longTasks.reduce((total, task) => total + task.duration, 0);

    return {
      run,
      openedMs: uploadedAt - startedAt,
      parseValidatePreviewMs: previewedAt - uploadedAt,
      commitMs: committedAt - commitStartedAt,
      totalMs: committedAt - uploadedAt,
      batchCount: batches.length,
      batchIntervalsMs: batchIntervals,
      batchMedianMs: percentile(batchIntervals, 50),
      longTasks: probe.longTasks.length,
      longTaskTotalMs: round(longTaskTotal),
      longestTaskMs: round(probe.longTasks.reduce((max, task) => Math.max(max, task.duration), 0)),
      maxFrameGapMs: round(maxFrameGap),
      heapBeforeMb: round(heapBefore / (1024 * 1024)),
      heapAfterMb: round(heapAfter / (1024 * 1024)),
      stored,
    };
  } finally {
    await context.close();
  }
}

test("M9-030/M9-031 10k import benchmark", async ({ browser }) => {
  test.setTimeout(1_800_000);
  const html = buildNetscapeHtml(RESOURCE_COUNT);
  const runs = [];
  for (let run = 1; run <= RUNS; run += 1) {
    const result = await runOnce(browser, html, run);
    console.log(
      `[import-bench] run ${run}/${RUNS}: parse+preview ${result.parseValidatePreviewMs} ms, commit ${result.commitMs} ms, longest task ${result.longestTaskMs} ms, max frame gap ${result.maxFrameGapMs} ms`,
    );
    expect(result.stored.resources).toBe(RESOURCE_COUNT);
    runs.push(result);
  }

  const summary = {
    measuredAt: new Date().toISOString(),
    environment: {
      browser: "chromium (Desktop Chrome)",
      indexedDb: "real browser IndexedDB",
      importFormat: "netscape-html",
      note: "No CPU throttling: this measures the app as the user runs it, not a slow-4G emulation.",
    },
    resources: RESOURCE_COUNT,
    runs: RUNS,
    raw: runs,
    summary: {
      parseValidatePreviewMs: {
        median: percentile(
          runs.map((run) => run.parseValidatePreviewMs),
          50,
        ),
        p95: percentile(
          runs.map((run) => run.parseValidatePreviewMs),
          95,
        ),
      },
      commitMs: {
        median: percentile(
          runs.map((run) => run.commitMs),
          50,
        ),
        p95: percentile(
          runs.map((run) => run.commitMs),
          95,
        ),
      },
      totalMs: {
        median: percentile(
          runs.map((run) => run.totalMs),
          50,
        ),
        p95: percentile(
          runs.map((run) => run.totalMs),
          95,
        ),
      },
      longestTaskMs: {
        median: percentile(
          runs.map((run) => run.longestTaskMs),
          50,
        ),
        p95: percentile(
          runs.map((run) => run.longestTaskMs),
          95,
        ),
      },
      maxFrameGapMs: {
        median: percentile(
          runs.map((run) => run.maxFrameGapMs),
          50,
        ),
        p95: percentile(
          runs.map((run) => run.maxFrameGapMs),
          95,
        ),
      },
    },
  };
  await fs.mkdir(path.dirname(RESULTS_PATH), { recursive: true });
  await fs.writeFile(RESULTS_PATH, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  console.log(`[import-bench] wrote ${RESULTS_PATH}`);
});
