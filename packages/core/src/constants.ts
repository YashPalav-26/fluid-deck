export const APP_NAME = "Fluid Deck";

export const DB_NAME = "fluid-deck";

/** Bump only with a matching migration in `apps/web/src/persistence/db.ts`. */
export const SCHEMA_VERSION = 5;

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

export const RESOURCE_SOURCES = ["extension", "import", "share", "other"] as const;
export type ResourceSource = (typeof RESOURCE_SOURCES)[number];

export const EXTRACTION_STATUSES = ["complete", "partial", "failed"] as const;
export type ExtractionStatus = (typeof EXTRACTION_STATUSES)[number];

export const MAX_TEXT_LENGTH = 8192;
export const MAX_ARTICLE_LENGTH = 250 * 1024;
export const MAX_NAME_LENGTH = 200;
export const MAX_SAVED_VIEW_NAME_LENGTH = 60;
export const MAX_URL_LENGTH = 8192;
export const MAX_DOMAIN_LENGTH = 253;
export const MAX_EXTRACTION_NOTES = 50;

/** Warn (never block) at this collection depth. */
export const COLLECTION_WARNING_DEPTH = 4;

export const DEFAULT_PURGE_RETENTION_DAYS = 30;
