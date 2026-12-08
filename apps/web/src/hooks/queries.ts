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
import { searchFaceted, syncResource } from "../services/search.ts";
import { listCollections } from "../repositories/collections.ts";
import { listTags } from "../repositories/tags.ts";
import {
  listDomains,
  markResourceOpened,
  restoreResource,
  softDeleteResource,
} from "../repositories/resources.ts";
import { addResourceToCollection, addTagToResource } from "../repositories/relationships.ts";
import { notifyLibraryRemoved } from "../bridge/inbox.ts";

export const queryKeys = {
  resources: (view: ViewState, trash: boolean) => ["resources", view, trash] as const,
  search: (view: ViewState) => ["search", view] as const,
  domains: ["domains"] as const,
  collections: ["collections"] as const,
  collectionSummaries: ["collection-summaries"] as const,
  tags: ["tags"] as const,
  inboxCount: ["inbox-count"] as const,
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
 * Selection-bar bulk actions. These reuse the existing relationship
 * repositories one resource at a time, inside the same Dexie transactions they
 * were written with; no bulk path is invented here.
 */
export function useAssignCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, collectionId }: { ids: readonly string[]; collectionId: string }) => {
      for (const id of ids) await addResourceToCollection(db, id, collectionId);
      return ids.length;
    },
    onSuccess: () => {
      void invalidateResourceQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: queryKeys.collections });
      void queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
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
