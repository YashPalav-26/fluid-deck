/**
 * IMPORT-004 — batch persistence (500 rows per transaction) + checkpoint resume.
 *
 * Boundary: consumes a `ValidatedImport` (IMPORT-003) and writes it. Only
 * `resources[].input` is handed to the resource repository; `resources[].meta`
 * (timestamp, tag names, collection memberships) is applied separately and never
 * spread into a resource row.
 *
 * Failure model (DATABASE_SCHEMA_AND_MIGRATIONS §5.3): one Dexie transaction per
 * batch of 500 resources. A failing batch rolls back entirely, earlier batches
 * stand, and the checkpoint keeps the index of the batch that failed. Re-running is
 * idempotent — canonical-URL dedup means a replayed batch adds no rows and bumps no
 * counts. There is no tracking table (Phase 2.2 D2), so the checkpoint lives in
 * localStorage and is only an optimization on top of that dedup.
 *
 * IMPORT-005: a duplicate is a conflict, resolved inside the batch transaction with
 * the caller's per-canonical-URL decision (skip / update / add-to-collections).
 * `duplicates` counts every conflict; `updated` and `addedToCollections` break the
 * resolved subset out. The preview never decides anything — the row the unique index
 * returns does, so a stale preview cannot apply the wrong resolution.
 */
import {
  canonicalizeUrl,
  collectionInputSchema,
  collectionSchema,
  extractDomain,
  orderBetween,
  resourceCollectionSchema,
  resourceInputSchema,
  resourceSchema,
  resourceTagSchema,
  tagSchema,
  type Collection,
  type Resource,
  type ResourceArchive,
  type ResourceArticle,
  type ResourceCollection,
  type ResourceInput,
  type ResourcePatch,
  type ResourceTag,
  type Tag,
} from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { normalizeCollectionName } from "../repositories/collections.ts";
import { parseOrThrow } from "../repositories/errors.ts";
import { updateResource } from "../repositories/resources.ts";
import { displayTagName, normalizeTagName } from "../repositories/tags.ts";
import { syncResourcesBatch } from "../services/search.ts";
import type { ImportConflictResolution, ImportResolutionMap } from "./preview.ts";
import type { ValidatedImport, ValidatedImportCollection } from "./validate.ts";

/** Approved batch size (SPRINT_7_IMPLEMENTATION_PLAN §IMPORT-004). */
export const IMPORT_BATCH_SIZE = 500;

const CHECKPOINT_KEY = "fluid-deck:import-checkpoint";
const IMPORT_LOCK_KEY = "fluid-deck:import-lock";
const IMPORT_LOCK_LEASE_MS = 30_000;

export type ImportCommitErrorCode =
  "invalid_import" | "concurrent_import" | "batch_failed" | "cancelled";

export class ImportCommitError extends Error {
  readonly code: ImportCommitErrorCode;
  /** Resources committed before the failure (batch_failed only). */
  readonly committed: number;
  readonly fingerprint: string;

  constructor(
    code: ImportCommitErrorCode,
    message: string,
    details: { cause?: unknown; committed?: number; fingerprint?: string } = {},
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.name = "ImportCommitError";
    this.code = code;
    this.committed = details.committed ?? 0;
    this.fingerprint = details.fingerprint ?? "";
  }
}

/** Durable resume state. Cleared only when a run completes. */
export interface ImportCheckpoint {
  fingerprint: string;
  format: ValidatedImport["format"];
  totalResources: number;
  /** Index of the first resource not yet committed. */
  nextIndex: number;
  created: number;
  duplicates: number;
  /** Conflicts resolved with "update"; absent on IMPORT-004 checkpoints. */
  updated?: number;
  /** Conflicts resolved with "add-to-collections"; absent on older checkpoints. */
  addedToCollections?: number;
  completed: boolean;
  updatedAt: number;
}

export interface CheckpointStore {
  load(): unknown;
  save(checkpoint: ImportCheckpoint): void;
  clear(): void;
}

export interface ImportCommitProgress {
  fingerprint: string;
  /** Cumulative for this import, including batches from a previous run. */
  created: number;
  duplicates: number;
  updated: number;
  addedToCollections: number;
  processed: number;
  total: number;
  batch: number;
}

export interface ImportCommitResult {
  fingerprint: string;
  /** Index this run started at (0 for a fresh import). */
  resumedFrom: number;
  created: number;
  /** Conflicts encountered (every duplicate, whatever its resolution). */
  duplicates: number;
  /** Conflicts resolved with "update". */
  updated: number;
  /** Conflicts resolved with "add-to-collections". */
  addedToCollections: number;
  batches: number;
  collectionsCreated: number;
  collectionsReused: number;
  warnings: string[];
}

