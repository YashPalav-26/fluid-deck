/**
 * Demo seed for the Fluid Deck web app: loads the curated sample library (10 links,
 * 3 collections, tags), adds one more open-source repo, and staggers createdAt so
 * the grid has a stable order and believable dates. Dev-server only: it imports the
 * app's own modules through Vite, so nothing here ships in a production bundle.
 */
export const APP_URL = process.env.DEMO_APP_URL ?? "http://127.0.0.1:5199";

/** The repo the demo saves by hand in beat 2. */
export const DEMO_REPO = {
  url: "https://github.com/pmndrs/zustand",
  title: "Zustand",
  collection: "Developer Tools",
};

export async function seedLibrary(page) {
  await page.goto(APP_URL, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("nav[aria-label='Library']");

  // Start from an empty library so every run records the same deck.
  await page.evaluate(async () => {
    const { db } = await import("/src/persistence/db.ts");
    await db.delete();
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("nav[aria-label='Library']");

  const summary = await page.evaluate(async () => {
    const { db } = await import("/src/persistence/db.ts");
    const { loadSampleLibrary } = await import("/src/services/sample-library.ts");
    const { createResourceWithMembers, listResources } =
      await import("/src/repositories/resources.ts");
    const { listCollections } = await import("/src/repositories/collections.ts");
    const { setPreference } = await import("/src/repositories/preferences.ts");

    // Seeds never carry preferences (db.delete wipes them), so pick the designed theme here.
    await setPreference(db, "theme", "dark");

    const loaded = await loadSampleLibrary(db);
    const collections = await listCollections(db);
    const designSystems = collections.find((collection) => collection.name === "Design Systems");
    if (!designSystems) throw new Error("Sample library did not create Design Systems");

    await createResourceWithMembers(
      db,
      {
        url: "https://github.com/excalidraw/excalidraw",
        title: "Excalidraw",
        description: "Virtual whiteboard for sketching hand-drawn like diagrams.",
        type: "github",
        source: "import",
      },
      { collectionIds: [designSystems.id], tagNames: ["whiteboard", "open-source"] },
    );

    // Stable, readable dates: newest first, ~1.6 days apart. The first six keep
    // the visible grid colour-balanced, and the new save still outranks them all.
    const order = [
      "https://github.com/microsoft/playwright",
      "https://oklch.com/",
      "https://www.w3.org/WAI/WCAG22/quickref/",
      "https://m3.material.io/",
      "https://www.inkandswitch.com/local-first/",
      "https://www.rauno.me/craft",
      "https://vitest.dev/",
      "https://dexie.org/",
      "https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API",
      "https://github.com/lxgw/LxgwWenKai",
      "https://github.com/excalidraw/excalidraw",
    ];
    const rows = await listResources(db);
    const base = Date.now() - 60 * 60 * 1000; // an hour ago, so the new save outranks the seed
    const day = 24 * 60 * 60 * 1000;
    for (const [index, url] of order.entries()) {
      const row = rows.find((resource) => resource.url === url);
      if (!row) continue;
      const createdAt = base - index * 1.6 * day;
      await db.resources.update(row.id, { createdAt, updatedAt: createdAt });
    }

    return { loaded, total: (await listResources(db)).length };
  });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    (expected) => document.querySelectorAll('[data-testid="resource-card"]').length === expected,
    summary.total,
  );
  return summary;
}
