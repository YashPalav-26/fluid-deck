/**
 * DB-008 — approved preference keys (Phase 2.2 §1). One row per key in the
 * `preferences` store; values are strings so prefs evolve without a migration.
 */
import { DEFAULT_PURGE_RETENTION_DAYS } from "./constants.ts";

export const PREFERENCE_KEYS = [
  "theme",
  "density",
  "layout",
  "sort",
  "sidebarOpen",
  "viewMode",
  "purgeRetentionDays",
  "onboardingSeen",
  "searchSchemaVersion",
  // Durability: when the user last downloaded a backup, and when they last
  // dismissed the reminder card. ISO timestamps; "" means never.
  "lastBackupAt",
  "backupReminderDismissedAt",
  // Stage 1 — opt-in single-file HTML archival. Off by default.
  "archiveSnapshotsEnabled",
] as const;

export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];

/** Every approved key has a default; nothing has to be written before first read. */
export const DEFAULT_PREFERENCES: Readonly<Record<PreferenceKey, string>> = {
  theme: "light",
  density: "comfortable",
  layout: "masonry",
  sort: "newest",
  sidebarOpen: "true",
  // Grid | list is a view preference, not part of ViewState: it never belongs
  // in a shared URL, and it must survive a reload.
  viewMode: "grid",
  purgeRetentionDays: String(DEFAULT_PURGE_RETENTION_DAYS),
  onboardingSeen: "false",
  searchSchemaVersion: "1",
  lastBackupAt: "",
  backupReminderDismissedAt: "",
  archiveSnapshotsEnabled: "false",
};

export const THEME_VALUES = ["light", "dark"] as const;
export const DENSITY_VALUES = ["comfortable", "compact"] as const;
export const LAYOUT_VALUES = ["masonry", "uniform"] as const;
export const VIEW_MODE_VALUES = ["grid", "list"] as const;