export interface ImportCommitOptions {
  checkpointStore?: CheckpointStore;
  onProgress?: (progress: ImportCommitProgress) => void;
  /** Per-conflict decisions keyed by canonical URL (IMPORT-005 preview). */
  resolutions?: ImportResolutionMap;
  /** Resolution for conflicts without an entry in `resolutions`. Default "skip". */
  defaultResolution?: ImportConflictResolution;
  /** Cancels cleanly between batches while keeping prior batches and checkpoint. */
  signal?: AbortSignal;
  /** Test seam: force Dexie lease-lock fallback even when Web Locks exist. */
  lockMode?: "auto" | "fallback";
}

/**
 * localStorage wrapper. Storage failures (private mode, quota) degrade to a
 * no-op: the checkpoint is an optimization, never a correctness requirement.
 */
export function localStorageCheckpointStore(
  storage: Storage = globalThis.localStorage,
): CheckpointStore {
  return {
    load() {
      try {
        const raw = storage.getItem(CHECKPOINT_KEY);
        return raw === null ? null : (JSON.parse(raw) as unknown);
      } catch {
        return null;
      }
    },
    save(checkpoint) {
      try {
        storage.setItem(CHECKPOINT_KEY, JSON.stringify(checkpoint));
      } catch {
        // Storage unavailable: re-run still works through canonical-URL dedup.
      }
    },
    clear() {
      try {
        storage.removeItem(CHECKPOINT_KEY);
      } catch {
        // Nothing to clear.
      }
    },
  };
}

/** Non-durable store for environments without `localStorage` (tests, SSR). */
export function memoryCheckpointStore(): CheckpointStore {
  let value: unknown = null;
  return {
    load: () => value,
    save: (checkpoint) => {
      value = checkpoint;
    },
    clear: () => {
      value = null;
    },
  };
}

let fallbackStore: CheckpointStore | null = null;

function defaultStore(): CheckpointStore {
  if (fallbackStore) return fallbackStore;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      fallbackStore = localStorageCheckpointStore(window.localStorage);
      return fallbackStore;
    }
  } catch {
    // Access itself can throw (blocked storage).
  }
  fallbackStore = memoryCheckpointStore();
  return fallbackStore;
}

/** One commit at a time per JS context per database; a second caller is rejected immediately. */
const activeCommitDbs = new Set<string>();

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * Checkpoint rows are untrusted input from storage: a malformed, foreign or
 * out-of-range record is ignored and the import starts from zero.
 */
function readCheckpoint(
  store: CheckpointStore,
  fingerprint: string,
  totalResources: number,
): ImportCheckpoint | null {
  let raw: unknown;
  try {
    raw = store.load();
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const valid =
    typeof row["fingerprint"] === "string" &&
    (row["format"] === "html" || row["format"] === "raindrop") &&
    isCount(row["totalResources"]) &&
    isCount(row["nextIndex"]) &&
    isCount(row["created"]) &&
    isCount(row["duplicates"]) &&
    (row["updated"] === undefined || isCount(row["updated"])) &&
    (row["addedToCollections"] === undefined || isCount(row["addedToCollections"])) &&
    typeof row["completed"] === "boolean" &&
    isCount(row["updatedAt"]);
  if (!valid) return null;

  const checkpoint = raw as ImportCheckpoint;
  if (checkpoint.fingerprint !== fingerprint) return null;
  if (checkpoint.totalResources !== totalResources) return null;
  if (checkpoint.nextIndex > totalResources) return null;
  // IMPORT-004 checkpoints predate the resolution counters.
  return {
    ...checkpoint,
    updated: checkpoint.updated ?? 0,
    addedToCollections: checkpoint.addedToCollections ?? 0,
  };
}

function fnv1aHex(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i]!;
    h1 = Math.imul(h1 ^ b, 0x01000193);
    h2 = Math.imul(h2 ^ b, 0x85ebca6b);
  }
  const part = (value: number) => (value >>> 0).toString(16).padStart(8, "0");
  return `${part(h1)}${part(h2)}`;
}

