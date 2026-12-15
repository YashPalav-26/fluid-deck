/**
 * UI-003 - TanStack Query over Dexie (Phase 2.5 §4.1): Dexie is canonical,
 * Query is the async cache, URL is transient view state. Query keys are
 * semantic (`["resources", view, trash]`); every mutation invalidates the
 * affected keys after its Dexie commit — never before.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ViewState } from "@fluid-deck/core";
import { DEFAULT_PURGE_RETENTION_DAYS } from "@fluid-deck/core";
import { db } from "../persistence/db.ts";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import {
  getCollectionSummaries,
  getInboxCount,
  getLibraryResources,
  viewDateBounds,
} from "../services/library.ts";
import type { ResourceInput } from "@fluid-deck/core";
import {
  onResourcePurged,
  searchFaceted,
  syncResource,
  syncResourceMembership,
} from "../services/search.ts";
import { createCollection, listCollections } from "../repositories/collections.ts";
import { celebrateCreation } from "../motion/creation-celebration.ts";
import { getPreference } from "../repositories/preferences.ts";
import { listTags } from "../repositories/tags.ts";
import { countTrash, type TrashCounts } from "../repositories/trash.ts";
import {
  createResourceWithMembers,
  emptyTrash,
  listDomains,
  listResources,
  listTrashedResources,
  markResourceOpened,
  purgeDeletedResources,
  restoreResource,
  softDeleteResource,
} from "../repositories/resources.ts";
import { loadSampleLibrary } from "../services/sample-library.ts";
import { addTagToResource } from "../repositories/relationships.ts";
import { assignResources, type AssignmentMode } from "../services/assignments.ts";
import { notifyLibraryRemoved } from "../bridge/inbox.ts";

export const queryKeys = {
  resources: (view: ViewState, trash: boolean) => ["resources", view, trash] as const,
  search: (view: ViewState) => ["search", view] as const,
  domains: ["domains"] as const,
  collections: ["collections"] as const,
  collectionSummaries: ["collection-summaries"] as const,
  tags: ["tags"] as const,
  inboxCount: ["inbox-count"] as const,
  /**
   * Trash counts. The retention window is part of the key because the expired
   * count depends on it; the total does not. Invalidation matches on the
   * prefix, so every window refreshes together.
   */
  trashCounts: ["trash-counts"] as const,
  /** Sorted into the key so the same selection always hits the same cache entry. */
  resourceCollections: (ids: readonly string[]) =>
    ["resource-collections", [...ids].sort().join(",")] as const,
};

export function useResources(view: ViewState, trash: boolean, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.resources(view, trash),
    queryFn: () => getLibraryResources(db, view, { trash }),
    enabled: options.enabled ?? true,
  });
}

/**
 * UI-004 keyword path. The query key carries the whole ViewState, so a
 * superseded query can never overwrite a newer result; `signal` is a second
 * guard for work that finishes after unmount.
 */
export function useSearchResults(view: ViewState, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.search(view),
    queryFn: async ({ signal }) => {
      const bounds = viewDateBounds(view.date);
      const result = await searchFaceted(db, {
        q: view.q,
        type: view.type,
        source: view.source,
        domain: view.domain,
        collection: view.collection,
        tags: view.tags,
        unorganized: view.unorganized,
        dateRange: bounds,
        sort: view.sort,
      });
      if (signal.aborted) throw new Error("Search superseded");
      return result;
    },
    enabled: options.enabled ?? true,
  });
}

export function useDomains() {
  return useQuery({ queryKey: queryKeys.domains, queryFn: () => listDomains(db) });
}

export function useCollections() {
  return useQuery({ queryKey: queryKeys.collections, queryFn: () => listCollections(db) });
}

/** Collection cards need counts and covers; both are derived from the join table. */
export function useCollectionSummaries() {
  return useQuery({
    queryKey: queryKeys.collectionSummaries,
    queryFn: () => getCollectionSummaries(db),
  });
}

export function useTags() {
  return useQuery({ queryKey: queryKeys.tags, queryFn: () => listTags(db) });
}

