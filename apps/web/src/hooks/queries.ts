/**
 * UI-003 - TanStack Query over Dexie (Phase 2.5 §4.1): Dexie is canonical,
 * Query is the async cache, URL is transient view state. Query keys are
 * semantic (`["resources", view, trash]`); every mutation invalidates the
 * affected keys after its Dexie commit — never before.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ViewState } from "@fluid-deck/core";
import { db } from "../persistence/db.ts";
import {
  getCollectionSummaries,
  getInboxCount,
  getLibraryResources,
  viewDateBounds,
} from "../services/library.ts";
import type { ResourceInput } from "@fluid-deck/core";
import { searchFaceted, syncResource, syncResourceMembership } from "../services/search.ts";
import { createCollection, listCollections } from "../repositories/collections.ts";
import { listTags } from "../repositories/tags.ts";
import {
  createResourceWithMembers,
  listDomains,
  markResourceOpened,
  restoreResource,
  softDeleteResource,
} from "../repositories/resources.ts";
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
    onSuccess: ({ results }) => {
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
    onSuccess: () => {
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
    onSuccess: () => {
      void invalidateResourceQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: queryKeys.collections });
      void queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tags });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inboxCount });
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
