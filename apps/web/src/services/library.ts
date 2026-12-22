/** Library browse service; filters come from ViewState and keyword search is handled by services/search.ts. */
import {
  httpUrlSchema,
  isGitHubRepoLike,
  parseGitHubUrl,
  type Collection,
  type Resource,
  type ViewState,
} from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { listResources, listTrashedResources } from "../repositories/resources.ts";
import { listCollectionMembers, listTaggedResources } from "../repositories/relationships.ts";
import { listCollections } from "../repositories/collections.ts";
import { searchAllMatchingIds } from "./search.ts";

/** Grid never renders more than this many cards. */
export const RESOURCE_GRID_CAP = 500;
/** Windowed rendering starts with this many cards. */
export const GRID_WINDOW_SIZE = 50;

export function windowedResources<T>(resources: readonly T[], visibleCount: number): T[] {
  return resources.slice(0, Math.max(0, Math.min(visibleCount, RESOURCE_GRID_CAP)));
}

export function nextWindowSize(visibleCount: number): number {
  return Math.min(visibleCount + GRID_WINDOW_SIZE, RESOURCE_GRID_CAP);
}

/** Shared date-range bounds so browse and search agree on presets. */
export function viewDateBounds(date: ViewState["date"]): { from: number; to: number } | null {
  if (!date) return null;
  if (date.startsWith("custom:")) {
    const [, from, to] = date.split(":");
    return { from: Number(from), to: Number(to) };
  }
  const day = 24 * 60 * 60 * 1000;
  const days = date === "week" ? 7 : date === "month" ? 30 : 365;
  return { from: Date.now() - days * day, to: Number.POSITIVE_INFINITY };
}

function matchesDate(resource: Resource, date: ViewState["date"]): boolean {
  const bounds = viewDateBounds(date);
  if (!bounds) return true;
  return resource.createdAt >= bounds.from && resource.createdAt <= bounds.to;
}

