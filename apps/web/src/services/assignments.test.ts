/**
 * The bulk assignment service is the only path the pickers and the selection
 * bar use, so these tests cover the three things they depend on: memberships
 * really persist, the derived collection counts move with them, and a batch
 * that cannot finish writes nothing.
 */
import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { createCollection } from "../repositories/collections.ts";
import { RepositoryError } from "../repositories/errors.ts";
import { createResource } from "../repositories/resources.ts";
import { getCollectionSummaries } from "./library.ts";
import { assignResources, summarizeAssignment } from "./assignments.ts";

const fixture = useTestDatabase();

async function seed() {
  const tools = (await createCollection(fixture.db, { name: "AI Tools", parentId: null }))
    .collection;
  const movies = (await createCollection(fixture.db, { name: "Movie Sites", parentId: null }))
    .collection;
  const first = (await createResource(fixture.db, { url: "https://one.example/a", title: "One" }))
    .resource;
  const second = (await createResource(fixture.db, { url: "https://two.example/b", title: "Two" }))
    .resource;
  const third = (
    await createResource(fixture.db, { url: "https://three.example/c", title: "Three" })
  ).resource;
  return { tools, movies, first, second, third };
}

describe("assignResources", () => {
  it("files one resource into a collection and persists the membership", async () => {
    const { tools, first } = await seed();

    const results = await assignResources(fixture.db, {
      ids: [first.id],
      collectionId: tools.id,
    });

    expect(results).toEqual([{ resourceId: first.id, outcome: "added" }]);
    expect(await fixture.db.resourceCollections.get([first.id, tools.id])).toBeDefined();
  });

  it("moves the collection counts that the sidebar and collections page read", async () => {
    const { tools, first, second } = await seed();

    await assignResources(fixture.db, { ids: [first.id, second.id], collectionId: tools.id });

    const summaries = await getCollectionSummaries(fixture.db);
    const summary = summaries.find((entry) => entry.collection.id === tools.id);
    expect(summary?.count).toBe(2);
  });

  it("reports an existing membership instead of double-counting it", async () => {
    const { tools, first } = await seed();
    await assignResources(fixture.db, { ids: [first.id], collectionId: tools.id });

    const again = await assignResources(fixture.db, { ids: [first.id], collectionId: tools.id });

    expect(again[0]?.outcome).toBe("already");
    const summaries = await getCollectionSummaries(fixture.db);
    expect(summaries.find((entry) => entry.collection.id === tools.id)?.count).toBe(1);
  });

  it("removes a membership and lowers the count without touching the resource", async () => {
    const { tools, first } = await seed();
    await assignResources(fixture.db, { ids: [first.id], collectionId: tools.id });

    const results = await assignResources(fixture.db, {
      ids: [first.id],
      collectionId: tools.id,
      mode: "remove",
    });

    expect(results).toEqual([{ resourceId: first.id, outcome: "removed" }]);
    const resource = await fixture.db.resources.get(first.id);
    expect(resource?.deletedAt).toBeNull();
    const summaries = await getCollectionSummaries(fixture.db);
    expect(summaries.find((entry) => entry.collection.id === tools.id)?.count).toBe(0);
  });

  it("writes nothing when any resource in the batch cannot be assigned", async () => {
    const { tools, first, second } = await seed();

    await expect(
      assignResources(fixture.db, {
        ids: [first.id, second.id, "00000000-0000-4000-8000-000000000000"],
        collectionId: tools.id,
      }),
    ).rejects.toBeInstanceOf(RepositoryError);

    // The two leading resources were assigned inside the batch, so this asserts
    // the rollback rather than "the loop never got there".
    const joins = await fixture.db.resourceCollections.toArray();
    expect(joins).toHaveLength(0);
  });
});

describe("summarizeAssignment", () => {
  it("reads like a sentence for a single resource", () => {
    expect(summarizeAssignment([{ resourceId: "a", outcome: "added" }], "AI Tools")).toBe(
      'Added to "AI Tools"',
    );
    expect(summarizeAssignment([{ resourceId: "a", outcome: "already" }], "AI Tools")).toBe(
      'Already in "AI Tools"',
    );
    expect(summarizeAssignment([{ resourceId: "a", outcome: "removed" }], "AI Tools")).toBe(
      'Removed from "AI Tools"',
    );
  });

  it("states each outcome in a batch so no item is silently skipped", () => {
    expect(
      summarizeAssignment(
        [
          { resourceId: "a", outcome: "added" },
          { resourceId: "b", outcome: "added" },
          { resourceId: "c", outcome: "already" },
        ],
        "AI Tools",
      ),
    ).toBe('Added 2 to "AI Tools" · 1 already there');
  });
});