export function useInboxCount() {
  return useQuery({ queryKey: queryKeys.inboxCount, queryFn: () => getInboxCount(db) });
}

/**
 * Invalidation helper shared by every resource mutation: after the Dexie
 * commit resolves, all resource lists refetch. Exported separately so the
 * invalidation contract is unit-testable without rendering hooks.
 */
export async function invalidateResourceQueries(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ["resources"] });
  await queryClient.invalidateQueries({ queryKey: ["search"] });
  await queryClient.invalidateQueries({ queryKey: ["domains"] });
  // The inbox is a view over the same rows, so it goes stale with them.
  await queryClient.invalidateQueries({ queryKey: ["inbox"] });
  await queryClient.invalidateQueries({ queryKey: queryKeys.inboxCount });
}

export function useTrashResource() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => softDeleteResource(db, id),
    onSuccess: (resource) => {
      void invalidateResourceQueries(queryClient);
      void syncResource(db, resource);
      // The extension keeps its own "saved" note per page; without this it
      // would keep reporting a deleted bookmark as saved in the popup.
      notifyLibraryRemoved([resource.canonicalUrl]);
    },
  });
}

/**
 * The saved retention window. Mirrors the settings field's own fallback rule
 * (`Number(value) || DEFAULT`), so a blank or unreadable preference means
 * "use the default", never "expire everything".
 */
async function readSavedRetentionDays(): Promise<number> {
  const raw = await getPreference(db, "purgeRetentionDays").catch(() => undefined);
  return Number(raw) || DEFAULT_PURGE_RETENTION_DAYS;
}

/**
 * Reads the trash once and derives both counts with the shared boundary rule.
 * With no argument the saved retention window is used.
 */
export async function readTrashCounts(retentionDays?: number): Promise<TrashCounts> {
  const days = retentionDays ?? (await readSavedRetentionDays());
  return countTrash(await listTrashedResources(db), days);
}

/**
 * Counts for the Danger zone, the Trash view and the sidebar badge. Without
 * `retentionDays` the saved window is used; with it, the same window the
 * delete path is given.
 */
export function useTrashCounts(retentionDays?: number) {
  return useQuery({
    queryKey: [...queryKeys.trashCounts, retentionDays ?? "saved"],
    queryFn: () => readTrashCounts(retentionDays),
  });
}

export function useRestoreResource() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => restoreResource(db, id),
    onSuccess: (resource) => {
      void invalidateResourceQueries(queryClient);
      void syncResource(db, resource);
    },
  });
}

/**
 * After a trash mutation: the counts, the Trash view, the sidebar badge and
 * the search results all read the same rows, so they refresh together.
 */
export async function invalidateTrashQueries(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: queryKeys.trashCounts });
  await invalidateResourceQueries(queryClient);
}

/**
 * The search index is not a Dexie store, so the entries of deleted resources
 * are removed once the transaction has committed.
 */
export async function removeFromSearchIndex(
  ids: readonly string[],
  database: FluidDeckDatabase = db,
): Promise<void> {
  for (const id of ids) await onResourcePurged(database, id);
}

/** Deletes only the trashed items past the retention window. */
export function usePurgeExpiredTrash() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { retentionDays: number }) =>
      purgeDeletedResources(db, { confirm: true, retentionDays: vars.retentionDays }),
    onSuccess: ({ ids }) => {
      void removeFromSearchIndex(ids);
      void invalidateTrashQueries(queryClient);
    },
  });
}

/** Deletes every trashed item, whatever its age. */
export function useEmptyTrash() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => emptyTrash(db, { confirm: true }),
    onSuccess: ({ ids }) => {
      void removeFromSearchIndex(ids);
      void invalidateTrashQueries(queryClient);
    },
  });
}

export function useMarkOpened() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => markResourceOpened(db, id),
    onSuccess: (_data, id) => {
      void invalidateResourceQueries(queryClient);
      void syncResource(db, id);
    },
  });
}

/**
 * Which collections one resource (or a whole selection) is filed in. Read on
 * demand from the join store; the picker needs it to draw its ticks.
 */
