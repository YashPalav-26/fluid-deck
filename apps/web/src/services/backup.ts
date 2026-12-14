/**
 * M9 durability — backup reminder rules.
 *
 * The library lives only in this browser, so an export is the only real backup.
 * The rules are pure so the reminder can be tested without a browser:
 *
 * - fewer than `BACKUP_MIN_RESOURCES` live resources: `"not-needed"`, because a
 *   small library is quick to rebuild and a prompt would be noise;
 * - no `lastBackupAt` at all: `"never"`;
 * - older than `BACKUP_STALE_DAYS`: `"stale"`;
 * - otherwise `"recent"`.
 */

/** 14 days: two weeks is long enough that new work has accumulated. */
export const BACKUP_STALE_DAYS = 14;

/** Below this many resources the library is easy to rebuild by hand. */
export const BACKUP_MIN_RESOURCES = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

/** One prompt per browser session, not one per render. */
export const BACKUP_REMINDER_SESSION_KEY = "fluid-deck:backup-reminder-shown";

/** Preference key that holds the last successful export time, as ISO text. */
export const LAST_BACKUP_PREFERENCE = "lastBackupAt";

/** Preference key that holds the moment the reminder card was dismissed. */
export const BACKUP_DISMISSED_PREFERENCE = "backupReminderDismissedAt";

export type BackupStatus = "never" | "stale" | "recent" | "not-needed";

/** Whole days since the backup, or `null` when there was none. */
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

/** One sentence for the Settings card and the session toast. */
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

/** True when the card and the toast should appear. */
export function backupNeedsReminder(status: BackupStatus): boolean {
  return status === "never" || status === "stale";
}