async function sha256Bytes(bytes: Uint8Array): Promise<Uint8Array> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof subtle.digest === "function") {
    const buffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    return new Uint8Array(await subtle.digest("SHA-256", buffer));
  }
  const fallback = new TextEncoder().encode(fnv1aHex(bytes));
  return fallback;
}

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Stable SHA-256 identity of an import run: format + collection tree + every
 * resource's validated fields and metadata, hashed in 500-item chunks so memory
 * stays bounded even for 100k-record files.
 */
export async function computeImportFingerprint(validated: ValidatedImport): Promise<string> {
  const encoder = new TextEncoder();
  const chunkDigests: Uint8Array[] = [];

  const header = JSON.stringify({
    format: validated.format,
    total: validated.resources.length,
    collections: validated.collections.map((c) => [
      c.sourceId,
      c.parentSourceId,
      c.name,
      c.orderIndex,
    ]),
  });
  chunkDigests.push(await sha256Bytes(encoder.encode(header)));

  for (let i = 0; i < validated.resources.length; i += IMPORT_BATCH_SIZE) {
    const slice = validated.resources.slice(i, i + IMPORT_BATCH_SIZE);
    const payload = JSON.stringify(
      slice.map(({ input, meta }) => [
        input.url,
        input.title,
        input.description,
        input.type,
        input.notes,
        input.thumbnailUrl,
        input.faviconUrl,
        meta.createdAt ?? null,
        meta.tags,
        meta.collectionSourceIds,
      ]),
    );
    chunkDigests.push(await sha256Bytes(encoder.encode(payload)));
  }

  const totalBytes = chunkDigests.reduce((sum, item) => sum + item.length, 0);
  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const digest of chunkDigests) {
    combined.set(digest, offset);
    offset += digest.length;
  }
  const finalHash = toHex(await sha256Bytes(combined));
  return `${validated.format}:${validated.resources.length}:${finalHash}`;
}

/**
 * Read-only inspection for preview UX: returns an incomplete checkpoint matching
 * `validated`, or null when the import would start from index 0.
 */
export async function peekImportCheckpoint(
  validated: ValidatedImport,
  store: CheckpointStore = defaultStore(),
): Promise<ImportCheckpoint | null> {
  assertValidatedImport(validated);
  const fingerprint = await computeImportFingerprint(validated);
  const existing = readCheckpoint(store, fingerprint, validated.resources.length);
  if (!existing || existing.completed || existing.nextIndex <= 0) return null;
  return existing;
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function acquireFallbackLease(database: FluidDeckDatabase, ownerId: string): Promise<void> {
  await database.transaction("rw", [database.preferences], async () => {
    const existing = await database.preferences.get(IMPORT_LOCK_KEY);
    if (existing) {
      try {
        const parsed = JSON.parse(existing.value) as { ownerId?: string; expiresAt?: number };
        if (
          typeof parsed.expiresAt === "number" &&
          parsed.expiresAt > Date.now() &&
          parsed.ownerId !== ownerId
        ) {
          throw new ImportCommitError(
            "concurrent_import",
            "Another tab is already importing bookmarks. Wait for it to finish, then try again.",
          );
        }
      } catch (error) {
        if (error instanceof ImportCommitError) throw error;
        // Corrupt lock record: safe to replace.
      }
    }
    await database.preferences.put({
      key: IMPORT_LOCK_KEY,
      value: JSON.stringify({ ownerId, expiresAt: Date.now() + IMPORT_LOCK_LEASE_MS }),
    });
  });
}

async function renewFallbackLease(database: FluidDeckDatabase, ownerId: string): Promise<void> {
  try {
    await database.transaction("rw", [database.preferences], async () => {
      const existing = await database.preferences.get(IMPORT_LOCK_KEY);
      if (!existing) return;
      const parsed = JSON.parse(existing.value) as { ownerId?: string };
      if (parsed.ownerId !== ownerId) return;
      await database.preferences.put({
        key: IMPORT_LOCK_KEY,
        value: JSON.stringify({ ownerId, expiresAt: Date.now() + IMPORT_LOCK_LEASE_MS }),
      });
    });
  } catch {
    // Non-fatal: lease renewal failure is tolerated until natural completion.
  }
}

async function releaseFallbackLease(database: FluidDeckDatabase, ownerId: string): Promise<void> {
  try {
    await database.transaction("rw", [database.preferences], async () => {
      const existing = await database.preferences.get(IMPORT_LOCK_KEY);
      if (!existing) return;
      try {
        const parsed = JSON.parse(existing.value) as { ownerId?: string };
        if (parsed.ownerId === ownerId) {
          await database.preferences.delete(IMPORT_LOCK_KEY);
        }
      } catch {
        await database.preferences.delete(IMPORT_LOCK_KEY);
      }
    });
  } catch {
    // Database closed or unavailable during cleanup; TTL bounds stale leases.
  }
}

async function withImportLock<T>(
  database: FluidDeckDatabase,
  lockMode: "auto" | "fallback",
  run: (renewLease: () => Promise<void>) => Promise<T>,
): Promise<T> {
  if (activeCommitDbs.has(database.name)) {
    throw new ImportCommitError(
      "concurrent_import",
      "An import is already committing in this tab.",
    );
  }
  activeCommitDbs.add(database.name);
  const lockKey = `fluid-deck:import-commit:${database.name}`;

  try {
    const locks =
      lockMode !== "fallback" && typeof globalThis.navigator !== "undefined"
        ? globalThis.navigator.locks
        : undefined;
    if (locks && typeof locks.request === "function") {
      return await locks.request(lockKey, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          throw new ImportCommitError(
            "concurrent_import",
            "Another tab is already importing bookmarks. Wait for it to finish, then try again.",
          );
        }
        return run(async () => undefined);
      });
    }

    const ownerId = crypto.randomUUID();
    await acquireFallbackLease(database, ownerId);
    const heartbeat = setInterval(() => {
      void renewFallbackLease(database, ownerId);
    }, 10_000);
    if (typeof heartbeat === "object" && heartbeat !== null && "unref" in heartbeat) {
      (heartbeat as { unref: () => void }).unref();
    }
    try {
      return await run(() => renewFallbackLease(database, ownerId));
    } finally {
      clearInterval(heartbeat);
      await releaseFallbackLease(database, ownerId);
    }
  } finally {
    activeCommitDbs.delete(database.name);
  }
}

