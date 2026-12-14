/**
 * M9 durability — quarantine inspector actions.
 *
 * Quarantined rows are excluded from reads but still in Dexie. Two actions are
 * offered in Settings, and both are explicit:
 *
 * - **Repair & restore** (resources only): rebuild a valid resource from whatever
 *   the corrupt row kept — a usable URL is the one requirement — and write it back
 *   over the same id. The row then reads normally and appears in the capture inbox
 *   like any other item. Writing in place is deliberate: the corrupt row already
 *   holds its canonical URL, so creating a second resource would collide with it.
 * - **Delete permanently**: remove the row from its store.
 *
 * Nothing here runs without a click.
 */
import {
  canonicalizeUrl,
  EXTRACTION_STATUSES,
  extractDomain,
  RESOURCE_SOURCES,
  RESOURCE_TYPES,
  resourceSchema,
} from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import type { StoreName } from "../persistence/db.ts";
import { removeQuarantined, type QuarantinedRecord } from "../persistence/quarantine.ts";

export interface RepairResult {
  repaired: boolean;
  /** Why the row could not be repaired; shown to the user as-is. */
  reason?: string;
  resourceId?: string;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function stamp(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : fallback;
}

function oneOf<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/** Composite-key stores hold one id per parent; everything else is a plain key. */
export function quarantineKey(
  record: Pick<QuarantinedRecord, "store" | "id">,
): string | [string, string] {
  if (record.store === "resourceCollections" || record.store === "resourceTags") {
    const [first = "", second = ""] = record.id.split("/");
    return [first, second];
  }
  return record.id;
}

/** Reads the store's own copy of the row: the quarantine payload can be stale. */
export async function readQuarantinedRow(
  database: FluidDeckDatabase,
  record: Pick<QuarantinedRecord, "store" | "id" | "payload">,
): Promise<unknown> {
  if (!(record.store in database)) return record.payload;
  try {
    const row = await database.table(record.store as StoreName).get(quarantineKey(record));
    return row ?? record.payload;
  } catch {
    return record.payload;
  }
}

/**
 * Rebuilds one resource row from the fields that survived, then writes it over the
 * corrupt row. Returns `repaired: false` with a reason when the URL is missing or
 * not an http(s) URL, so the user can delete that row instead.
 */
export async function repairQuarantinedResource(
  database: FluidDeckDatabase,
  record: QuarantinedRecord,
): Promise<RepairResult> {
  if (record.store !== "resources") {
    return { repaired: false, reason: "Only resources can be repaired. Delete this row instead." };
  }

  const raw = await readQuarantinedRow(database, record);
  if (typeof raw !== "object" || raw === null) {
    return { repaired: false, reason: "The row has no readable content." };
  }
  const row = raw as Record<string, unknown>;

  const url = text(row.url) || text(row.canonicalUrl) || text(row.link);
  if (url === "") return { repaired: false, reason: "The row has no URL to restore." };

  let canonicalUrl: string;
  try {
    canonicalUrl = canonicalizeUrl(url);
  } catch {
    return { repaired: false, reason: "The row's URL is not an http(s) URL." };
  }

  const now = Date.now();
  const createdAt = stamp(row.createdAt, now);
  const candidate = {
    id: record.id,
    url,
    canonicalUrl,
    domain: extractDomain(canonicalUrl),
    title: text(row.title),
    description: text(row.description),
    notes: text(row.notes),
    thumbnailUrl: text(row.thumbnailUrl),
    faviconUrl: text(row.faviconUrl),
    type: oneOf(RESOURCE_TYPES, row.type, "other"),
    source: oneOf(RESOURCE_SOURCES, row.source, "other"),
    extractionStatus: oneOf(EXTRACTION_STATUSES, row.extractionStatus, "complete"),
    extractionNotes: [],
    createdAt,
    updatedAt: Math.max(createdAt, stamp(row.updatedAt, now)),
    lastOpenedAt: null,
    deletedAt: null,
  };

  const parsed = resourceSchema.safeParse(candidate);
  if (!parsed.success) {
    return { repaired: false, reason: "The row could not be rebuilt as a valid resource." };
  }

  try {
    await database.resources.put(parsed.data);
  } catch {
    // A second row already owns this canonical URL; the user decides which to keep.
    return { repaired: false, reason: "Another resource already uses this URL." };
  }

  removeQuarantined(record.store, record.id);
  return { repaired: true, resourceId: record.id };
}

/** Removes the row from its store and drops it from the quarantine list. */
export async function deleteQuarantinedRow(
  database: FluidDeckDatabase,
  record: QuarantinedRecord,
): Promise<void> {
  if (record.store in database) {
    await database.table(record.store as StoreName).delete(quarantineKey(record));
  }
  removeQuarantined(record.store, record.id);
}
