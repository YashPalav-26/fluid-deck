/**
 * DB-001 — the one canonical Dexie instance (Phase 2.2 §3.1).
 *
 * Store/index definitions are verbatim from DATABASE_SCHEMA_AND_MIGRATIONS §3.1.
 * Only `canonicalUrl` and `normalizedName` are database-enforced uniques; join
 * tables use compound primary keys. Everything else is enforced by repositories.
 *
 * DB-006 — multi-tab upgrade lifecycle: `versionchange` closes this connection so
 * another tab can upgrade, and `blocked` is surfaced to the UI instead of hanging.
 */
import Dexie, { type EntityTable, type Table } from "dexie";
import type {
  Collection,
  Preference,
  Resource,
  ResourceArchive,
  ResourceArticle,
  ResourceCollection,
  ResourceTag,
  SavedSearch,
  Tag,
} from "@fluid-deck/core";
import { DB_NAME, SCHEMA_VERSION } from "@fluid-deck/core";

export const SCHEMA_V1 = {
  // Two syntax corrections to Phase 2.2 §3.1 (same intent, Dexie-valid):
  // - uniqueness is `&` (`canonicalUrl!` would become part of the index name);
  // - compound indexes need brackets (`[type+createdAt]`, not `type+createdAt`).
  resources:
    "id, &canonicalUrl, type, source, domain, [deletedAt+createdAt], createdAt, updatedAt, lastOpenedAt, [type+createdAt], [source+createdAt]",
  collections: "id, parentId, [parentId+orderIndex], name",
  tags: "id, &normalizedName, [usageCount+name]",
  resourceCollections: "[resourceId+collectionId], resourceId, collectionId",
  resourceTags: "[resourceId+tagId], resourceId, tagId",
  savedSearches: "id, name",
  preferences: "key",
} as const;

/** v3 adds the 1:1 reader-article store; no existing store or index changes. */
export const SCHEMA_V3 = {
  ...SCHEMA_V1,
  resourceArticles: "resourceId",
} as const;

/** v4 adds the opt-in 1:1 offline HTML snapshot store. */
export const SCHEMA_V4 = {
  ...SCHEMA_V3,
  resourceArchives: "resourceId",
} as const;

export type StoreName = keyof typeof SCHEMA_V4;
export const STORE_NAMES = Object.keys(SCHEMA_V4) as StoreName[];

export class DatabaseInitializationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DatabaseInitializationError";
  }
}

export type DbLifecycleStatus = "idle" | "open" | "blocked" | "versionchange" | "error";

export interface DbLifecycle {
  status: DbLifecycleStatus;
  message?: string;
}

let lifecycle: DbLifecycle = { status: "idle" };
const lifecycleListeners = new Set<(state: DbLifecycle) => void>();

export function getDbLifecycle(): DbLifecycle {
  return lifecycle;
}

/** DB-006 seam: the UI subscribes and shows "close other tabs" / "reload". */
export function subscribeDbLifecycle(listener: (state: DbLifecycle) => void): () => void {
  lifecycleListeners.add(listener);
  return () => lifecycleListeners.delete(listener);
}

function setLifecycle(next: DbLifecycle): void {
  lifecycle = next;
  for (const listener of lifecycleListeners) listener(next);
}

export class FluidDeckDatabase extends Dexie {
  resources!: EntityTable<Resource, "id">;
  collections!: EntityTable<Collection, "id">;
  tags!: EntityTable<Tag, "id">;
  resourceCollections!: Table<ResourceCollection, [string, string]>;
  resourceTags!: Table<ResourceTag, [string, string]>;
  savedSearches!: EntityTable<SavedSearch, "id">;
  preferences!: EntityTable<Preference, "key">;
  resourceArticles!: EntityTable<ResourceArticle, "resourceId">;
  resourceArchives!: EntityTable<ResourceArchive, "resourceId">;

  constructor(name: string = DB_NAME) {
    super(name);
    // v1 is the released shape; v2 (DB-007) adds no store and no index.
    // `resources.thumbnail` is an optional property, which IndexedDB stores
    // without a schema change, so the v2 upgrade deliberately backfills nothing.
    this.version(1).stores(SCHEMA_V1);
    // v2 adds only the optional `resources.thumbnail` property (no schema change).
    this.version(2).stores(SCHEMA_V1);
    // v3 adds `resourceArticles`; existing rows need no backfill.
    this.version(3)
      .stores(SCHEMA_V3)
      .upgrade(() => undefined);
    // v4 adds `resourceArchives`; existing rows need no backfill.
    this.version(SCHEMA_VERSION)
      .stores(SCHEMA_V4)
      .upgrade(() => undefined);

    this.on("ready", () => setLifecycle({ status: "open" }));
    this.on("blocked", () => {
      const message = "Another Fluid Deck tab is holding an older database version.";
      console.warn(`[Fluid Deck] database upgrade blocked — ${message}`);
      setLifecycle({ status: "blocked", message });
    });
    this.on("versionchange", (event) => {
      // Release the connection so the other tab's upgrade can commit.
      console.info(`[Fluid Deck] database versionchange → closing (${event.newVersion ?? "?"})`);
      setLifecycle({
        status: "versionchange",
        message: "Fluid Deck was upgraded in another tab. Reloading is required.",
      });
      this.close();
    });
  }
}

/** Canonical instance. Repositories receive a database argument for testability. */
export const db = new FluidDeckDatabase();

/** Opens the database once, converting failures into a named initialization error. */
export async function openDatabase(database: FluidDeckDatabase = db): Promise<FluidDeckDatabase> {
  try {
    await database.open();
    setLifecycle({ status: "open" });
    return database;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setLifecycle({ status: "error", message });
    throw new DatabaseInitializationError(`Could not open "${database.name}": ${message}`, {
      cause: error,
    });
  }
}

const DELETE_CONFIRMATION = "delete-all-data";

/**
 * DB-005 — the only place allowed to call `db.delete()` (Phase 2.2 §3.4).
 * Requires an explicit typed confirmation; never called by repositories.
 */
export async function resetDatabase(
  database: FluidDeckDatabase = db,
  options: { confirmation: string },
): Promise<void> {
  if (options.confirmation !== DELETE_CONFIRMATION) {
    throw new DatabaseInitializationError(
      `Full delete requires confirmation: "${DELETE_CONFIRMATION}"`,
    );
  }
  await database.delete();
  await database.open();
}
