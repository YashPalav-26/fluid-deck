/**
 * The sample library is the first thing a new visitor clicks, so its contract is
 * two things: it really seeds collections, tags and resources, and running it a
 * second time changes nothing.
 */
import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { listResources } from "../repositories/resources.ts";
import { listCollections } from "../repositories/collections.ts";
import { listTags } from "../repositories/tags.ts";
import { loadSampleLibrary, SAMPLE_RESOURCES } from "./sample-library.ts";

const fixture = useTestDatabase();

describe("loadSampleLibrary", () => {
  it("seeds every sample resource with its collection and tags", async () => {
    const result = await loadSampleLibrary(fixture.db);

    expect(result.addedCount).toBe(SAMPLE_RESOURCES.length);
    expect(result.skippedCount).toBe(0);

    const resources = await listResources(fixture.db);
    expect(resources).toHaveLength(SAMPLE_RESOURCES.length);

    const collections = await listCollections(fixture.db);
    expect(collections.map((collection) => collection.name).sort()).toEqual([
      "Design Systems",
      "Developer Tools",
      "Local-First & Web",
    ]);

    const tags = await listTags(fixture.db);
    expect(tags.length).toBeGreaterThan(0);
    expect(tags.every((tag) => tag.usageCount > 0)).toBe(true);

    // Every seeded resource is filed in exactly one of the sample collections.
    const joins = await fixture.db.resourceCollections.toArray();
    expect(joins).toHaveLength(SAMPLE_RESOURCES.length);
  });

  it("is idempotent: a second run adds nothing and duplicates nothing", async () => {
    const first = await loadSampleLibrary(fixture.db);
    expect(first.addedCount).toBe(SAMPLE_RESOURCES.length);

    const second = await loadSampleLibrary(fixture.db);

    expect(second.addedCount).toBe(0);
    expect(second.skippedCount).toBe(SAMPLE_RESOURCES.length);

    expect(await listResources(fixture.db)).toHaveLength(SAMPLE_RESOURCES.length);
    expect(await listCollections(fixture.db)).toHaveLength(3);
    expect(await fixture.db.resourceCollections.count()).toBe(SAMPLE_RESOURCES.length);

    const tagsAfter = await listTags(fixture.db);
    expect(tagsAfter.every((tag) => tag.usageCount > 0)).toBe(true);
  });

  it("reuses an existing collection with the same normalized name", async () => {
    const { createCollection } = await import("../repositories/collections.ts");
    const existing = (
      await createCollection(fixture.db, { name: "  design   SYSTEMS ", parentId: null })
    ).collection;

    await loadSampleLibrary(fixture.db);

    const collections = await listCollections(fixture.db);
    expect(collections).toHaveLength(3);
    expect(collections.some((collection) => collection.id === existing.id)).toBe(true);
  });
});
