import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_VIEW_STATE } from "@fluid-deck/core";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { createResource, emptyTrash, softDeleteResource } from "../repositories/resources.ts";
import { getLibraryResources } from "../services/library.ts";
import { getSearchIndexState, rebuildSearchIndex } from "../services/search.ts";
import {
  invalidateCollectionAssignment,
  invalidateCollectionQueries,
  invalidateImportedQueries,
  invalidateResourceQueries,
  queryKeys,
  removeFromSearchIndex,
} from "./queries.ts";

const fixture = useTestDatabase();

describe("resource query invalidation", () => {
  it("refetches after a committed write when invalidated", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = queryKeys.resources(EMPTY_VIEW_STATE, false);
    const fetcher = () => getLibraryResources(fixture.db, EMPTY_VIEW_STATE);

    const created = await createResource(fixture.db, {
      url: "https://example.com/invalidate",
      title: "Invalidated",
      description: "",
      thumbnailUrl: "",
      faviconUrl: "",
      type: "article",
      source: "other",
      notes: "",
      extractionStatus: "complete",
      extractionNotes: [],
    });

    const first = await client.fetchQuery({ queryKey: key, queryFn: fetcher });
    expect(first.map((r) => r.id)).toEqual([created.resource.id]);

    await softDeleteResource(fixture.db, created.resource.id);
    await invalidateResourceQueries(client);

    const second = await client.fetchQuery({ queryKey: key, queryFn: fetcher });
    expect(second).toEqual([]);
  });

  it("drops the search index entries of emptied resources", async () => {
    const { resource } = await createResource(fixture.db, {
      url: "https://example.com/indexed",
      title: "Indexed",
    });
    await rebuildSearchIndex(fixture.db);
    expect(getSearchIndexState().index?.mini.documentCount).toBe(1);

    await softDeleteResource(fixture.db, resource.id);
    const { ids } = await emptyTrash(fixture.db, { confirm: true });
    expect(ids).toEqual([resource.id]);
    // The repository only owns Dexie; the index entry is the query layer's job.
    expect(getSearchIndexState().index?.mini.documentCount).toBe(1);

    await removeFromSearchIndex(ids, fixture.db);
    expect(getSearchIndexState().index?.mini.documentCount).toBe(0);
  });

  it("keeps semantic query keys per view", () => {
    expect(queryKeys.resources(EMPTY_VIEW_STATE, false)[0]).toBe("resources");
    expect(queryKeys.collections).toEqual(["collections"]);
    expect(queryKeys.tags).toEqual(["tags"]);
  });
});

describe("import invalidation", () => {
  it("invalidates every derived view and count key", async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");

    await invalidateImportedQueries(client);

    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      ["resources"],
      ["search"],
      ["domains"],
      ["inbox"],
      queryKeys.inboxCount,
      queryKeys.collections,
      queryKeys.collectionSummaries,
      queryKeys.tags,
      queryKeys.savedSearches,
      queryKeys.trashCounts.all,
      ["resource-collections"],
    ]);
  });
});

describe("collection metadata invalidation", () => {
  it("refreshes the tree and counts without touching resource rows", async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");

    await invalidateCollectionQueries(client);

    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      queryKeys.collections,
      queryKeys.collectionSummaries,
    ]);
  });
});

describe("collection assignment invalidation", () => {
  it("invalidates the exact keys shared by both assignment mutations", async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");

    await invalidateCollectionAssignment(client);

    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      ["resources"],
      ["search"],
      ["domains"],
      ["inbox"],
      queryKeys.inboxCount,
      queryKeys.collections,
      queryKeys.collectionSummaries,
      ["resource-collections"],
      queryKeys.inboxCount,
      queryKeys.tags,
      queryKeys.trashCounts.all,
    ]);
  });

  it("keys trash counts by window under one invalidatable prefix", () => {
    expect(queryKeys.trashCounts.window(7)).toEqual(["trash-counts", 7]);
    expect(queryKeys.trashCounts.window(0)).toEqual(["trash-counts", 0]);
    expect(queryKeys.trashCounts.window()).toEqual(["trash-counts", "saved"]);
    expect(queryKeys.trashCounts.all).toEqual(["trash-counts"]);
    expect(queryKeys.purgeRetentionDays).toEqual(["purge-retention-days"]);
  });
});
