/** Dexie is canonical, TanStack Query is the async cache, URL is view state; mutations invalidate after commit. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Resource, ViewState } from "@fluid-deck/core";
import { parsePurgeRetentionDays } from "@fluid-deck/core";
import { db } from "../persistence/db.ts";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import {
  getCollectionCounts,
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
import {
  createSavedSearch,
  deleteSavedSearch,
  listSavedSearches,
  renameSavedSearch,
} from "../repositories/saved-searches.ts";
import { serializeSavedView } from "../services/saved-views.ts";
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
  /** Sits under the summary prefix so every existing invalidation also refreshes counts. */
  collectionCounts: ["collection-summaries", "counts"] as const,
  tags: ["tags"] as const,
  savedSearches: ["saved-searches"] as const,
  inboxCount: ["inbox-count"] as const,
  purgeRetentionDays: ["purge-retention-days"] as const,
  /** Every window shares a prefix so invalidation still matches each cached window. */
  trashCounts: {
    all: ["trash-counts"] as const,
    window: (retentionDays?: number) => ["trash-counts", retentionDays ?? "saved"] as const,
  },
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

/** Query key includes the whole ViewState, plus the signal, so stale results cannot overwrite newer ones. */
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

/** Sidebar badges only need counts; no resource rows are loaded. */
export function useCollectionCounts() {
  return useQuery({
    queryKey: queryKeys.collectionCounts,
    queryFn: () => getCollectionCounts(db),
  });
}

/** Collection cards need counts and covers; only the Collections page calls this. */
export function useCollectionSummaries() {
  return useQuery({
    queryKey: queryKeys.collectionSummaries,
    queryFn: () => getCollectionSummaries(db),
  });
}

export function useTags() {
  return useQuery({ queryKey: queryKeys.tags, queryFn: () => listTags(db) });
}

export function useSavedSearches() {
  return useQuery({ queryKey: queryKeys.savedSearches, queryFn: () => listSavedSearches(db) });
}

export async function invalidateSavedSearchQueries(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: queryKeys.savedSearches });
}

export function useCreateSavedView() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { name: string; view: ViewState }) =>
      createSavedSearch(db, {
        name: vars.name,
        filterStateJson: serializeSavedView(vars.view),
        alertEnabled: false,
      }),
    onSuccess: () => {
      void invalidateSavedSearchQueries(queryClient);
    },
  });
}

export function useRenameSavedSearch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; name: string }) => renameSavedSearch(db, vars.id, vars.name),
    onSuccess: () => {
      void invalidateSavedSearchQueries(queryClient);
    },
  });
}

export function useDeleteSavedSearch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteSavedSearch(db, id),
    onSuccess: () => {
      void invalidateSavedSearchQueries(queryClient);
    },
  });
}

export function useInboxCount() {
  return useQuery({ queryKey: queryKeys.inboxCount, queryFn: () => getInboxCount(db) });
}

/** Shared resource invalidation helper, exported for unit testing. */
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

/** Collection metadata changes (create, rename, reorder) touch the tree and counts, never resource rows. */
export async function invalidateCollectionQueries(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: queryKeys.collections });
  await queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
}

/** Import can add rows and memberships, so refresh every derived view and count. */
export async function invalidateImportedQueries(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await invalidateResourceQueries(queryClient);
  await queryClient.invalidateQueries({ queryKey: queryKeys.collections });
  await queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
  await queryClient.invalidateQueries({ queryKey: queryKeys.tags });
  await queryClient.invalidateQueries({ queryKey: queryKeys.savedSearches });
  await queryClient.invalidateQueries({ queryKey: queryKeys.trashCounts.all });
  await queryClient.invalidateQueries({ queryKey: ["resource-collections"] });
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

/** Saved retention window mirrors the settings fallback: blank means the default, never expire everything. */
async function readSavedRetentionDays(): Promise<number> {
  const raw = await getPreference(db, "purgeRetentionDays").catch(() => undefined);
  return parsePurgeRetentionDays(raw);
}

/** Reads trash once and derives both counts with the shared boundary rule. */
export async function readTrashCounts(retentionDays?: number): Promise<TrashCounts> {
  const days = retentionDays ?? (await readSavedRetentionDays());
  return countTrash(await listTrashedResources(db), days);
}

/** Saved retention window shared by the trash view and its purge confirm copy. */
export function usePurgeRetentionDays() {
  return useQuery({
    queryKey: queryKeys.purgeRetentionDays,
    queryFn: readSavedRetentionDays,
  });
}

/** Counts for the danger zone, trash view and sidebar badge. */
export function useTrashCounts(retentionDays?: number, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.trashCounts.window(retentionDays),
    queryFn: () => readTrashCounts(retentionDays),
    enabled: options.enabled ?? true,
    placeholderData: (previous) => previous,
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

/** Trash mutations refresh counts, trash view, badge and search results together. */
export async function invalidateTrashQueries(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: queryKeys.trashCounts.all });
  await invalidateResourceQueries(queryClient);
}