export function sortResources(resources: Resource[], sort: ViewState["sort"]): Resource[] {
  const sorted = [...resources];
  switch (sort) {
    case "oldest":
      return sorted.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    case "title-asc":
      return sorted.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
    case "title-desc":
      return sorted.sort((a, b) => b.title.localeCompare(a.title) || a.id.localeCompare(b.id));
    case "recently-opened":
      return sorted.sort(
        (a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || b.createdAt - a.createdAt,
      );
    case "newest":
    default:
      return sorted.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
  }
}

/** Shown when a keyword query has no usable index, so export can fail loudly instead of widening. */
export const SEARCH_INDEX_UNAVAILABLE_MESSAGE =
  "The search index is still building. Try the export again in a moment.";

export interface ResourceQueryOptions {
  trash?: boolean;
  /** Ranked ids from the search worker, pre-resolved to avoid async work inside a Dexie transaction. */
  searchIds?: readonly string[];
}

/** Single filter + sort chain shared by browse and export; returns every match with no presentation cap. */
export async function filterAndSortResources(
  database: FluidDeckDatabase,
  view: ViewState,
  options: ResourceQueryOptions = {},
): Promise<Resource[]> {
  let resources = options.trash
    ? await listTrashedResources(database)
    : await listResources(database);

  let rank: Map<string, number> | null = null;
  const query = view.q.trim();
  if (query !== "") {
    const ids = options.searchIds ?? (await searchAllMatchingIds(query, database));
    if (ids === null) throw new Error(SEARCH_INDEX_UNAVAILABLE_MESSAGE);
    rank = new Map(ids.map((id, position) => [id, position]));
    resources = resources.filter((resource) => rank!.has(resource.id));
  }

  if (view.type) resources = resources.filter((r) => r.type === view.type);
  if (view.source) resources = resources.filter((r) => r.source === view.source);
  if (view.date) resources = resources.filter((r) => matchesDate(r, view.date));
  if (view.domain) resources = resources.filter((r) => r.domain === view.domain);

  if (view.unorganized) {
    const organized = new Set(
      (await database.resourceCollections.toArray()).map((join) => join.resourceId),
    );
    resources = resources.filter((r) => !organized.has(r.id));
  }

  if (view.collection) {
    const memberIds = new Set(
      (
        await listCollectionMembers(database, view.collection, { includeDeleted: options.trash })
      ).map((r) => r.id),
    );
    resources = resources.filter((r) => memberIds.has(r.id));
  }

  if (view.tags.length > 0) {
    // Tags are stored as names in ViewState; resolve via the tags store.
    const allTags = await database.tags.toArray();
    const byName = new Map(allTags.map((t) => [t.normalizedName, t.id]));
    const tagIds = view.tags
      .map((name) => byName.get(name.normalize("NFC").trim().toLowerCase()))
      .filter((id): id is string => Boolean(id));
    if (tagIds.length === 0) return [];
    const tagged = new Set<string>();
    for (const tagId of tagIds) {
      for (const r of await listTaggedResources(database, tagId, {
        includeDeleted: options.trash,
      })) {
        tagged.add(r.id);
      }
    }
    resources = resources.filter((r) => tagged.has(r.id));
  }

  // Relevance only means something with a query; otherwise fall through to the chosen sort.
  if (view.sort === "relevance" && rank !== null) {
    const order = rank;
    return resources.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  }
  if (view.sort === "most-tagged") {
    const counts = new Map<string, number>();
    for (const join of await database.resourceTags.toArray()) {
      counts.set(join.resourceId, (counts.get(join.resourceId) ?? 0) + 1);
    }
    return resources.sort(
      (a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || b.createdAt - a.createdAt,
    );
  }
  return sortResources(resources, view.sort);
}

/** Collection and tag filters AND; multiple tags OR together; grid cap applies after filtering. */
export async function getLibraryResources(
  database: FluidDeckDatabase,
  view: ViewState,
  options: { trash?: boolean } = {},
): Promise<Resource[]> {
  const resources = await filterAndSortResources(database, view, { trash: options.trash });
  return resources.slice(0, RESOURCE_GRID_CAP);
}

/** Collection sidebar data: counts from joins plus live ids, without loading resource rows. */
export interface CollectionCount {
  collection: Collection;
  count: number;
  childCount: number;
}

/** Collection card data derived at read time from membership rows; collections store no counts. */
export interface CollectionSummary {
  collection: Collection;
  count: number;
  childCount: number;
  covers: CollectionCover[];
}

/** Reduces a resource to what Thumbnail needs so the mosaic keeps the shared fallback order. */
export interface CollectionCover {
  thumbnail?: string;
  thumbnailUrl?: string;
  url?: string;
  domain: string;
  title: string;
  faviconUrl?: string;
  coverColor?: string;
}

/** 0 = captured, 1 = remote, 2 = gradient cover only. */
function coverRank(cover: CollectionCover): number {
  if (cover.thumbnail !== undefined && cover.thumbnail !== "") return 0;
  return cover.thumbnailUrl !== undefined ? 1 : 2;
}

function validUrl(raw: string): string | undefined {
  return httpUrlSchema.safeParse(raw).success ? raw : undefined;
}

/** GitHub repo/skill tiles always render the styled cover, so legacy images must not rank them as images. */
function legacyImageAllowed(resource: Resource): boolean {
  return !isGitHubRepoLike(parseGitHubUrl(resource.url));
}

/** Real screenshots fill the mosaic before gradients, newest first within each rank. */
function toCovers(list: readonly Resource[]): CollectionCover[] {
  return list
    .map((resource) => {
      const keepImages = legacyImageAllowed(resource);
      return {
        thumbnail: keepImages && resource.thumbnail ? resource.thumbnail : undefined,
        thumbnailUrl: keepImages ? validUrl(resource.thumbnailUrl) : undefined,
        url: resource.url,
        domain: resource.domain,
        title: resource.title,
        faviconUrl: validUrl(resource.faviconUrl),
        ...(resource.coverColor === undefined ? {} : { coverColor: resource.coverColor }),
      };
    })
    .sort((a, b) => coverRank(a) - coverRank(b))
    .slice(0, 4);
}

async function liveResourceIds(database: FluidDeckDatabase): Promise<Set<string>> {
  const [ids, trashedIds] = await Promise.all([
    database.resources.orderBy("createdAt").primaryKeys(),
    database.resources
      .where("[deletedAt+createdAt]")
      .between([0, 0], [Infinity, Infinity])
      .primaryKeys(),
  ]);
  const trashed = new Set(trashedIds.map(String));
  return new Set(ids.map(String).filter((id) => !trashed.has(id)));
}

/** Count-only collection summary: collections, join rows and live resource ids; no full-row reads. */
export async function getCollectionCounts(database: FluidDeckDatabase): Promise<CollectionCount[]> {
  const [collections, joins, liveIds] = await Promise.all([
    listCollections(database),
    database.resourceCollections.toArray(),
    liveResourceIds(database),
  ]);

  const counts = new Map<string, number>();
  for (const join of joins) {
    if (!liveIds.has(join.resourceId)) continue;
    counts.set(join.collectionId, (counts.get(join.collectionId) ?? 0) + 1);
  }

  const children = new Map<string, number>();
  for (const collection of collections) {
    if (!collection.parentId) continue;
    children.set(collection.parentId, (children.get(collection.parentId) ?? 0) + 1);
  }

  return collections.map((collection) => ({
    collection,
    count: counts.get(collection.id) ?? 0,
    childCount: children.get(collection.id) ?? 0,
  }));
}

export async function getCollectionSummaries(
  database: FluidDeckDatabase,
): Promise<CollectionSummary[]> {
  const [collections, joins] = await Promise.all([
    listCollections(database),
    database.resourceCollections.toArray(),
  ]);
  const resources = await database.resources.bulkGet([
    ...new Set(joins.map((join) => join.resourceId)),
  ]);
  const byId = new Map<string, Resource>();
  for (const resource of resources) {
    if (resource && resource.deletedAt === null) byId.set(resource.id, resource);
  }

  const members = new Map<string, Resource[]>();
  for (const join of joins) {
    const resource = byId.get(join.resourceId);
    if (!resource) continue;
    const list = members.get(join.collectionId) ?? [];
    list.push(resource);
    members.set(join.collectionId, list);
  }

  const children = new Map<string, number>();
  for (const collection of collections) {
    if (!collection.parentId) continue;
    children.set(collection.parentId, (children.get(collection.parentId) ?? 0) + 1);
  }

  return collections.map((collection) => {
    const list = (members.get(collection.id) ?? []).sort((a, b) => b.createdAt - a.createdAt);
    return {
      collection,
      count: list.length,
      childCount: children.get(collection.id) ?? 0,
      covers: toCovers(list),
    };
  });
}

export async function getInboxCount(database: FluidDeckDatabase): Promise<number> {
  // Badge matches the Dated inbox base: live resources with no collection membership.
  const [liveIds, joins] = await Promise.all([
    liveResourceIds(database),
    database.resourceCollections.toArray(),
  ]);
  const organized = new Set(joins.map((join) => join.resourceId));
  let count = 0;
  for (const id of liveIds) {
    if (!organized.has(id)) count += 1;
  }
  return Math.max(0, count);
}
