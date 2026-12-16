/** Shared trash boundary rule: deletedAt strictly before now - retentionDays; counts and deletes use the same rule. */
import type { Resource } from "@fluid-deck/core";

export const DAY_MS = 86_400_000;

export interface TrashCounts {
  totalTrashCount: number;
  expiredTrashCount: number;
}

/** Purge eligibility instant, shared by the delete and count paths. */
export function trashExpiryCutoff(retentionDays: number, now: number = Date.now()): number {
  return now - retentionDays * DAY_MS;
}

export function isTrashExpired(
  deletedAt: number,
  retentionDays: number,
  now: number = Date.now(),
): boolean {
  return deletedAt < trashExpiryCutoff(retentionDays, now);
}

/** Counts trashed rows only; a non-trashed row in the input is ignored. */
export function countTrash(
  resources: readonly Resource[],
  retentionDays: number,
  now: number = Date.now(),
): TrashCounts {
  const cutoff = trashExpiryCutoff(retentionDays, now);
  let totalTrashCount = 0;
  let expiredTrashCount = 0;
  for (const resource of resources) {
    if (resource.deletedAt === null) continue;
    totalTrashCount += 1;
    if (resource.deletedAt < cutoff) expiredTrashCount += 1;
  }
  return { totalTrashCount, expiredTrashCount };
}
