/** Export -> fresh browser import keeps the captured thumbnail ahead of the remote og:image. */
import { expect, test, type Browser, type Page } from "@playwright/test";
import fs from "node:fs/promises";

const REMOTE_COVER = "https://cdn.example/remote-og-image.png";

interface Seed {
  id: string;
  url: string;
}

async function seedCapturedResource(page: Page): Promise<Seed & { thumbnail: string }> {
  const seed = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 400;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#0f766e";
    context.fillRect(0, 0, 640, 400);
    context.fillStyle = "#f8fafc";
    context.font = "bold 48px sans-serif";
    context.fillText("Local screenshot", 120, 220);
    const thumbnail = canvas.toDataURL("image/jpeg", 0.8);
    const id = crypto.randomUUID();
    const url = "https://thumb-roundtrip.example/page";
    const now = Date.now();
    const row = {
      id,
      url,
      canonicalUrl: url,
      title: "Captured thumbnail page",
      description: "",
      thumbnailUrl: "https://cdn.example/remote-og-image.png",
      thumbnail,
      faviconUrl: "",
      domain: "thumb-roundtrip.example",
      type: "article",
      source: "import",
      notes: "",
      extractionStatus: "complete",
      extractionNotes: [],
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: null,
      deletedAt: null,
    };
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("fluid-deck");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const request = database
          .transaction("resources", "readwrite")
          .objectStore("resources")
          .put(row);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
    } finally {
      database.close();
    }
    return { id, url, thumbnail };
  });
  return seed;
}

function cardImage(page: Page) {
  return page
    .getByTestId("resource-card")
    .filter({ hasText: "Captured thumbnail page" })
    .getByTestId("resource-thumbnail-image");
}

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
}

async function newAppPage(browser: Browser, url: string) {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  await page.goto(url);
  return { context, page };
}

test.describe("thumbnail round-trip", () => {
  test("JSON export and import in a fresh browser restore the captured thumbnail, not og:image", async ({
    page,
    browser,
  }, testInfo) => {
    const appUrl = testInfo.project.use.baseURL ?? "http://127.0.0.1:5199";
    await page.goto(appUrl);
    await expect(page.getByRole("heading", { name: "Fluid Deck" })).toBeVisible();

    const seed = await seedCapturedResource(page);
    expect(seed.thumbnail).toMatch(/^data:image\/jpeg;base64,/);
    await page.reload();
    await expect(page.getByText("Showing 1 of 1 resources")).toBeVisible();
    expect(await cardImage(page).getAttribute("src")).toBe(seed.thumbnail);

    await openSettings(page);
    await page.getByRole("button", { name: "Export library" }).click();
    const exportDialog = page.getByRole("dialog", { name: "Export library" });
    await expect(
      exportDialog.getByRole("checkbox", { name: "Include captured thumbnails" }),
    ).toBeChecked();
    const jsonPath = testInfo.outputPath("library.json");
    const downloadPromise = page.waitForEvent("download");
    await exportDialog.getByRole("button", { name: "Export file" }).click();
    const download = await downloadPromise;
    await download.saveAs(jsonPath);
    await exportDialog.getByRole("button", { name: "Cancel" }).click();

    const exported = JSON.parse(await fs.readFile(jsonPath, "utf8")) as {
      items: Array<{ link: string; cover: string; thumbnail?: string }>;
    };
    const item = exported.items.find((entry) => entry.link === seed.url);
    expect(item?.thumbnail).toBe(seed.thumbnail);
    expect(item?.cover).toBe(REMOTE_COVER);

    const { context, page: fresh } = await newAppPage(browser, appUrl);
    try {
      await openSettings(fresh);
      await fresh.getByRole("button", { name: "Import bookmarks" }).click();
      const importDialog = fresh.getByRole("dialog", { name: "Import bookmarks" });
      await importDialog.getByLabel("Bookmark file").setInputFiles(jsonPath);
      await expect(importDialog.getByText("New resources")).toBeVisible();
      await expect(importDialog.locator("dd").first()).toHaveText("1");
      await importDialog.getByRole("button", { name: "Import now" }).click();
      await expect(importDialog.getByText(/Imported 1 new resources\./)).toBeVisible({
        timeout: 30_000,
      });
      await importDialog.getByRole("button", { name: "Done" }).click();

      await fresh.getByRole("button", { name: "All resources" }).click();
      await expect(fresh.getByText("Showing 1 of 1 resources")).toBeVisible();
      const src = await cardImage(fresh).getAttribute("src");
      expect(src).toBe(seed.thumbnail);
      expect(src).not.toBe(REMOTE_COVER);
      await expect(fresh.getByTestId("thumbnail-placeholder")).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
