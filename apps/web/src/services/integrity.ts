/**
 * M9 durability — export checksums and the library health report.
 *
 * Two jobs, both read-only until the user asks for a repair:
 *
 * 1. `computeSha256` hashes export text so a downloaded JSON backup can prove it
 *    was not changed in transit or on disk. The export writes an empty checksum,
 *    hashes that exact text, then fills the value in, so verification is
 *    byte-stable: no re-serialization, no key ordering rules.
 * 2. `runLibraryIntegrityCheck` wraps the boot check (`persistence/integrity.ts`)
 *    and adds the three problems that check does not model: resources without a
 *    usable canonical URL, two resources on the same canonical URL, and a
 *    collection whose parent is gone. `repairLibraryOrphans` removes only join
 *    rows and fixes only tag counters — it never deletes a resource.
 */
import { collectionSchema, resourceSchema, tagSchema } from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import {
  checkIntegrity,
  type IntegrityIssue,
  type IntegrityReport,
  type UsageMismatch,
} from "../persistence/integrity.ts";

/** Checksum field name in the JSON export envelope. */
export const CHECKSUM_FIELD = "checksum";

/** The checksum value is a lowercase hex SHA-256 digest. */
const CHECKSUM_PATTERN = /"checksum":"([0-9a-f]{64})?"/;

export type ChecksumVerdict = "valid" | "invalid" | "missing";

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** SHA-256 as lowercase hex. Throws when the browser has no Web Crypto. */
export async function computeSha256(payload: string): Promise<string> {
  return computeSha256Bytes(new TextEncoder().encode(payload));
}

export async function computeSha256Bytes(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("SHA-256 is not available in this browser.");
  // The buffer is copied so a view over a larger array never hashes its neighbours.
  const view = bytes.slice();
  return hex(await subtle.digest("SHA-256", view));
}

/**
 * True when `text` carries a checksum. The export writes `"checksum":""` and
 * fills it in later, so an empty value means the hash step failed, not tampering.
 */
export function hasChecksum(text: string): boolean {
  const match = CHECKSUM_PATTERN.exec(text);
  return match !== null && (match[1]?.length ?? 0) === 64;
}

/** The exact text the export hashed: the checksum value emptied again. */
export function checksumPayload(text: string): string | null {
  const match = CHECKSUM_PATTERN.exec(text);
  if (!match) return null;
  if ((match[1]?.length ?? 0) !== 64) return null;
  return `${text.slice(0, match.index)}"checksum":""${text.slice(match.index + match[0].length)}`;
}

/**
 * Verifies a JSON export read from disk. `"missing"` is silent on import (older
 * files and other exporters have no checksum); `"invalid"` means the bytes
 * changed after the file was written.
 */
export async function verifyExportChecksum(text: string): Promise<ChecksumVerdict> {
  const match = CHECKSUM_PATTERN.exec(text);
  if (!match || (match[1]?.length ?? 0) !== 64) return "missing";
  const payload = checksumPayload(text);
  if (payload === null) return "missing";
  try {
    const actual = await computeSha256(payload);
    return actual === match[1] ? "valid" : "invalid";
  } catch {
    // No Web Crypto: the file cannot be judged, so it is not called corrupt.
    return "missing";
  }
}

export interface LibraryHealthReport {
  ok: boolean;
  checkedAt: number;
  counts: IntegrityReport["counts"];
  /** Rows that failed the strict schema; quarantined, never deleted. */
  invalid: IntegrityIssue[];
  /** Join rows whose parent resource, collection or tag is gone. */
  orphanJoins: IntegrityIssue[];
  /** Tag rows whose stored counter disagrees with the join table. */
  usageMismatches: UsageMismatch[];
  /** Resources with no usable canonical URL. */
  missingCanonicalUrl: IntegrityIssue[];
  /** Two or more resources on the same canonical URL. */
  duplicateCanonicalUrls: IntegrityIssue[];
  /** Collections whose `parentId` points at a collection that is gone. */
  brokenParents: IntegrityIssue[];
}

function isHealthy(report: Omit<LibraryHealthReport, "ok" | "checkedAt">): boolean {
  return (
    report.invalid.length === 0 &&
    report.orphanJoins.length === 0 &&
    report.usageMismatches.length === 0 &&
    report.missingCanonicalUrl.length === 0 &&
    report.duplicateCanonicalUrls.length === 0 &&
    report.brokenParents.length === 0
  );
}