/**
 * Cheap structural gate. Per-row schema enforcement stays in `createResource`
 * inside the batch transaction, so an unvalidated row can never be persisted.
 */
function assertValidatedImport(value: ValidatedImport): void {
  const valid =
    Boolean(value) &&
    typeof value === "object" &&
    (value.format === "html" || value.format === "raindrop") &&
    Array.isArray(value.resources) &&
    Array.isArray(value.collections) &&
    Array.isArray(value.tags) &&
    value.resources.every(
      (resource) =>
        Boolean(resource) &&
        typeof resource === "object" &&
        Boolean(resource.input) &&
        Boolean(resource.meta) &&
        Array.isArray(resource.meta.tags) &&
        Array.isArray(resource.meta.collectionSourceIds),
    );
  if (!valid) {
    throw new ImportCommitError(
      "invalid_import",
      "Import commit requires a ValidatedImport from validate.ts",
    );
  }
}

interface PersistedCollections {
  /** source collection id -> database collection id */
  ids: Map<string, string>;
  created: number;
  reused: number;
  warnings: string[];
}

/**
 * Creates the collection tree once, before batching, inside a single transaction.
 * A sibling with the same normalized name is reused, so a resumed run never
 * duplicates folders and never throws the repository's sibling-name CONSTRAINT.
 */
