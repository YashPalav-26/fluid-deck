/**
 * Stage 1 — Feature #4: offline HTML archive repository.
 *
 * `resourceArchives` is a separate 1:1 store keyed by `resourceId`, so raw
 * snapshot HTML never lands on the `resources` table or slows the grid.
 */
import { MAX_ARCHIVE_BYTES, resourceArchiveSchema, type ResourceArchive } from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { parseOrThrow, parsePersisted } from "./errors.ts";

export interface ArchiveSnapshotInput {
  htmlSnapshot: string;
  sourceUrl: string;
  capturedAt?: number;
}

export interface ArchiveStorageStats {
  count: number;
  bytes: number;
}

export function archiveByteSize(htmlSnapshot: string): number {
  return new TextEncoder().encode(htmlSnapshot).byteLength;
}

export async function getResourceArchive(
  database: FluidDeckDatabase,
  resourceId: string,
): Promise<ResourceArchive | null> {
  const raw = await database.resourceArchives.get(resourceId);
  if (!raw) return null;
  return parsePersisted(resourceArchiveSchema, raw, "resourceArchives", resourceId);
}

export async function saveResourceArchive(
  database: FluidDeckDatabase,
  resourceId: string,
  input: ArchiveSnapshotInput,
): Promise<ResourceArchive> {
  const byteSize = archiveByteSize(input.htmlSnapshot);
  const row = parseOrThrow(
    resourceArchiveSchema,
    {
      resourceId,
      htmlSnapshot: input.htmlSnapshot,
      byteSize,
      capturedAt: input.capturedAt ?? Date.now(),
      sourceUrl: input.sourceUrl,
    },
    "resource archive",
  );
  await database.resourceArchives.put(row);
  return row;
}

export async function deleteResourceArchive(
  database: FluidDeckDatabase,
  resourceId: string,
): Promise<void> {
  await database.resourceArchives.delete(resourceId);
}

export async function getArchiveStorageStats(
  database: FluidDeckDatabase,
): Promise<ArchiveStorageStats> {
  const rows = await database.resourceArchives.toArray();
  let bytes = 0;
  for (const row of rows) {
    bytes +=
      typeof row.byteSize === "number" && Number.isFinite(row.byteSize)
        ? row.byteSize
        : archiveByteSize(typeof row.htmlSnapshot === "string" ? row.htmlSnapshot : "");
  }
  return { count: rows.length, bytes };
}

/**
 * Deletes every offline HTML snapshot. Bookmarks, notes, Reader View text and
 * highlights are untouched, so users can free disk space without losing data.
 */
export async function purgeAllResourceArchives(
  database: FluidDeckDatabase,
): Promise<ArchiveStorageStats> {
  return database.transaction("rw", database.resourceArchives, async () => {
    const rows = await database.resourceArchives.toArray();
    let bytes = 0;
    for (const row of rows) {
      bytes +=
        typeof row.byteSize === "number" && Number.isFinite(row.byteSize)
          ? row.byteSize
          : archiveByteSize(typeof row.htmlSnapshot === "string" ? row.htmlSnapshot : "");
    }
    await database.resourceArchives.clear();
    return { count: rows.length, bytes };
  });
}

export { MAX_ARCHIVE_BYTES };
