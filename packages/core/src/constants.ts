/** Approved constants shared by every app and package. Imports nothing. */

export const APP_NAME = "Fluid Deck";

/** Phase 2.2 §3.1: one database per browser profile. */
export const DB_NAME = "fluid-deck";

/**
 * Dexie schema version. Bump only with a migration in `apps/web/src/persistence/db.ts`.
 * v2 adds no store and no index — captured thumbnails are an optional string
 * property on `resources` — so the upgrade backfills nothing. v3 adds the
 * `resourceArticles` store (1:1 keyed by `resourceId`), and v4 adds the
 * `resourceArchives` offline snapshot store (also 1:1 keyed by `resourceId`).
 */
export const SCHEMA_VERSION = 4;

/**
 * Resource type vocabulary. The original 8 (FR-CAP-004) plus broader categories
 * the classifier can now detect: blog, docs, api, podcast, repo, skill, paper,
 * course, forum, social, chat and model. `other` stays the honest fallback.
 */
export const RESOURCE_TYPES = [
  "article",
  "blog",
  "docs",
  "api",
  "video",
  "podcast",
  "github",
  "repo",
  "skill",
  "npm",
  "pdf",
  "paper",
  "design",
  "course",
  "forum",
  "social",
  "chat",
  "model",
  "tool",
  "other",
] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

/** Phase 2.2 §2.1. `cli`/`api` are not in the MVP enumeration. */
export const RESOURCE_SOURCES = ["extension", "import", "share", "other"] as const;
export type ResourceSource = (typeof RESOURCE_SOURCES)[number];

export const EXTRACTION_STATUSES = ["complete", "partial", "failed"] as const;
export type ExtractionStatus = (typeof EXTRACTION_STATUSES)[number];

/** Longest free-text field accepted from extraction or edits. */
export const MAX_TEXT_LENGTH = 8192;
/** Reader View article text and sanitized HTML are each capped at 250 KB. */
export const MAX_ARTICLE_LENGTH = 250 * 1024;
/** Offline single-file HTML snapshots are opt-in and capped at 1.5 MB. */
export const MAX_ARCHIVE_BYTES = 1_500_000;
export const MAX_NAME_LENGTH = 200;
export const MAX_URL_LENGTH = 8192;
export const MAX_DOMAIN_LENGTH = 253;
export const MAX_EXTRACTION_NOTES = 50;

/** U2: warn (never block) when a collection sits at this nesting level or deeper. */
export const COLLECTION_WARNING_DEPTH = 4;

/** U5: default deleted-resource retention in days. Configurable via preferences. */
export const DEFAULT_PURGE_RETENTION_DAYS = 30;
