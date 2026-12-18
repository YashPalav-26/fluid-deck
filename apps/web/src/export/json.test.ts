// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  EMPTY_VIEW_STATE,
  resourceSchema,
  THUMBNAIL_MAX_CHARS,
  type Resource,
} from "@fluid-deck/core";
import { FluidDeckDatabase } from "../persistence/db.ts";
import { validateRaindropImport } from "../import/validate.ts";
import { commitImport, memoryCheckpointStore } from "../import/commit.ts";
import {
  addArticleHighlight,
  getResourceArticle,
  saveResourceArticle,
} from "../repositories/articles.ts";
import { createCollection } from "../repositories/collections.ts";
import { addResourceToCollection, addTagToResource } from "../repositories/relationships.ts";
import { createResource, softDeleteResource } from "../repositories/resources.ts";
import { createTag } from "../repositories/tags.ts";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { verifyExportChecksum } from "../services/integrity.ts";
import { EXPORT_CHUNK_SIZE, EXPORT_FORMAT_VERSION, exportJson } from "./json.ts";
import { countExportScope, viewHasCriteria } from "./source.ts";
import {
  cancelSearchIndexBuild,
  getPendingSearchSyncCount,
  rebuildSearchIndex,
  syncResource,
} from "../services/search.ts";

const NOW = Date.UTC(2026, 10, 12, 12, 0, 0);
const CAPTURED = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";

interface ExportedItem {
  _id: string;
  link: string;
  title: string;
  description: string;
  note: string;
  cover: string;
  thumbnail?: string;
  faviconUrl: string;
  canonicalUrl: string;
  domain: string;
  type: string;
  source: string;
  extractionStatus: string;
  collectionIds: string[];
  collection: { $id: string } | null;
  tags: string[];
  created: string;
}

interface ExportedFile {
  result: boolean;
  version: number;
  exportedAt: string;
  resourceCount: number;
  truncated: boolean;
  items: ExportedItem[];
  collections: Array<{ _id: string; title: string; parent: { $id: string } | null; sort: number }>;
  tags: Array<{ _id: string; tag: string; count: number }>;
}

const fixture = useTestDatabase();
let db: FluidDeckDatabase;
beforeEach(() => {
  db = fixture.db;
});

async function readJson(blob: Blob): Promise<ExportedFile> {
  return JSON.parse(await blob.text()) as ExportedFile;
}

function bulkRow(index: number): Resource {
  const url = `https://bulk.example/item-${index}`;
  return resourceSchema.parse({
    id: crypto.randomUUID(),
    url,
    canonicalUrl: url,
    title: `Item ${index}`,
    description: "",
    thumbnailUrl: "",
    faviconUrl: "",
    domain: "bulk.example",
    type: "article",
    source: "import",
    notes: "",
    extractionStatus: "complete",
    extractionNotes: [],
    createdAt: 1_700_000_000_000 + index,
    updatedAt: 1_700_000_000_000 + index,
    lastOpenedAt: null,
    deletedAt: null,
  });
}