async function persistCollections(
  database: FluidDeckDatabase,
  collections: readonly ValidatedImportCollection[],
): Promise<PersistedCollections> {
  if (collections.length === 0) {
    return { ids: new Map(), created: 0, reused: 0, warnings: [] };
  }

  return database.transaction("rw", [database.collections], async () => {
    const existingAll = await database.collections.toArray();
    const siblingsByParent = new Map<string, Map<string, Collection>>();
    const lastOrderByParent = new Map<string, number | null>();

    for (const existing of existingAll) {
      const parentKey = existing.parentId ?? "__root__";
      let byName = siblingsByParent.get(parentKey);
      if (!byName) {
        byName = new Map();
        siblingsByParent.set(parentKey, byName);
      }
      byName.set(normalizeCollectionName(existing.name), existing);
      const prevLast = lastOrderByParent.get(parentKey);
      if (prevLast === undefined || prevLast === null || existing.orderIndex > prevLast) {
        lastOrderByParent.set(parentKey, existing.orderIndex);
      }
    }

    const ids = new Map<string, string>();
    const known = new Set<string>();
    for (const collection of collections) {
      if (collection.sourceId !== null) known.add(collection.sourceId);
    }

    const warnings: string[] = [];
    const toCreate: Collection[] = [];
    let created = 0;
    let reused = 0;

    const resolve = (collection: ValidatedImportCollection, parentId: string | null): void => {
      const valid = parseOrThrow(
        collectionInputSchema,
        { name: collection.name, parentId },
        "collection",
      );
      const parentKey = valid.parentId ?? "__root__";
      const normalized = normalizeCollectionName(valid.name);
      let byName = siblingsByParent.get(parentKey);
      if (!byName) {
        byName = new Map();
        siblingsByParent.set(parentKey, byName);
      }
      const existing = byName.get(normalized);

      let id: string;
      if (existing) {
        reused += 1;
        id = existing.id;
      } else {
        created += 1;
        const last = lastOrderByParent.get(parentKey) ?? null;
        const now = Date.now();
        const createdCollection = parseOrThrow(
          collectionSchema,
          {
            id: crypto.randomUUID(),
            name: valid.name,
            parentId: valid.parentId,
            orderIndex: orderBetween(last, null),
            createdAt: now,
            updatedAt: now,
          },
          "collection",
        );
        id = createdCollection.id;
        byName.set(normalized, createdCollection);
        lastOrderByParent.set(parentKey, createdCollection.orderIndex);
        toCreate.push(createdCollection);
      }
      if (collection.sourceId !== null) ids.set(collection.sourceId, id);
    };

    // Ascending source order per parent: appending yields the exported order.
    let pending = [...collections].sort((a, b) => a.orderIndex - b.orderIndex);

    while (pending.length > 0) {
      const deferred: ValidatedImportCollection[] = [];
      let progressed = false;

      for (const collection of pending) {
        const parentSourceId = collection.parentSourceId;
        if (parentSourceId !== null) {
          const parentId = ids.get(parentSourceId);
          if (parentId === undefined && known.has(parentSourceId)) {
            deferred.push(collection);
            continue;
          }
          if (parentId === undefined) {
            warnings.push(
              `collection "${collection.name}" references a parent that was not imported; created at the top level`,
            );
          }
        }
        resolve(
          collection,
          collection.parentSourceId === null ? null : (ids.get(collection.parentSourceId) ?? null),
        );
        progressed = true;
      }

      if (!progressed) {
        // Every remaining parent is pending too: a cycle. Flatten rather than hang.
        for (const collection of pending) {
          warnings.push(
            `collection "${collection.name}" is part of a parent cycle; created at the top level`,
          );
          resolve(collection, null);
        }
        break;
      }
      pending = deferred;
    }

    if (toCreate.length > 0) {
      await database.collections.bulkAdd(toCreate);
    }

    return { ids, created, reused, warnings };
  });
}

/** Source timestamps in the future or outside the schema are ignored, not clamped. */
function usableTimestamp(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value >= 0 && value <= Date.now();
}

type ResolutionResolver = (canonicalUrl: string) => ImportConflictResolution;

/**
 * Resolution lookup with the approved fallback. An absent entry (or a value from an
 * untyped caller) degrades to "skip": the conservative choice that never rewrites a
 * row the user did not explicitly ask to change.
 */
function makeResolver(options: ImportCommitOptions): ResolutionResolver {
  const fallback = options.defaultResolution ?? "skip";
  const resolutions = options.resolutions;
  return (canonicalUrl) => {
    const chosen = resolutions?.get(canonicalUrl) ?? fallback;
    return chosen === "update" || chosen === "add-to-collections" ? chosen : "skip";
  };
}

/**
 * IMPORT-005 "Update Metadata": the patch carries only values the source actually
 * supplied. Empty strings are schema defaults, not user data, and never wipe an
 * existing column. `type` is exempt from the non-empty test because the enum has no
 * empty member - "other" is the fallback both parsers emit when the source does not
 * say, so it must not overwrite a known type. The HTML parser's "Untitled"
 * placeholder is treated as missing for the same reason.
 */
function metadataPatch(input: ResourceInput): ResourcePatch {
  const patch: ResourcePatch = {};
  const title = input.title?.trim();
  if (title && title !== "Untitled") patch.title = input.title;
  const description = input.description?.trim();
  if (description) patch.description = input.description;
  const thumbnailUrl = input.thumbnailUrl?.trim();
  if (thumbnailUrl) patch.thumbnailUrl = thumbnailUrl;
  const faviconUrl = input.faviconUrl?.trim();
  if (faviconUrl) patch.faviconUrl = faviconUrl;
  if (input.type !== undefined && input.type !== "other") patch.type = input.type;
  const notes = input.notes?.trim();
  if (notes) patch.notes = input.notes;
  return patch;
}

