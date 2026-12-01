/**
 * M9-020..023 - export scope coverage in a real browser against real IndexedDB.
 *
 * 1. Current filter is unavailable with no criteria and exports every match when
 *    a query is active.
 * 2. Selected exports only the ticked cards, and the selection does not leak into
 *    an "Everything" export opened from Settings.
 * 3. Flatten writes full-path folders for HTML and survives a re-import.
 */
import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";

const NESTED_HTML = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><A HREF="https://flat.example/root" ADD_DATE="1700000000">Root bookmark</A>
    <DT><H3 ADD_DATE="1700000000">Dev</H3>
    <DL><p>
        <DT><A HREF="https://flat.example/dev" ADD_DATE="1700000000">Dev bookmark</A>
        <DT><H3 ADD_DATE="1700000000">Tools</H3>
        <DL><p>
            <DT><A HREF="https://flat.example/tools" ADD_DATE="1700000000">Tools bookmark</A>
        </DL><p>
    </DL><p>
</DL><p>
`;

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
}

async function importFile(page: Page, path: string, expectedNew: number) {
  await openSettings(page);
  await page.getByRole("button", { name: "Import bookmarks" }).click();
  const dialog = page.getByRole("dialog", { name: "Import bookmarks" });
  await dialog.getByLabel("Bookmark file").setInputFiles(path);
  await expect(dialog.getByText("New resources")).toBeVisible();
  await dialog.getByRole("button", { name: "Import now" }).click();
  await expect(
    dialog.getByText(new RegExp(`Imported ${expectedNew} new resources\\.`)),
  ).toBeVisible({ timeout: 60_000 });
  await dialog.getByRole("button", { name: "Done" }).click();
}

async function openExport(page: Page) {
  await page.getByRole("button", { name: "Export library" }).click();
  return page.getByRole("dialog", { name: "Export library" });
}

async function download(page: Page, destination: string) {
  const dialog = page.getByRole("dialog", { name: "Export library" });
  const downloadPromise = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export file" }).click();
  const file = await downloadPromise;
  await file.saveAs(destination);
  return destination;
}

interface ExportedJson {
  items: Array<{ link: string }>;
  resourceCount: number;
  truncated: boolean;
  collections: Array<{ title: string }>;
}

test.describe("M9 WS-B export scopes", () => {
  test("current filter is unavailable without criteria and exports every match", async ({
    page,
  }, testInfo) => {
    const appUrl = testInfo.project.use.baseURL ?? "http://127.0.0.1:5199";
    const htmlPath = testInfo.outputPath("bookmarks.html");
    const jsonPath = testInfo.outputPath("filter.json");
    await fs.writeFile(htmlPath, NESTED_HTML, "utf8");
    await page.goto(appUrl);
    await importFile(page, htmlPath, 3);

    // No active query or facets: the scope refuses instead of exporting everything.
    await openSettings(page);
    let dialog = await openExport(page);
    await expect(dialog.getByRole("radio", { name: /Current filter/ })).toBeDisabled();
    await expect(dialog.getByText("No search or filters are active.")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("button", { name: "All resources" }).click();
    await page.getByRole("searchbox").fill("Tools bookmark");
    await expect(page.getByTestId("grid-count")).toContainText("of 1 resources");

    await openSettings(page);
    dialog = await openExport(page);
    const radio = dialog.getByRole("radio", { name: "Current filter (1)" });
    await expect(radio).toBeEnabled();
    await radio.check();
    await dialog.getByLabel("Format").selectOption("json");
    await download(page, jsonPath);

    const data = JSON.parse(await fs.readFile(jsonPath, "utf8")) as ExportedJson;
    expect(data.resourceCount).toBe(1);
    expect(data.truncated).toBe(true);
    expect(data.items.map((item) => item.link)).toEqual(["https://flat.example/tools"]);
  });

  test("selected exports only the ticked cards and never leaks into Everything", async ({
    page,
  }, testInfo) => {
    const appUrl = testInfo.project.use.baseURL ?? "http://127.0.0.1:5199";
    const htmlPath = testInfo.outputPath("bookmarks.html");
    const selectedPath = testInfo.outputPath("selected.json");
    const allPath = testInfo.outputPath("all.json");
    await fs.writeFile(htmlPath, NESTED_HTML, "utf8");
    await page.goto(appUrl);
    await importFile(page, htmlPath, 3);
    await page.getByRole("button", { name: "All resources" }).click();

    await page.getByRole("checkbox", { name: "Select Tools bookmark" }).check();
    await page.getByRole("checkbox", { name: "Select Dev bookmark" }).check();
    await expect(page.getByRole("status").filter({ hasText: "selected" })).toHaveText(
      "2 resources selected",
    );

    await page.getByRole("button", { name: "Export selected…" }).click();
    let dialog = page.getByRole("dialog", { name: "Export library" });
    await expect(dialog.getByRole("radio", { name: "Selected resources (2)" })).toBeChecked();
    await download(page, selectedPath);
    await dialog.getByRole("button", { name: "Cancel" }).click();

    const selected = JSON.parse(await fs.readFile(selectedPath, "utf8")) as ExportedJson;
    expect(selected.resourceCount).toBe(2);
    expect(selected.items.map((item) => item.link).sort()).toEqual([
      "https://flat.example/dev",
      "https://flat.example/tools",
    ]);

    // A fresh dialog from Settings must still default to the whole library.
    await openSettings(page);
    dialog = await openExport(page);
    await expect(dialog.getByRole("radio", { name: "Everything" })).toBeChecked();
    await download(page, allPath);
    const all = JSON.parse(await fs.readFile(allPath, "utf8")) as ExportedJson;
    expect(all.resourceCount).toBe(3);
    expect(all.truncated).toBe(false);
  });

  test("flatten HTML writes full-path folders and re-imports them", async ({
    page,
    browser,
  }, testInfo) => {
    const appUrl = testInfo.project.use.baseURL ?? "http://127.0.0.1:5199";
    const htmlPath = testInfo.outputPath("bookmarks.html");
    const flatPath = testInfo.outputPath("flat.html");
    await fs.writeFile(htmlPath, NESTED_HTML, "utf8");
    await page.goto(appUrl);
    await importFile(page, htmlPath, 3);

    await openSettings(page);
    const dialog = await openExport(page);
    await dialog.getByLabel("Format").selectOption("html");
    const flatten = dialog.getByRole("checkbox", { name: /Flatten collections/ });
    await expect(flatten).toBeEnabled();
    await flatten.check();
    await download(page, flatPath);
    await dialog.getByRole("button", { name: "Cancel" }).click();

    const flat = await fs.readFile(flatPath, "utf8");
    expect(flat).toContain(">Dev / Tools</H3>");
    expect(flat).not.toContain(">Tools</H3>");
    // Root list plus one flat folder per full path (the importer files the root
    // bookmark under its synthesized "Unorganized" folder).
    expect(flat.split("<DL><p>")).toHaveLength(5);

    const context = await browser.newContext({ acceptDownloads: true });
    const fresh = await context.newPage();
    try {
      await fresh.goto(appUrl);
      await importFile(fresh, flatPath, 3);
      await openSettings(fresh);
      const reimported = await openExport(fresh);
      await reimported.getByLabel("Format").selectOption("json");
      const roundTrip = testInfo.outputPath("flat.json");
      await download(fresh, roundTrip);
      const data = JSON.parse(await fs.readFile(roundTrip, "utf8")) as ExportedJson;
      expect(data.resourceCount).toBe(3);
      expect(data.collections.map((collection) => collection.title).sort()).toEqual([
        "Dev",
        "Dev / Tools",
        "Unorganized",
      ]);
    } finally {
      await context.close();
    }
  });
});
