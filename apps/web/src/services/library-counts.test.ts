import { describe, expect, it, vi } from "vitest";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { createCollection } from "../repositories/collections.ts";
import { createResource, softDeleteResource } from "../repositories/resources.ts";
import { addResourceToCollection } from "../repositories/relationships.ts";
import { getDatedResources, getLinkedResources } from "./inbox.ts";
import { getCollectionCounts, getCollectionSummaries, getInboxCount } from "./library.ts";

const fixture = useTestDatabase();

function input(url: string, title: string) {
  return {
    url,
    title,
    description: "",
    thumbnailUrl: "",
    faviconUrl: "",
    type: "article" as const,
    source: "other" as const,
    notes: "",
    extractionStatus: "complete" as const,
    extractionNotes: [],
  };
}

async function seed() {
  const parent = await createCollection(fixture.db, { name: "Reading", parentId: null });
  const child = await createCollection(fixture.db, {
    name: "Papers",
    parentId: parent.collection.id,
  });
  const first = await createResource(fixture.db, input("https://example.com/1", "One"));
  const second = await createResource(fixture.db, input("https://example.com/2", "Two"));
  const trashed = await createResource(fixture.db, input("https://example.com/3", "Three"));
  await addResourceToCollection(fixture.db, first.resource.id, parent.collection.id);
  await addResourceToCollection(fixture.db, second.resource.id, parent.collection.id);
  await addResourceToCollection(fixture.db, trashed.resource.id, child.collection.id);
  await softDeleteResource(fixture.db, trashed.resource.id);
  return { parent: parent.collection, child: child.collection };
}

describe("getCollectionCounts", () => {
  it("matches the existing summary counts and child counts", async () => {
    await seed();

    const counts = await getCollectionCounts(fixture.db);
    const summaries = await getCollectionSummaries(fixture.db);

    expect(
      counts.map(({ collection, count, childCount }) => ({
        id: collection.id,
        count,
        childCount,
      })),
    ).toEqual(
      summaries.map(({ collection, count, childCount }) => ({
        id: collection.id,
        count,
        childCount,
      })),
    );
    expect(counts.map((entry) => entry.count).sort((a, b) => b - a)).toEqual([2, 0]);
  });

  it("never fetches full resource rows", async () => {
    await seed();
    const bulkGet = vi.spyOn(fixture.db.resources, "bulkGet");
    const toArray = vi.spyOn(fixture.db.resources, "toArray");
    const get = vi.spyOn(fixture.db.resources, "get");

    const counts = await getCollectionCounts(fixture.db);

    expect(counts).toHaveLength(2);
    expect(bulkGet).not.toHaveBeenCalled();
    expect(toArray).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
});

describe("getInboxCount", () => {
  it("equals the union of dated and linked live resources", async () => {
    await seed();
    const dated = await getDatedResources(fixture.db);
    const linked = await getLinkedResources(fixture.db);
    const expected = new Set([...dated, ...linked].map((resource) => resource.id)).size;

    expect(await getInboxCount(fixture.db)).toBe(expected);
    expect(await getInboxCount(fixture.db)).toBe(2);
  });

  it("counts without loading full resource rows more than once", async () => {
    await seed();
    const toArray = vi.spyOn(fixture.db.resources, "toArray");
    const bulkGet = vi.spyOn(fixture.db.resources, "bulkGet");

    expect(await getInboxCount(fixture.db)).toBe(2);
    expect(toArray).not.toHaveBeenCalled();
    expect(bulkGet).not.toHaveBeenCalled();
  });
});