/**
 * One Dexie transaction for the whole batch: resource + join rows + tag usage
 * counts + imported timestamps. Any throw aborts the transaction; prior batches
 * are untouched because they committed in earlier transactions.
 *
 * Duplicates are resolved here, inside the transaction. The preview the user saw may
 * be stale by the time the batch runs, so the conflict is decided against the row
 * the unique index actually returned - never against the preview snapshot.
 */
async function commitBatch(
  database: FluidDeckDatabase,
  batch: ValidatedImport["resources"],
  collectionIds: Map<string, string>,
  resolve: ResolutionResolver,
): Promise<{
  created: number;
  duplicates: number;
  updated: number;
  addedToCollections: number;
  /** Rows this batch changed; the search index is synced from exactly these. */
  touched: string[];
}> {
  return database.transaction(
    "rw",
    [
      database.resources,
      database.collections,
      database.resourceCollections,
      database.tags,
      database.resourceTags,
      database.resourceArticles,
      database.resourceArchives,
    ],
    async () => {
      const prepared = batch.map(({ input, meta }) => {
        const validInput = parseOrThrow(resourceInputSchema, input, "resource");
        const canonicalUrl = canonicalizeUrl(validInput.url);
        const memberships: string[] = [];
        const seenCols = new Set<string>();
        for (const sourceId of meta.collectionSourceIds) {
          const id = collectionIds.get(sourceId);
          if (id !== undefined && !seenCols.has(id)) {
            seenCols.add(id);
            memberships.push(id);
          }
        }
        return { validInput, meta, canonicalUrl, memberships };
      });

      const uniqueCanonicals = [...new Set(prepared.map((item) => item.canonicalUrl))];
      const existingRows =
        uniqueCanonicals.length > 0
          ? await database.resources.where("canonicalUrl").anyOf(uniqueCanonicals).toArray()
          : [];
      const existingByCanonical = new Map(existingRows.map((row) => [row.canonicalUrl, row]));

      const referencedCollectionIds = new Set<string>();
      for (const item of prepared) {
        for (const id of item.memberships) referencedCollectionIds.add(id);
      }
      const existingCollections =
        referencedCollectionIds.size > 0
          ? await database.collections.bulkGet([...referencedCollectionIds])
          : [];
      const validCollectionIds = new Set(
        existingCollections.flatMap((collection) => (collection ? [collection.id] : [])),
      );

      // Only new (non-duplicate) resources create or attach tags.
      const neededTags = new Map<string, string>();
      const seenCanonicals = new Set(existingByCanonical.keys());
      for (const item of prepared) {
        if (seenCanonicals.has(item.canonicalUrl)) continue;
        seenCanonicals.add(item.canonicalUrl);
        for (const rawName of item.meta.tags) {
          const display = parseOrThrow(tagSchema.shape.name, displayTagName(rawName), "tag name");
          const normalized = normalizeTagName(display);
          if (normalized && !neededTags.has(normalized)) {
            neededTags.set(normalized, display);
          }
        }
      }

      const uniqueTagNorms = [...neededTags.keys()];
      const existingTags =
        uniqueTagNorms.length > 0
          ? await database.tags.where("normalizedName").anyOf(uniqueTagNorms).toArray()
          : [];
      const tagByNorm = new Map<string, Tag>(
        existingTags.map((tag) => [tag.normalizedName, { ...tag }]),
      );
      const tagById = new Map<string, Tag>([...tagByNorm.values()].map((tag) => [tag.id, tag]));
      const newTags: Tag[] = [];
      const tagBatchNow = Date.now();
      for (const [normalizedName, display] of neededTags) {
        if (tagByNorm.has(normalizedName)) continue;
        const createdTag = parseOrThrow(
          tagSchema,
          {
            id: crypto.randomUUID(),
            name: display,
            normalizedName,
            usageCount: 0,
            createdAt: tagBatchNow,
          },
          "tag",
        );
        tagByNorm.set(normalizedName, createdTag);
        tagById.set(createdTag.id, createdTag);
        newTags.push(createdTag);
      }
      if (newTags.length > 0) {
        await database.tags.bulkAdd(newTags);
      }

      let created = 0;
      let duplicates = 0;
      let updated = 0;
      let addedToCollections = 0;
      const touched: string[] = [];

      const newResources: Resource[] = [];
      const newResourceCollections: ResourceCollection[] = [];
      const newResourceTags: ResourceTag[] = [];
      const pendingArticles = new Map<string, ResourceArticle>();
      const pendingArchives = new Map<string, ResourceArchive>();
      const tagUsageIncrements = new Map<string, number>();
      const createdInBatchByCanonical = new Map<string, Resource>();

      for (const { validInput, meta, canonicalUrl, memberships } of prepared) {
        const validMemberships = memberships.filter((id) => validCollectionIds.has(id));
        const existing =
          existingByCanonical.get(canonicalUrl) ?? createdInBatchByCanonical.get(canonicalUrl);

        if (!existing) {
          const now = Date.now();
          const createdAt = usableTimestamp(meta.createdAt) ? meta.createdAt : now;
          const updatedAt = Math.max(now, createdAt);
          const resource = parseOrThrow(
            resourceSchema,
            {
              ...validInput,
              id: crypto.randomUUID(),
              canonicalUrl,
              domain: extractDomain(canonicalUrl),
              createdAt,
              updatedAt,
              lastOpenedAt: null,
              deletedAt: null,
            },
            "resource",
          );
          created += 1;
          touched.push(resource.id);
          newResources.push(resource);
          createdInBatchByCanonical.set(canonicalUrl, resource);
          if (meta.article !== undefined) {
            pendingArticles.set(resource.id, {
              ...meta.article,
              resourceId: resource.id,
              updatedAt,
            });
          }
          if (meta.archive !== undefined) {
            pendingArchives.set(resource.id, {
              ...meta.archive,
              resourceId: resource.id,
            });
          }

          for (const collectionId of validMemberships) {
            newResourceCollections.push(
              parseOrThrow(
                resourceCollectionSchema,
                { resourceId: resource.id, collectionId, addedAt: updatedAt },
                "resourceCollection",
              ),
            );
          }

          const seenTagIds = new Set<string>();
          for (const rawName of meta.tags) {
            const normalized = normalizeTagName(displayTagName(rawName));
            if (!normalized) continue;
            const tag = tagByNorm.get(normalized);
            if (!tag || seenTagIds.has(tag.id)) continue;
            seenTagIds.add(tag.id);
            newResourceTags.push(
              parseOrThrow(
                resourceTagSchema,
                { resourceId: resource.id, tagId: tag.id },
                "resourceTag",
              ),
            );
            tagUsageIncrements.set(tag.id, (tagUsageIncrements.get(tag.id) ?? 0) + 1);
          }
          continue;
        }

        duplicates += 1;
        const resolution = resolve(existing.canonicalUrl);

        if (resolution === "update") {
          const patch = metadataPatch(validInput);
          if (Object.keys(patch).length > 0) {
            const updatedRow = await updateResource(database, existing.id, patch);
            existingByCanonical.set(canonicalUrl, updatedRow);
            updated += 1;
            touched.push(existing.id);
          }
          if (meta.article !== undefined) {
            pendingArticles.set(existing.id, {
              ...meta.article,
              resourceId: existing.id,
              updatedAt: Date.now(),
            });
            touched.push(existing.id);
          }
          if (meta.archive !== undefined) {
            pendingArchives.set(existing.id, {
              ...meta.archive,
              resourceId: existing.id,
            });
          }
          continue;
        }

        if (resolution === "add-to-collections") {
          if (validMemberships.length > 0) {
            const keys = validMemberships.map(
              (collectionId) => [existing.id, collectionId] as [string, string],
            );
            const existingJoins = await database.resourceCollections.bulkGet(keys);
            const joinNow = Date.now();
            let addedAny = false;
            validMemberships.forEach((collectionId, idx) => {
              if (existingJoins[idx]) return;
              newResourceCollections.push(
                parseOrThrow(
                  resourceCollectionSchema,
                  { resourceId: existing.id, collectionId, addedAt: joinNow },
                  "resourceCollection",
                ),
              );
              addedAny = true;
            });
            if (addedAny) {
              await database.resources.update(existing.id, { updatedAt: joinNow });
            }
          }
          addedToCollections += 1;
          // Membership text is searchable, so the row must be re-indexed.
          touched.push(existing.id);
        }
        // "skip": existing row and its relationships stay untouched.
      }

      if (newResources.length > 0) {
        await database.resources.bulkAdd(newResources);
      }
      if (newResourceCollections.length > 0) {
        await database.resourceCollections.bulkAdd(newResourceCollections);
      }
      if (newResourceTags.length > 0) {
        await database.resourceTags.bulkAdd(newResourceTags);
      }
      if (pendingArticles.size > 0) {
        await database.resourceArticles.bulkPut([...pendingArticles.values()]);
      }
      if (pendingArchives.size > 0) {
        await database.resourceArchives.bulkPut([...pendingArchives.values()]);
      }
      if (tagUsageIncrements.size > 0) {
        const updatedTags: Tag[] = [];
        for (const [tagId, delta] of tagUsageIncrements) {
          const tag = tagById.get(tagId);
          if (!tag) continue;
          tag.usageCount += delta;
          updatedTags.push(tag);
        }
        if (updatedTags.length > 0) {
          await database.tags.bulkPut(updatedTags);
        }
      }

      return { created, duplicates, updated, addedToCollections, touched };
    },
  );
}

