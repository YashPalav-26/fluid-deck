/**
 * UI-001/UI-002 - thin library service over the Sprint 2 repositories.
 * Features never import repositories directly (Phase 2.5 dependency rules):
 * UI -> hooks -> this service -> repositories -> Dexie.
 *
 * Keyword search (`q`) is deliberately NOT implemented here: it belongs to
 * SEARCH-002 / UI-004 (M7). Browse filters (type, collection, tags, date,
 * source, sort) come from the URL ViewState (FR-SRH-003).
 */
import { httpUrlSchema, type Collection, type Resource, type ViewState } from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { listResources, listTrashedResources } from "../repositories/resources.ts";
import { listCollectionMembers, listTaggedResources } from "../repositories/relationships.ts";
import { listCollections } from "../repositories/collections.ts";
import { getDatedResources, getLinkedResources } from "./inbox.ts";

/** UI-002 acceptance: grid never renders more than this many cards. */
export const RESOURCE_GRID_CAP = 500;
/** UI-002 acceptance: windowed rendering starts with this many cards. */
export const GRID_WINDOW_SIZE = 50;

/** Pure windowing helper: the slice of `resources` rendered at `visibleCount`. */
export function windowedResources<T>(resources: readonly T[], visibleCount: number): T[] {
  return resources.slice(0, Math.max(0, Math.min(visibleCount, RESOURCE_GRID_CAP)));
}

export function nextWindowSize(visibleCount: number): number {
  return Math.min(visibleCount + GRID_WINDOW_SIZE, RESOURCE_GRID_CAP);
}

/**
 * ViewState date preset / custom range -> epoch bounds. Shared with the
 * search service so browse and search cannot disagree on what "this week" means.
 * Presets are open-ended above (original browse behaviour).
 */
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

/**
 * Browse query for the grid. Collection + tag filters intersect (AND);
 * multiple tags OR together, matching FR-SRH-002 tag semantics.
 * `most-tagged` sort needs per-resource tag counts from the join store.
 */
export async function getLibraryResources(
  database: FluidDeckDatabase,
  view: ViewState,
  options: { trash?: boolean } = {},
): Promise<Resource[]> {
  let resources = options.trash
    ? await listTrashedResources(database)
    : await listResources(database);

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

  if (view.sort === "most-tagged") {
    const counts = new Map<string, number>();
    for (const join of await database.resourceTags.toArray()) {
      counts.set(join.resourceId, (counts.get(join.resourceId) ?? 0) + 1);
    }
    resources.sort(
      (a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || b.createdAt - a.createdAt,
    );
  } else {
    resources = sortResources(resources, view.sort);
  }

  return resources.slice(0, RESOURCE_GRID_CAP);
}

/**
 * Everything the collection cards need, derived at read time — collections
 * store no counts of their own, so this joins the membership rows and the
 * members' thumbnails rather than adding a denormalised field.
 */
export interface CollectionSummary {
  collection: Collection;
  /** Live (non-trashed) member count. */
  count: number;
  childCount: number;
  /** Up to four member covers, best first, for the mosaic. */
  covers: CollectionCover[];
}

/**
 * One mosaic tile. The resource is reduced to what the shared `Thumbnail` needs,
 * so the card cannot re-implement the capture → remote → gradient order.
 */
export interface CollectionCover {
  /** Captured page screenshot; the best tile there is. */
  thumbnail?: string;
  /** Remote `og:image`, validated here and again by `Thumbnail`. */
  thumbnailUrl?: string;
  domain: string;
  title: string;
  faviconUrl?: string;
}

/** 0 = captured, 1 = remote, 2 = gradient cover only. */
function coverRank(cover: CollectionCover): number {
  if (cover.thumbnail !== undefined && cover.thumbnail !== "") return 0;
  return cover.thumbnailUrl !== undefined ? 1 : 2;
}

function validUrl(raw: string): string | undefined {
  return httpUrlSchema.safeParse(raw).success ? raw : undefined;
}

/**
 * Real screenshots fill the mosaic before text-only members do: a collection of
 * four captured pages shows four pages, not four gradients with screenshots
 * hidden behind the four-item cap. Order inside a rank stays newest-first.
 */
function toCovers(list: readonly Resource[]): CollectionCover[] {
  return list
    .map((resource) => ({
      thumbnail: resource.thumbnail ? resource.thumbnail : undefined,
      thumbnailUrl: validUrl(resource.thumbnailUrl),
      domain: resource.domain,
      title: resource.title,
      faviconUrl: validUrl(resource.faviconUrl),
    }))
    .sort((a, b) => coverRank(a) - coverRank(b))
    .slice(0, 4);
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

/** Sidebar badge: how many resources currently sit in the capture inbox. */
export async function getInboxCount(database: FluidDeckDatabase): Promise<number> {
  const [dated, linked] = await Promise.all([
    getDatedResources(database),
    getLinkedResources(database),
  ]);
  return new Set([...dated, ...linked].map((resource) => resource.id)).size;
}
