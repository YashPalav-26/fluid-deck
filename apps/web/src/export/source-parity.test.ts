import { describe, expect, it } from "vitest";
import { EMPTY_VIEW_STATE, resourceSchema, type Resource, type ViewState } from "@fluid-deck/core";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { createCollection } from "../repositories/collections.ts";
import { addResourceToCollection, addTagToResource } from "../repositories/relationships.ts";
import { createResource, softDeleteResource } from "../repositories/resources.ts";
import { createTag } from "../repositories/tags.ts";
import { getLibraryResources } from "../services/library.ts";
import { rebuildSearchIndex } from "../services/search.ts";
import { exportJson } from "./json.ts";

const fixture = useTestDatabase();

async function seed() {
  const parent = await createCollection(fixture.db, { name: "Reading", parentId: null });
  const child = await createCollection(fixture.db, {
    name: "Papers",
    parentId: parent.collection.id,
  });
  const react = await createTag(fixture.db, "react");
  const css = await createTag(fixture.db, "css");

  const alpha = await createResource(fixture.db, {
    url: "https://alpha.example/1",
    title: "Alpha guide",
    type: "article",
    source: "import",
  });
  const bravo = await createResource(fixture.db, {
    url: "https://bravo.example/2",
    title: "Bravo clip",
    type: "video",
    source: "extension",
  });
  const charlie = await createResource(fixture.db, {
    url: "https://charlie.example/3",
    title: "Charlie notes",
    type: "article",
    source: "other",
  });
  const delta = await createResource(fixture.db, {
    url: "https://alpha.example/4",
    title: "Delta guide",
    type: "article",
    source: "import",
  });
  const gone = await createResource(fixture.db, {
    url: "https://gone.example/5",
    title: "Gone guide",
    type: "article",
    source: "import",
  });

  const stamps: Array<[string, number, number | null]> = [
    [alpha.resource.id, 1000, 3],
    [bravo.resource.id, 2000, null],
    [charlie.resource.id, 3000, 1],
    [delta.resource.id, 4000, null],
    [gone.resource.id, 5000, null],
  ];
  for (const [id, createdAt, lastOpenedAt] of stamps) {
    await fixture.db.resources.update(id, { createdAt, lastOpenedAt });
  }
  await addResourceToCollection(fixture.db, alpha.resource.id, parent.collection.id);
  await addResourceToCollection(fixture.db, bravo.resource.id, child.collection.id);
  await addTagToResource(fixture.db, alpha.resource.id, react.tag.id);
  await addTagToResource(fixture.db, bravo.resource.id, react.tag.id);
  await addTagToResource(fixture.db, bravo.resource.id, css.tag.id);
  await addTagToResource(fixture.db, delta.resource.id, css.tag.id);
  await softDeleteResource(fixture.db, gone.resource.id);
  await rebuildSearchIndex(fixture.db);
  return { parent: parent.collection, child: child.collection };
}

async function browseIds(view: ViewState): Promise<string[]> {
  return (await getLibraryResources(fixture.db, view)).map((resource) => resource.id);
}

async function exportIds(view: ViewState): Promise<string[]> {
  const file = await exportJson(fixture.db, { kind: "filter", view }, { now: 1 });
  const payload = JSON.parse(await file.blob.text()) as { items: Array<{ _id: string }> };
  return payload.items.map((item) => item._id);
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

describe("shared browse/export filter chain", () => {
  it("matches every facet and sort mode between browse and export", async () => {
    const { parent, child } = await seed();
    const views: ViewState[] = [
      EMPTY_VIEW_STATE,
      { ...EMPTY_VIEW_STATE, type: "article" },
      { ...EMPTY_VIEW_STATE, source: "import" },
      { ...EMPTY_VIEW_STATE, domain: "alpha.example" },
      { ...EMPTY_VIEW_STATE, collection: parent.id },
      { ...EMPTY_VIEW_STATE, collection: child.id },
      { ...EMPTY_VIEW_STATE, unorganized: true },
      { ...EMPTY_VIEW_STATE, tags: ["react"] },
      { ...EMPTY_VIEW_STATE, tags: ["react", "css"] },
      { ...EMPTY_VIEW_STATE, date: "custom:1000:3500" },
      { ...EMPTY_VIEW_STATE, q: "react", sort: "relevance" },
      { ...EMPTY_VIEW_STATE, q: "article", sort: "title-desc" },
    ];
    for (const sort of [
      "newest",
      "oldest",
      "title-asc",
      "title-desc",
      "recently-opened",
      "most-tagged",
    ] as const) {
      views.push({ ...EMPTY_VIEW_STATE, sort });
    }

    for (const view of views) {
      expect(await browseIds(view)).toEqual(await exportIds(view));
    }
  });

  it("returns every match to export while browse caps the grid at 500 after filtering", async () => {
    const rows = Array.from({ length: 501 }, (_, index) => bulkRow(index));
    await fixture.db.resources.bulkAdd(rows);
    const view: ViewState = { ...EMPTY_VIEW_STATE, type: "article", sort: "title-asc" };

    expect(await browseIds(view)).toHaveLength(500);
    expect(await exportIds(view)).toHaveLength(501);
  });
});