export function useResourceCollectionIds(ids: readonly string[]) {
  return useQuery({
    queryKey: queryKeys.resourceCollections(ids),
    enabled: ids.length > 0,
    queryFn: async () => {
      const joins = await db.resourceCollections
        .where("resourceId")
        .anyOf([...ids])
        .toArray();
      return joins.map((join) => join.collectionId);
    },
  });
}

/**
 * One bulk path for both the selection bar and the per-resource picker.
 * `assignResources` runs the whole batch in a single Dexie transaction, so a
 * failure leaves every resource where it was; the per-id outcomes come back so
 * the caller can say what happened to each item, and the search index is told
 * about every changed membership so the collection facet cannot go stale.
 */
export function useAssignCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { ids: readonly string[]; collectionId: string; mode?: AssignmentMode }) =>
      assignResources(db, vars),
    onSuccess: (results) => {
      void invalidateResourceQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: queryKeys.collections });
      void queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
      void queryClient.invalidateQueries({ queryKey: ["resource-collections"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inboxCount });
      for (const result of results) void syncResourceMembership(db, result.resourceId);
    },
  });
}

/** Creates a collection and files resources into it in one transaction. */
export function useCreateCollectionAndAssign() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { ids: readonly string[]; name: string }) =>
      db.transaction("rw", [db.resources, db.collections, db.resourceCollections], async () => {
        const { collection } = await createCollection(db, { name: vars.name, parentId: null });
        const results = await assignResources(db, {
          ids: vars.ids,
          collectionId: collection.id,
          mode: "add",
        });
        return { collection, results };
      }),
    onSuccess: ({ collection, results }) => {
      // The row that just appeared is the thing worth celebrating.
      celebrateCreation(collection.id, "collection");
      void invalidateResourceQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: queryKeys.collections });
      void queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
      void queryClient.invalidateQueries({ queryKey: ["resource-collections"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inboxCount });
      for (const result of results) void syncResourceMembership(db, result.resourceId);
    },
  });
}

/** A bare collection, for the manual add form's inline "New collection" field. */
export function useCreateCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { name: string; parentId?: string | null }) =>
      createCollection(db, { name: vars.name, parentId: vars.parentId ?? null }),
    onSuccess: ({ collection }) => {
      celebrateCreation(collection.id, "collection");
      void queryClient.invalidateQueries({ queryKey: queryKeys.collections });
      void queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
    },
  });
}

/**
 * Manual add: the resource, its collection membership and its tags land in the
 * one `createResourceWithMembers` transaction; the index is synced after it
 * commits, like every other write path.
 */
export function useCreateResource() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      input: ResourceInput;
      collectionIds?: readonly string[];
      tagNames?: readonly string[];
    }) => {
      const result = await createResourceWithMembers(db, vars.input, {
        collectionIds: vars.collectionIds,
        tagNames: vars.tagNames,
      });
      void syncResource(db, result.resource);
      return result;
    },
    onSuccess: (result) => {
      celebrateCreation(result.resource.id, "resource");
      void invalidateResourceQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: queryKeys.collections });
      void queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tags });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inboxCount });
    },
  });
}

/**
 * Stage 0 onboarding: one-click sample library. The service is idempotent, so
 * the mutation only has to refresh the caches the seeded rows touch and hand
 * every new resource to the search index.
 */
export function useLoadSampleLibrary() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const result = await loadSampleLibrary(db);
      const resources = await listResources(db);
      for (const resource of resources) void syncResource(db, resource);
      return result;
    },
    onSuccess: () => {
      void invalidateResourceQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: queryKeys.collections });
      void queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tags });
      void queryClient.invalidateQueries({ queryKey: ["resource-count"] });
    },
  });
}

export function useAssignTag() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, tagId }: { ids: readonly string[]; tagId: string }) => {
      for (const id of ids) await addTagToResource(db, id, tagId);
      return ids.length;
    },
    onSuccess: () => {
      void invalidateResourceQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: queryKeys.tags });
    },
  });
}
