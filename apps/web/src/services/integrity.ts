/** Export checksum verification (empty checksum then hash) and the library health check; repairs only touch join rows and tag counters. */
import { collectionSchema, resourceSchema, tagSchema } from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import {
  checkIntegrity,
  type IntegrityIssue,
  type IntegrityReport,
  type UsageMismatch,
} from "../persistence/integrity.ts";

export const CHECKSUM_FIELD = "checksum";

const CHECKSUM_PATTERN = /"checksum":"([0-9a-f]{64})?"/;

export type ChecksumVerdict = "valid" | "invalid" | "missing";

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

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

/** True when text carries a checksum; an empty value means the hash step failed, not tampering. */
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

/** Verifies JSON export bytes; missing checksum is silent, invalid means the bytes changed. */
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
  invalid: IntegrityIssue[];
  orphanJoins: IntegrityIssue[];
  usageMismatches: UsageMismatch[];
  missingCanonicalUrl: IntegrityIssue[];
  duplicateCanonicalUrls: IntegrityIssue[];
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
  removedJoins: number;
  removedArticles: number;
  fixedUsageCounts: number;
  report: LibraryHealthReport;
}

/** Repairs orphan join rows and tag counts only; corrupt resources, collections and tags are never deleted. */
export async function repairLibraryOrphans(database: FluidDeckDatabase): Promise<RepairOutcome> {
  let removedJoins = 0;
  let removedArticles = 0;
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
    },
  );

  return {
    removedJoins,
    removedArticles,
    fixedUsageCounts,
    report: await runLibraryIntegrityCheck(database),
  };
}