/** On-demand and startup check. Reads only; repairs are a separate click. */
export async function runLibraryIntegrityCheck(
  database: FluidDeckDatabase,
): Promise<LibraryHealthReport> {
  const base = await checkIntegrity(database);

  const missingCanonicalUrl: IntegrityIssue[] = [];
  const byCanonical = new Map<string, string[]>();
  for (const row of await database.resources.toArray()) {
    const canonicalUrl = typeof row.canonicalUrl === "string" ? row.canonicalUrl.trim() : "";
    if (canonicalUrl === "") {
      missingCanonicalUrl.push({
        store: "resources",
        id: row.id,
        message: "No canonical URL",
      });
      continue;
    }
    const ids = byCanonical.get(canonicalUrl) ?? [];
    ids.push(row.id);
    byCanonical.set(canonicalUrl, ids);
    // A stored canonical URL that does not validate is still a broken join key.
    if (!resourceSchema.safeParse(row).success) {
      missingCanonicalUrl.push({
        store: "resources",
        id: row.id,
        message: "Row fails validation, so its canonical URL cannot be trusted",
      });
    }
  }

  const duplicateCanonicalUrls: IntegrityIssue[] = [];
  for (const [canonicalUrl, ids] of byCanonical) {
    if (ids.length < 2) continue;
    for (const id of ids) {
      duplicateCanonicalUrls.push({
        store: "resources",
        id,
        message: `${ids.length} resources share ${canonicalUrl}`,
      });
    }
  }

  const collectionIds = new Set(
    (await database.collections.toArray()).flatMap((row) =>
      collectionSchema.safeParse(row).success ? [row.id] : [],
    ),
  );
  const brokenParents: IntegrityIssue[] = [];
  for (const row of await database.collections.toArray()) {
    if (!collectionSchema.safeParse(row).success) continue;
    if (row.parentId !== null && !collectionIds.has(row.parentId)) {
      brokenParents.push({
        store: "collections",
        id: row.id,
        message: `Parent ${row.parentId} does not exist`,
      });
    }
  }

  const merged = {
    counts: base.counts,
    invalid: base.invalid,
    orphanJoins: base.orphanJoins,
    usageMismatches: base.usageMismatches,
    missingCanonicalUrl,
    duplicateCanonicalUrls,
    brokenParents,
  };

  return { ok: isHealthy(merged), checkedAt: base.checkedAt, ...merged };
}

export interface RepairOutcome {
  /** Join rows deleted because a parent was missing. */
  removedJoins: number;
  /** Reader article rows deleted because their resource is gone. */
  removedArticles: number;
  /** Offline HTML archive rows deleted because their resource is gone. */
  removedArchives: number;
  /** Tag rows whose counter was rewritten to the join-table truth. */
  fixedUsageCounts: number;
  report: LibraryHealthReport;
}

/**
 * Deletes join rows whose parent resource, collection or tag is gone, and writes
 * the real join count back to every drifted tag. Resources, collections and tags
 * themselves are never deleted: a corrupt row is the user's to inspect.
 */
export async function repairLibraryOrphans(database: FluidDeckDatabase): Promise<RepairOutcome> {
  let removedJoins = 0;
  let removedArticles = 0;
  let removedArchives = 0;
  let fixedUsageCounts = 0;

  await database.transaction(
    "rw",
    [
      database.resources,
      database.collections,
      database.tags,
      database.resourceCollections,
      database.resourceTags,
      database.resourceArticles,
      database.resourceArchives,
    ],
    async () => {
      const resourceIds = new Set((await database.resources.toArray()).map((row) => row.id));
      const collectionIds = new Set((await database.collections.toArray()).map((row) => row.id));
      const tagIds = new Set((await database.tags.toArray()).map((row) => row.id));

      for (const join of await database.resourceCollections.toArray()) {
        if (!resourceIds.has(join.resourceId) || !collectionIds.has(join.collectionId)) {
          await database.resourceCollections.delete([join.resourceId, join.collectionId]);
          removedJoins += 1;
        }
      }

      const actualUsage = new Map<string, number>();
      for (const join of await database.resourceTags.toArray()) {
        if (!resourceIds.has(join.resourceId) || !tagIds.has(join.tagId)) {
          await database.resourceTags.delete([join.resourceId, join.tagId]);
          removedJoins += 1;
          continue;
        }
        actualUsage.set(join.tagId, (actualUsage.get(join.tagId) ?? 0) + 1);
      }

      for (const row of await database.tags.toArray()) {
        const tag = tagSchema.safeParse(row).success ? row : null;
        if (!tag) continue;
        const actual = actualUsage.get(tag.id) ?? 0;
        if (actual === tag.usageCount) continue;
        await database.tags.update(tag.id, { usageCount: actual });
        fixedUsageCounts += 1;
      }

      for (const article of await database.resourceArticles.toArray()) {
        if (!resourceIds.has(article.resourceId)) {
          await database.resourceArticles.delete(article.resourceId);
          removedArticles += 1;
        }
      }

      for (const archive of await database.resourceArchives.toArray()) {
        if (!resourceIds.has(archive.resourceId)) {
          await database.resourceArchives.delete(archive.resourceId);
          removedArchives += 1;
        }
      }
    },
  );

  return {
    removedJoins,
    removedArticles,
    removedArchives,
    fixedUsageCounts,
    report: await runLibraryIntegrityCheck(database),
  };
}
