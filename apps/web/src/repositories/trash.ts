/**
 * Trash counting — one boundary rule, two numbers.
 *
 * The Danger zone shows two counts: how many items are in trash, and how many
 * of those are already past the retention window. Both are derived from the
 * same trashed rows and the same rule, and the repository's delete selection
 * uses this rule too, so a button can never announce a count that its own
 * delete path would not produce.
 *
 * "Older than `retentionDays`" means `deletedAt` is strictly before
 * `now - retentionDays * 86_400_000`. An item sitting exactly on that
 * boundary is not expired yet.
 */
import type { Resource } from "@fluid-deck/core";

export const DAY_MS = 86_400_000;

export interface TrashCounts {
  /** Every item currently in trash, whatever its age. */
  totalTrashCount: number;
  /** Items in trash that are past the retention window. */
  expiredTrashCount: number;
}

/**
 * The instant a trashed item becomes eligible for purge. Exported so the
 * delete path and the count path cannot drift apart.
 */
export function trashExpiryCutoff(retentionDays: number, now: number = Date.now()): number {
  return now - retentionDays * DAY_MS;
}

/** True when the item was trashed strictly before the cutoff. */
export function isTrashExpired(
  deletedAt: number,
  retentionDays: number,
  now: number = Date.now(),
): boolean {
  return deletedAt < trashExpiryCutoff(retentionDays, now);
}

/**
 * Counts trashed rows. Rows that are not trashed are ignored, so the total is
 * the size of the trash and not the size of whatever list was passed in.
 */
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
