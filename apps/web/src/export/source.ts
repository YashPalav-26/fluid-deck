/** Shared export source; filter mirrors the library browse chain without the 500-card grid cap. */
import type {
  Collection,
  Resource,
  ResourceArticle,
  SavedSearch,
  ViewState,
} from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { listCollectionMembers } from "../repositories/relationships.ts";
import { listResources } from "../repositories/resources.ts";
import { filterAndSortResources } from "../services/library.ts";
import { searchAllMatchingIds } from "../services/search.ts";

export function viewHasCriteria(view: ViewState): boolean {
  return (
    view.q.trim() !== "" ||
    view.type !== undefined ||
    view.source !== undefined ||
    view.date !== undefined ||
    view.domain !== undefined ||
    view.collection !== undefined ||
    view.tags.length > 0 ||
    view.unorganized
  );
}

/** Deferred revoke so the user can open the file before the blob URL dies. */
export const EXPORT_REVOKE_DELAY_MS = 10_000;

export type ExportScope =
  | { kind: "all" }
  | { kind: "collection"; collectionId: string }
  | { kind: "selected"; resourceIds: readonly string[] }
  | { kind: "filter"; view: ViewState };

export interface ExportFileMeta {
  version: number;
  exportedAt: string;
  resourceCount: number;
  truncated: boolean;
}

export interface ExportFile {
  blob: Blob;
  filename: string;
  meta: ExportFileMeta;
}

export interface ExportTag {
  id: string;
  name: string;
  count: number;
}

export interface ExportSource {
  resources: Resource[];
  collections: Collection[];
  collectionIds: Map<string, string[]>;
  tagNames: Map<string, string[]>;
  tags: ExportTag[];
  savedSearches: SavedSearch[];
  articles: Map<string, ResourceArticle>;
  meta: ExportFileMeta;
}

/** Resolves the full resource set for an export scope; export and the size estimate share it. */
export async function selectExportResources(
  database: FluidDeckDatabase,
  scope: ExportScope,
  searchIds?: readonly string[],
): Promise<Resource[]> {
  switch (scope.kind) {
    case "all":
      return listResources(database);
    case "collection":
      return listCollectionMembers(database, scope.collectionId);
    case "selected": {
      // Reads through the validated list path instead of bulkGet: one extra scan,
      // but a corrupt persisted row can never reach the export file.
      const wanted = new Set(scope.resourceIds);
      return (await listResources(database)).filter((resource) => wanted.has(resource.id));
    }
    case "filter":
      return filterAndSortResources(database, scope.view, { searchIds });
  }
}

/** shortcut: join tables are scanned whole; fine for a personal library, switch to indexed anyOf past ~1e5 join rows. */
async function readRelations(
  database: FluidDeckDatabase,
  exported: readonly Resource[],
): Promise<Pick<ExportSource, "collectionIds" | "tagNames" | "tags">> {
  const ids = new Set(exported.map((resource) => resource.id));
  const collectionIds = new Map<string, string[]>();
  for (const join of await database.resourceCollections.toArray()) {
    if (!ids.has(join.resourceId)) continue;
    const list = collectionIds.get(join.resourceId) ?? [];
    list.push(join.collectionId);
    collectionIds.set(join.resourceId, list);
  }
  // Join rows come back in insertion order; sort so exports are byte-stable.
  for (const list of collectionIds.values()) list.sort();

  const tagById = new Map((await database.tags.toArray()).map((tag) => [tag.id, tag]));
  const tagNames = new Map<string, string[]>();
  for (const join of await database.resourceTags.toArray()) {
    if (!ids.has(join.resourceId)) continue;
    const tag = tagById.get(join.tagId);
    if (!tag) continue;
    const list = tagNames.get(join.resourceId) ?? [];
    list.push(tag.name);
    tagNames.set(join.resourceId, list);
  }
  for (const list of tagNames.values()) list.sort();

  const usage = new Map<string, number>();
  for (const names of tagNames.values()) {
    for (const name of names) usage.set(name, (usage.get(name) ?? 0) + 1);
  }
  const byName = new Map([...tagById.values()].map((tag) => [tag.name, tag]));
  const tags = [...usage.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([name, count]) => {
      const tag = byName.get(name);
      return tag ? [{ id: tag.id, name: tag.name, count }] : [];
    });
  return { collectionIds, tagNames, tags };
}