/** Deleted resources are removed from the search index after the Dexie commit. */
export async function removeFromSearchIndex(
  ids: readonly string[],
  database: FluidDeckDatabase = db,
): Promise<void> {
  for (const id of ids) await onResourcePurged(database, id);
}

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

function patchLastOpened(
  list: Resource[] | undefined,
  id: string,
  at: number,
): Resource[] | undefined {
  if (!list) return list;
  let changed = false;
  const next = list.map((resource) => {
    if (resource.id !== id) return resource;
    changed = true;
    return { ...resource, lastOpenedAt: at };
  });
  return changed ? next : list;
}

/** lastOpenedAt is not searchable: patch cached rows, never refetch the grid or re-sync search. */
export function useMarkOpened() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const at = Date.now();
      await markResourceOpened(db, id, at);
      return { id, at };
    },
    onSuccess: ({ id, at }) => {
      queryClient.setQueriesData<Resource[]>({ queryKey: ["resources"] }, (current) =>
        patchLastOpened(current, id, at),
      );
      queryClient.setQueriesData<Resource[]>({ queryKey: ["inbox"] }, (current) =>
        patchLastOpened(current, id, at),
      );
      const recentlyOpened = (query: { queryKey: readonly unknown[] }) =>
        (query.queryKey[1] as ViewState | undefined)?.sort === "recently-opened";
      // Re-sort only when such a view is cached, never on ordinary newest browsing.
      if (
        queryClient
          .getQueryCache()
          .findAll({ queryKey: ["resources"] })
          .some(recentlyOpened)
      ) {
        void queryClient.invalidateQueries({
          queryKey: ["resources"],
          predicate: recentlyOpened,
        });
      }
      if (
        queryClient
          .getQueryCache()
          .findAll({ queryKey: ["search"] })
          .some(recentlyOpened)
      ) {
        void queryClient.invalidateQueries({ queryKey: ["search"], predicate: recentlyOpened });
      }
    },
  });
}

/** Collection memberships of one resource or a selection, read on demand for the picker ticks. */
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

/** Collection assignment touches membership, summaries, tags and trash counts; one list keeps them in sync. */
export async function invalidateCollectionAssignment(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await invalidateResourceQueries(queryClient);
  await queryClient.invalidateQueries({ queryKey: queryKeys.collections });
  await queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
  await queryClient.invalidateQueries({ queryKey: ["resource-collections"] });
  await queryClient.invalidateQueries({ queryKey: queryKeys.inboxCount });
  await queryClient.invalidateQueries({ queryKey: queryKeys.tags });
  await queryClient.invalidateQueries({ queryKey: queryKeys.trashCounts.all });
}

/** One bulk path for the selection bar and picker; assignResources runs in a single transaction and syncs the search index memberships. */
export function useAssignCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { ids: readonly string[]; collectionId: string; mode?: AssignmentMode }) =>
      assignResources(db, vars),
    onSuccess: (results) => {
      void invalidateCollectionAssignment(queryClient);
      for (const result of results) void syncResourceMembership(db, result.resourceId);
    },
  });
}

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
      void invalidateCollectionAssignment(queryClient);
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
      void invalidateCollectionQueries(queryClient);
    },
  });
}

/** Manual add transaction; the search index syncs after commit. */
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
      void invalidateImportedQueries(queryClient);
    },
  });
}

/** One-click sample library; the service is idempotent and the mutation refreshes the touched caches. */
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
      void invalidateImportedQueries(queryClient);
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
