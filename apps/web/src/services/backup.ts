/** Pure backup reminder rules: under the resource minimum is not-needed, no backup is never, past the stale window is stale. */

/** 14 days: two weeks is long enough that new work has accumulated. */
export const BACKUP_STALE_DAYS = 14;

/** Below this many resources the library is easy to rebuild by hand. */
export const BACKUP_MIN_RESOURCES = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

/** One prompt per browser session, not one per render. */
export const BACKUP_REMINDER_SESSION_KEY = "fluid-deck:backup-reminder-shown";

export const LAST_BACKUP_PREFERENCE = "lastBackupAt";

export const BACKUP_DISMISSED_PREFERENCE = "backupReminderDismissedAt";

export type BackupStatus = "never" | "stale" | "recent" | "not-needed";

export function backupAgeDays(lastBackupAt: string | null | undefined, now: number): number | null {
  if (!lastBackupAt) return null;
  const stamp = Date.parse(lastBackupAt);
  if (Number.isNaN(stamp)) return null;
  return Math.max(0, Math.floor((now - stamp) / DAY_MS));
}

export function backupStatus(
  lastBackupAt: string | null | undefined,
  resourceCount: number,
  now: number = Date.now(),
): BackupStatus {
  if (resourceCount < BACKUP_MIN_RESOURCES) return "not-needed";
  const age = backupAgeDays(lastBackupAt, now);
  if (age === null) return "never";
  return age > BACKUP_STALE_DAYS ? "stale" : "recent";
}

export function backupMessage(status: BackupStatus, ageDays: number | null = null): string {
  switch (status) {
    case "never":
      return "You have not exported a backup yet. This library lives only in this browser.";
    case "stale":
      return ageDays === null
        ? `Your last backup is over ${BACKUP_STALE_DAYS} days old.`
        : `Your last backup was ${ageDays} days ago.`;
    case "recent":
      return ageDays === null ? "Your library is backed up." : `Last backup ${ageDays} days ago.`;
    case "not-needed":
    default:
      return "A backup is optional until the library grows.";
  }
}

export function backupNeedsReminder(status: BackupStatus): boolean {
  return status === "never" || status === "stale";
}