function collectCollections(
  collections: readonly Collection[],
  referenced: ReadonlySet<string>,
): Collection[] {
  const byId = new Map(collections.map((collection) => [collection.id, collection]));
  const keep = new Set<string>();
  for (const id of referenced) {
    let current = byId.get(id);
    while (current && !keep.has(current.id)) {
      keep.add(current.id);
      current = current.parentId === null ? undefined : byId.get(current.parentId);
    }
  }
  return collections
    .filter((collection) => keep.has(collection.id))
    .sort(
      (a, b) =>
        a.orderIndex - b.orderIndex || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    );
}

export function exportMeta(
  scope: ExportScope,
  resourceCount: number,
  version: number,
  now: number,
): ExportFileMeta {
  return {
    version,
    exportedAt: new Date(now).toISOString(),
    resourceCount,
    truncated: scope.kind !== "all",
  };
}

export function exportFilename(meta: ExportFileMeta, extension: string): string {
  return `fluid-deck-export-${meta.exportedAt.slice(0, 10)}.${extension}`;
}

export async function countExportScope(
  database: FluidDeckDatabase,
  scope: ExportScope,
): Promise<number> {
  return (await selectExportResources(database, scope)).length;
}

export async function loadExportSource(
  database: FluidDeckDatabase,
  scope: ExportScope,
  options: { now?: number; version: number },
): Promise<ExportSource> {
  // The keyword query talks to the worker, so it runs before the transaction opens:
  // a native promise inside a Dexie transaction would let it commit early.
  let searchIds: readonly string[] | undefined;
  if (scope.kind === "filter" && scope.view.q.trim() !== "") {
    const ids = await searchAllMatchingIds(scope.view.q, database);
    if (ids === null) {
      throw new Error("The search index is still building. Try the export again in a moment.");
    }
    searchIds = ids;
  }

  // One read transaction: resources, memberships and collections cannot disagree
  // because a write lands between the reads.
  return database.transaction(
    "r",
    [
      database.resources,
      database.collections,
      database.resourceCollections,
      database.resourceTags,
      database.tags,
      database.savedSearches,
      database.resourceArticles,
    ],
    async () => {
      const resources = await selectExportResources(database, scope, searchIds);
      const { collectionIds, tagNames, tags } = await readRelations(database, resources);
      const exportedIds = new Set(resources.map((resource) => resource.id));
      const articles = new Map<string, ResourceArticle>();
      for (const article of await database.resourceArticles.toArray()) {
        if (exportedIds.has(article.resourceId)) articles.set(article.resourceId, article);
      }

      const referenced = new Set<string>();
      for (const ids of collectionIds.values()) {
        for (const id of ids) referenced.add(id);
      }
      const collections = collectCollections(await database.collections.toArray(), referenced);
      const savedSearches = await database.savedSearches.orderBy("name").toArray();

      return {
        resources,
        collections,
        collectionIds,
        tagNames,
        tags,
        savedSearches,
        articles,
        meta: exportMeta(scope, resources.length, options.version, options.now ?? Date.now()),
      };
    },
  );
}

/** Chrome/Firefox safe download: object URL + anchor click + deferred revoke. */
export function downloadExport(file: Pick<ExportFile, "blob" | "filename">): void {
  const url = URL.createObjectURL(file.blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.filename;
  anchor.click();
  // Deferred: an immediate revoke can kill the download on slower browsers.
  setTimeout(() => URL.revokeObjectURL(url), EXPORT_REVOKE_DELAY_MS);
}