describe("IMPORT-006: JSON export", () => {
  it("exports every live resource with full fidelity, collections and tags", async () => {
    const dev = await createCollection(db, { name: "Dev", parentId: null });
    const tools = await createCollection(db, {
      name: "Tools",
      parentId: dev.collection.id,
    });
    const alpha = await createResource(db, {
      url: "https://alpha.example/one",
      title: "Alpha",
      description: "Alpha description",
      notes: "Alpha note",
      thumbnailUrl: "https://cdn.example/alpha.png",
      faviconUrl: "https://alpha.example/favicon.ico",
      type: "article",
      source: "import",
    });
    const beta = await createResource(db, {
      url: "https://beta.example/two",
      title: "Beta",
      type: "video",
    });
    const reading = await createTag(db, "reading");
    await addTagToResource(db, alpha.resource.id, reading.tag.id);
    await addResourceToCollection(db, alpha.resource.id, tools.collection.id);

    const exported = await exportJson(db, { kind: "all" }, { now: NOW });
    const data = await readJson(exported.blob);

    expect(exported.meta).toEqual({
      version: EXPORT_FORMAT_VERSION,
      exportedAt: new Date(NOW).toISOString(),
      resourceCount: 2,
      truncated: false,
    });
    expect(exported.filename).toBe("fluid-deck-export-2026-11-12.json");
    expect(exported.blob.type).toBe("application/json");
    expect(data["result"]).toBe(true);
    expect(data["items"]).toHaveLength(2);

    const alphaItem = data["items"].find((item) => item.link === "https://alpha.example/one");
    expect(alphaItem).toMatchObject({
      _id: alpha.resource.id,
      link: "https://alpha.example/one",
      title: "Alpha",
      description: "Alpha description",
      note: "Alpha note",
      cover: "https://cdn.example/alpha.png",
      faviconUrl: "https://alpha.example/favicon.ico",
      canonicalUrl: alpha.resource.canonicalUrl,
      domain: "alpha.example",
      type: "article",
      source: "import",
      extractionStatus: "complete",
      collectionIds: [tools.collection.id],
      tags: ["reading"],
      created: new Date(alpha.resource.createdAt).toISOString(),
    });
    expect(data["items"].find((item) => item.link === "https://beta.example/two")).toMatchObject({
      type: "video",
      collectionIds: [],
      tags: [],
    });

    // Referenced folder plus its parent, so the tree survives a re-import.
    expect(data["collections"]).toHaveLength(2);
    expect(data["collections"].map((collection) => collection.title).sort()).toEqual([
      "Dev",
      "Tools",
    ]);
    expect(
      data["collections"].find((collection) => collection._id === tools.collection.id)?.parent,
    ).toEqual({ $id: dev.collection.id });
    expect(data["tags"]).toEqual([{ _id: reading.tag.id, tag: "reading", count: 1 }]);
    expect(beta.resource.id).toBeTruthy();
  });

  it("never exports soft-deleted resources, whatever the scope", async () => {
    const kept = await createResource(db, { url: "https://live.example/", title: "Live" });
    const deleted = await createResource(db, { url: "https://gone.example/", title: "Gone" });
    await softDeleteResource(db, deleted.resource.id);

    const all = await exportJson(db, { kind: "all" });
    expect(all.meta.resourceCount).toBe(1);

    const selected = await exportJson(db, {
      kind: "selected",
      resourceIds: [kept.resource.id, deleted.resource.id],
    });
    expect(selected.meta.resourceCount).toBe(1);
    expect(selected.meta.truncated).toBe(true);
    const data = await readJson(selected.blob);
    expect(data["items"].map((item) => item._id)).toEqual([kept.resource.id]);
  });

  it("exports only collection members and marks the file truncated", async () => {
    const members = await createCollection(db, { name: "Members", parentId: null });
    const inside = await createResource(db, { url: "https://in.example/", title: "In" });
    await createResource(db, { url: "https://out.example/", title: "Out" });
    await addResourceToCollection(db, inside.resource.id, members.collection.id);

    const exported = await exportJson(db, {
      kind: "collection",
      collectionId: members.collection.id,
    });
    const data = await readJson(exported.blob);

    expect(exported.meta).toMatchObject({ resourceCount: 1, truncated: true });
    expect(data["items"].map((item) => item.link)).toEqual(["https://in.example/"]);
    expect(data["collections"].map((collection) => collection._id)).toEqual([
      members.collection.id,
    ]);
  });

  it("exports a filtered view without the 500-card grid cap", async () => {
    const rows = Array.from({ length: EXPORT_CHUNK_SIZE * 2 + 1 }, (_, index) => bulkRow(index));
    await db.resources.bulkAdd(rows);

    const exported = await exportJson(db, {
      kind: "filter",
      view: { ...EMPTY_VIEW_STATE, type: "article" },
    });
    const data = await readJson(exported.blob);

    expect(exported.meta.resourceCount).toBe(EXPORT_CHUNK_SIZE * 2 + 1);
    expect(data["items"]).toHaveLength(EXPORT_CHUNK_SIZE * 2 + 1);
    // Chunk boundaries are stitched into one valid array.
    expect(data["items"][EXPORT_CHUNK_SIZE]?.title).toBe(`Item ${EXPORT_CHUNK_SIZE}`);
  });

  it("applies the search query and the active sort to a filtered export", async () => {
    await createResource(db, {
      url: "https://sort.example/c",
      title: "Charlie alpha",
      type: "article",
    });
    await createResource(db, {
      url: "https://sort.example/a",
      title: "Alpha two",
      type: "article",
    });
    await createResource(db, { url: "https://sort.example/b", title: "Bravo", type: "article" });
    await rebuildSearchIndex(db);

    const query = await exportJson(db, {
      kind: "filter",
      view: { ...EMPTY_VIEW_STATE, q: "alpha", sort: "relevance" },
    });
    expect(query.meta).toMatchObject({ resourceCount: 2, truncated: true });
    expect((await readJson(query.blob)).items.map((item) => item.title).sort()).toEqual([
      "Alpha two",
      "Charlie alpha",
    ]);

    const sorted = await exportJson(db, {
      kind: "filter",
      view: { ...EMPTY_VIEW_STATE, type: "article", sort: "title-asc" },
    });
    expect((await readJson(sorted.blob)).items.map((item) => item.title)).toEqual([
      "Alpha two",
      "Bravo",
      "Charlie alpha",
    ]);
  });

  it("counts a scope without building a file, and treats an empty view as everything", async () => {
    await createResource(db, { url: "https://count.example/one", title: "One", type: "article" });
    await createResource(db, { url: "https://count.example/two", title: "Two", type: "video" });
    await rebuildSearchIndex(db);

    expect(viewHasCriteria(EMPTY_VIEW_STATE)).toBe(false);
    expect(viewHasCriteria({ ...EMPTY_VIEW_STATE, tags: ["x"] })).toBe(true);
    expect(await countExportScope(db, { kind: "all" })).toBe(2);
    expect(
      await countExportScope(db, { kind: "filter", view: { ...EMPTY_VIEW_STATE, type: "video" } }),
    ).toBe(1);
    expect(
      await countExportScope(db, { kind: "filter", view: { ...EMPTY_VIEW_STATE, q: "nothing" } }),
    ).toBe(0);
  });

  it("exports only requested ids in library order and skips stale ids", async () => {
    const older = await createResource(db, { url: "https://pick.example/1", title: "Older" });
    const newer = await createResource(db, { url: "https://pick.example/2", title: "Newer" });
    await db.resources.update(older.resource.id, { createdAt: 1 });

    const exported = await exportJson(db, {
      kind: "selected",
      resourceIds: [older.resource.id, "missing-id", newer.resource.id],
    });
    const data = await readJson(exported.blob);
    expect(exported.meta).toMatchObject({ resourceCount: 2, truncated: true });
    expect(data.items.map((item) => item.title)).toEqual(["Newer", "Older"]);
  });

  it("round-trips through the Raindrop validator", async () => {
    const folder = await createCollection(db, { name: "Reading", parentId: null });
    const saved = await createResource(db, {
      url: "https://roundtrip.example/article",
      title: "Round trip",
      description: "Kept",
      notes: "Notes kept",
      type: "article",
    });
    const tag = await createTag(db, "keep");
    await addTagToResource(db, saved.resource.id, tag.tag.id);
    await addResourceToCollection(db, saved.resource.id, folder.collection.id);

    const exported = await exportJson(db, { kind: "all" });
    const validated = validateRaindropImport(await exported.blob.text());

    expect(validated.resources).toHaveLength(1);
    expect(validated.resources[0]?.input).toMatchObject({
      url: "https://roundtrip.example/article",
      title: "Round trip",
      description: "Kept",
      notes: "Notes kept",
      type: "article",
    });
    expect(validated.resources[0]?.meta.collectionSourceIds).toEqual([folder.collection.id]);
    expect(validated.resources[0]?.meta.tags).toEqual(["keep"]);
    expect(validated.collections.map((collection) => collection.name)).toEqual(["Reading"]);
  });

  it("refuses to silently omit resources from Current Filter export when the index is stale or unbuilt, and flushes once ready", async () => {
    const first = await createResource(db, {
      url: "https://stale-export.example/one",
      title: "Nebula Guide",
      type: "article",
    });
    // Record a pending sync while no index exists for this database yet.
    await syncResource(db, first.resource.id);
    expect(getPendingSearchSyncCount(db)).toBe(1);

    // Current Filter with a keyword query must fail loudly instead of silently omitting.
    await expect(
      exportJson(db, {
        kind: "filter",
        view: { ...EMPTY_VIEW_STATE, q: "nebula" },
      }),
    ).rejects.toThrow(/search index/i);

    // Once the index is built, pending sync clears and Current Filter exports the match.
    await rebuildSearchIndex(db);
    expect(getPendingSearchSyncCount(db)).toBe(0);
    const exported = await exportJson(db, {
      kind: "filter",
      view: { ...EMPTY_VIEW_STATE, q: "nebula" },
    });
    const data = await readJson(exported.blob);
    expect(data.items.map((item) => item.title)).toEqual(["Nebula Guide"]);

    // Simulate a failed incremental sync after a new Dexie commit (e.g. build cancelled mid-flight).
    const second = await createResource(db, {
      url: "https://stale-export.example/two",
      title: "Nebula Addendum",
      type: "article",
    });
    const stalledBuild = rebuildSearchIndex(db, { chunkSize: 1 });
    cancelSearchIndexBuild();
    await stalledBuild.catch(() => undefined);
    await syncResource(db, second.resource.id);
    expect(getPendingSearchSyncCount(db)).toBe(1);

    await expect(
      exportJson(db, {
        kind: "filter",
        view: { ...EMPTY_VIEW_STATE, q: "nebula" },
      }),
    ).rejects.toThrow(/search index/i);

    await rebuildSearchIndex(db);
    const afterRecovery = await exportJson(db, {
      kind: "filter",
      view: { ...EMPTY_VIEW_STATE, q: "nebula" },
    });
    const recoveredData = await readJson(afterRecovery.blob);
    expect(recoveredData.items.map((item) => item.title).sort()).toEqual([
      "Nebula Addendum",
      "Nebula Guide",
    ]);
  });

  it("embeds validated captured thumbnails by default with a valid checksum", async () => {
    const saved = await createResource(db, {
      url: "https://thumb.example/page",
      title: "Thumb page",
      thumbnailUrl: "https://cdn.example/og.png",
      thumbnail: CAPTURED,
    });

    const exported = await exportJson(db, { kind: "all" });
    const text = await exported.blob.text();
    const data = await readJson(exported.blob);
    expect(data.items[0]?.thumbnail).toBe(CAPTURED);
    expect(data.items[0]?.cover).toBe("https://cdn.example/og.png");
    expect(await verifyExportChecksum(text)).toBe("valid");

    const without = await readJson(
      (await exportJson(db, { kind: "all" }, { includeThumbnails: false })).blob,
    );
    expect(without.items[0]?.thumbnail).toBeUndefined();
    expect(without.items[0]?.cover).toBe("https://cdn.example/og.png");

    const validated = validateRaindropImport(text);
    expect(validated.warnings).toEqual([]);
    expect(validated.resources[0]?.input.thumbnail).toBe(CAPTURED);
    expect(validated.resources[0]?.input.thumbnailUrl).toBe("https://cdn.example/og.png");
    expect(saved.resource.id).toBeTruthy();
  });

  it("skips malformed, SVG and oversized thumbnails without dropping bookmarks", async () => {
    const valid = "https://ok.example/";
    const result = validateRaindropImport(
      JSON.stringify({
        items: [
          { link: "https://bad-base64.example/", thumbnail: "data:image/webp;base64,***" },
          {
            link: "https://svg.example/",
            thumbnail: "data:image/svg+xml;base64,PHN2Zy8+",
          },
          {
            link: "https://big.example/",
            thumbnail: `data:image/jpeg;base64,${"A".repeat(THUMBNAIL_MAX_CHARS)}`,
          },
          { link: valid, thumbnail: CAPTURED },
        ],
      }),
    );

    expect(result.resources).toHaveLength(4);
    expect(result.resources.find((row) => row.input.url === valid)?.input.thumbnail).toBe(CAPTURED);
    for (const url of [
      "https://bad-base64.example/",
      "https://svg.example/",
      "https://big.example/",
    ]) {
      expect(result.resources.find((row) => row.input.url === url)?.input.thumbnail).toBe("");
    }
    expect(
      result.warnings.filter((warning) => warning.reason.includes("thumbnail skipped")),
    ).toHaveLength(3);
  });

  it("imports an older backup without thumbnails and restores one on update", async () => {
    const older = validateRaindropImport(
      JSON.stringify({
        items: [
          {
            link: "https://old.example/",
            title: "Old",
            cover: "https://cdn.example/old.png",
          },
        ],
      }),
    );
    expect(older.warnings).toEqual([]);
    expect(older.resources[0]?.input.thumbnail).toBe("");
    expect(older.resources[0]?.input.thumbnailUrl).toBe("https://cdn.example/old.png");

    const fresh = new FluidDeckDatabase(`fluid-deck-old-import-${crypto.randomUUID()}`);
    await fresh.open();
    try {
      await commitImport(fresh, older, { checkpointStore: memoryCheckpointStore() });
      const row = await fresh.resources
        .where("canonicalUrl")
        .equals("https://old.example/")
        .first();
      expect(row?.thumbnailUrl).toBe("https://cdn.example/old.png");
      expect(row?.thumbnail).toBe("");
    } finally {
      fresh.close();
      await fresh.delete();
    }

    const existing = await createResource(db, {
      url: "https://update.example/",
      title: "Existing",
      thumbnailUrl: "https://cdn.example/existing.png",
    });
    const incoming = validateRaindropImport(
      JSON.stringify({
        items: [
          {
            link: "https://update.example/",
            title: "Existing",
            cover: "https://cdn.example/updated.png",
            thumbnail: CAPTURED,
          },
        ],
      }),
    );
    await commitImport(db, incoming, {
      checkpointStore: memoryCheckpointStore(),
      defaultResolution: "update",
    });
    const updated = await db.resources.get(existing.resource.id);
    expect(updated?.thumbnail).toBe(CAPTURED);
    expect(updated?.thumbnailUrl).toBe("https://cdn.example/updated.png");
  });

  it("exports and re-imports resourceArticles with highlights", async () => {
    const saved = await createResource(db, {
      url: "https://article-export.example/read",
      title: "Exported Article",
      type: "article",
    });
    await saveResourceArticle(db, saved.resource.id, {
      articleText: "Layer one text for export.",
      articleHtml: "<p>Layer one text for export.</p>",
      byline: "Ada",
      siteName: "Example",
      wordCount: 5,
    });
    await addArticleHighlight(db, saved.resource.id, { text: "one text", note: "Keep" });
    const exported = await exportJson(db, { kind: "all" });
    const validated = validateRaindropImport(await exported.blob.text());
    expect(validated.resources[0]?.meta.article?.articleText).toBe("Layer one text for export.");
    expect(validated.resources[0]?.meta.article?.highlights).toHaveLength(1);

    const fresh = new FluidDeckDatabase(`fluid-deck-article-import-${crypto.randomUUID()}`);
    await fresh.open();
    try {
      await commitImport(fresh, validated, { checkpointStore: memoryCheckpointStore() });
      const restoredResource = await fresh.resources
        .where("canonicalUrl")
        .equals(saved.resource.canonicalUrl)
        .first();
      expect(restoredResource).toBeDefined();
      const restoredArticle = await getResourceArticle(fresh, restoredResource!.id);
      expect(restoredArticle?.articleText).toBe("Layer one text for export.");
      expect(restoredArticle?.byline).toBe("Ada");
      expect(restoredArticle?.highlights[0]?.note).toBe("Keep");
    } finally {
      fresh.close();
      await fresh.delete();
    }
  });
});