/**
 * Commits a validated import in 500-resource batches, resuming from a matching
 * checkpoint. Throws `ImportCommitError`; never reports a batch before its
 * transaction resolves.
 */
export async function commitImport(
  database: FluidDeckDatabase,
  validated: ValidatedImport,
  options: ImportCommitOptions = {},
): Promise<ImportCommitResult> {
  assertValidatedImport(validated);

  return withImportLock(database, options.lockMode ?? "auto", async (renewLease) => {
    const fingerprint = await computeImportFingerprint(validated);
    const store = options.checkpointStore ?? defaultStore();
    const total = validated.resources.length;
    const previous = readCheckpoint(store, fingerprint, total);
    const canResume = previous !== null && !previous.completed;
    const startIndex = canResume ? previous.nextIndex : 0;
    if (previous?.completed) store.clear();

    let created = canResume ? previous.created : 0;
    let duplicates = canResume ? previous.duplicates : 0;
    let updated = canResume ? (previous.updated ?? 0) : 0;
    let addedToCollections = canResume ? (previous.addedToCollections ?? 0) : 0;

    const persist = (nextIndex: number, completed: boolean) => {
      store.save({
        fingerprint,
        format: validated.format,
        totalResources: total,
        nextIndex,
        created,
        duplicates,
        updated,
        addedToCollections,
        completed,
        updatedAt: Date.now(),
      });
    };

    if (options.signal?.aborted) {
      throw new ImportCommitError(
        "cancelled",
        `Import cancelled at ${startIndex} of ${total} resources (${created} committed).`,
        { committed: created, fingerprint },
      );
    }

    const collections = await persistCollections(database, validated.collections);
    const resolve = makeResolver(options);

    let index = startIndex;
    let batches = 0;

    while (index < total) {
      if (options.signal?.aborted) {
        persist(index, false);
        throw new ImportCommitError(
          "cancelled",
          `Import cancelled at ${index} of ${total} resources (${created} committed).`,
          { committed: created, fingerprint },
        );
      }

      const batch = validated.resources.slice(index, index + IMPORT_BATCH_SIZE);
      let outcome: {
        created: number;
        duplicates: number;
        updated: number;
        addedToCollections: number;
        /** Rows this batch changed; the search index is synced from exactly these. */
        touched: string[];
      };
      try {
        outcome = await commitBatch(database, batch, collections.ids, resolve);
      } catch (error) {
        // The failed batch rolled back; `index` is still the first uncommitted row.
        persist(index, false);
        const reason = error instanceof Error ? error.message : String(error);
        throw new ImportCommitError(
          "batch_failed",
          `Import paused at ${index} of ${total} resources (${created} committed): ${reason}`,
          { cause: error, committed: created, fingerprint },
        );
      }

      created += outcome.created;
      duplicates += outcome.duplicates;
      updated += outcome.updated;
      addedToCollections += outcome.addedToCollections;
      batches += 1;
      index += batch.length;

      // Checkpoint after the transaction, never before it.
      persist(index, index >= total);
      await renewLease();

      // The search index is derived state: sync exactly the rows this batch
      // committed, and only after the transaction resolved. A rolled-back batch
      // throws above and never reaches this line.
      if (outcome.touched.length > 0) {
        try {
          await syncResourcesBatch(database, outcome.touched);
        } catch {
          // The search service records pending IDs and schedules retry/replay;
          // a sync failure must not fail an import whose rows are committed.
        }
      }

      options.onProgress?.({
        fingerprint,
        created,
        duplicates,
        updated,
        addedToCollections,
        processed: index,
        total,
        batch: batches,
      });

      if (index < total) {
        await yieldToMain();
      }
    }

    return {
      fingerprint,
      resumedFrom: startIndex,
      created,
      duplicates,
      updated,
      addedToCollections,
      batches,
      collectionsCreated: collections.created,
      collectionsReused: collections.reused,
      warnings: collections.warnings,
    };
  });
}
