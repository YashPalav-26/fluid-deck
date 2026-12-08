import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { chromium, expect, test, type Page, type Worker } from "@playwright/test";

/**
 * EXT-008 — real-browser acceptance for captured page thumbnails.
 *
 * The extension is the built one, the page is served over real HTTP, and the
 * capture goes through the production path (background → `captureVisibleTab` →
 * 640×400 WebP → durable outbox → bridge → Dexie → card). Nothing is mocked; the
 * only seam is the `__fluidDeck` service-worker global the background exposes.
 *
 * What this proves that unit tests cannot: the screenshot really is taken from
 * the live tab, the encoded string really fits the bridge envelope, and the card
 * really renders it.
 */

const EXTENSION_PATH = path.resolve("apps/extension/.output/chrome-mv3");
const APP_URL = "http://127.0.0.1:5199/";

interface CaptureApi {
  transport: { knownTabs(): number[] };
  queue(): Array<{ captureId: string }>;
  captureActiveTab(trigger: "command" | "context-menu"): Promise<{ status: string; url?: string }>;
}

interface StoredRow {
  url: string;
  thumbnail?: string;
  thumbnailUrl?: string;
}

test.describe.configure({ timeout: 120_000 });

let server: Server;
let fixtureBase = "";

/** A page with large, recognisable blocks so a screenshot is not blank. */
function tallPage(): string {
  return `<!doctype html><html><head><meta charset="utf-8">
    <title>Thumbnail fixture page</title>
    <meta property="og:title" content="Thumbnail fixture page">
    <meta property="og:description" content="Captured from the viewport">
    <meta property="og:image" content="/missing-og-image.png">
    <style>body{margin:0;font-family:sans-serif}
      header{height:180px;background:#0f766e;color:#fff;display:flex;align-items:center;justify-content:center;font-size:28px}
      section{height:220px;background:#f1f5f9;display:flex;align-items:center;justify-content:center;font-size:22px}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:12px}
      .grid div{height:160px;background:#e2e8f0;border-radius:8px}
    </style></head>
    <body><header>Fluid Deck thumbnail fixture</header>
      <section>Visible content the capture should show</section>
      <div class="grid"><div></div><div></div><div></div><div></div></div>
      <section>Second block</section>
    </body></html>`;
}

test.beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.url === "/missing-og-image.png") {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(tallPage());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  fixtureBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function readStoredRow(page: Page, url: string): Promise<StoredRow | undefined> {
  return page.evaluate(async (target) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("fluid-deck");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<StoredRow | undefined>((resolve, reject) => {
        const request = database
          .transaction("resources", "readonly")
          .objectStore("resources")
          .getAll();
        request.onsuccess = () =>
          resolve((request.result as StoredRow[]).find((row) => row.url === target));
        request.onerror = () => reject(request.error);
      });
    } finally {
      database.close();
    }
  }, url);
}

test("a saved page lands with a 640×400 captured thumbnail and no broken image", async () => {
  expect(
    existsSync(EXTENSION_PATH),
    `Missing ${EXTENSION_PATH} — run \`pnpm build\` before \`pnpm test:e2e\`.`,
  ).toBe(true);

  const userDataDir = await mkdtemp(path.join(tmpdir(), "fd-thumbnail-e2e-"));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
  });

  try {
    const worker: Worker =
      context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));

    await expect
      .poll(
        () =>
          worker.evaluate(
            () => typeof (globalThis as unknown as { __fluidDeck?: CaptureApi }).__fluidDeck,
          ),
        { timeout: 30_000 },
      )
      .toBe("object");

    const app = await context.newPage();
    await app.goto(APP_URL);
    await expect(app.getByRole("heading", { name: "Fluid Deck" })).toBeVisible();

    // The app tab has to be registered before the capture, or the outbox holds
    // the record until the next retry.
    await expect
      .poll(
        () =>
          worker.evaluate(() =>
            (
              globalThis as unknown as { __fluidDeck: CaptureApi }
            ).__fluidDeck.transport.knownTabs(),
          ),
        { timeout: 30_000 },
      )
      .not.toHaveLength(0);

    const target = await context.newPage();
    const url = `${fixtureBase}/article`;
    await target.goto(url);
    await target.bringToFront();

    const outcome = await worker.evaluate(() =>
      (globalThis as unknown as { __fluidDeck: CaptureApi }).__fluidDeck.captureActiveTab(
        "command",
      ),
    );
    expect(outcome).toMatchObject({ status: "accepted", url });

    // The queue only clears on the ACK the web app posts after its commit.
    await expect
      .poll(
        () =>
          worker.evaluate(
            () => (globalThis as unknown as { __fluidDeck: CaptureApi }).__fluidDeck.queue().length,
          ),
        { timeout: 30_000 },
      )
      .toBe(0);

    const row = await readStoredRow(app, url);
    expect(row).toBeDefined();
    expect(row!.thumbnail).toMatch(/^data:image\/(webp|jpeg);base64,/);
    // The page's og:image is a 404 on purpose: the capture must not depend on it.
    expect(row!.thumbnailUrl).toBe(`${fixtureBase}/missing-og-image.png`);

    const size = await app.evaluate(async (source) => {
      const bitmap = await createImageBitmap(await (await fetch(source)).blob());
      return { width: bitmap.width, height: bitmap.height };
    }, row!.thumbnail!);
    expect(size).toEqual({ width: 640, height: 400 });

    // The card renders the captured string, and there is no broken <img> left.
    const card = app.getByTestId("resource-card").filter({ hasText: "Thumbnail fixture page" });
    await expect(card).toBeVisible();
    const image = card.getByTestId("resource-thumbnail-image");
    await expect(image).toBeVisible();
    expect(await image.getAttribute("src")).toMatch(/^data:image\/(webp|jpeg);base64,/);
    await expect(card.getByTestId("thumbnail-placeholder")).toHaveCount(0);
  } finally {
    await context.close();
    await rm(userDataDir, { recursive: true, force: true });
  }
});
