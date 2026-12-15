/**
 * Protocol contract for the extension <-> web bridge (R-2, approved v1).
 * Browser-independent: imports nothing but zod + core. No chrome.* here.
 */
import { z } from "zod";
import {
  MAX_ARCHIVE_BYTES,
  MAX_ARTICLE_LENGTH,
  RESOURCE_TYPES,
  detectResourceType,
  httpUrlSchema,
  sanitizeThumbnail,
  thumbnailSchema,
} from "@fluid-deck/core";
import type { ResourceType } from "@fluid-deck/core";
import type { CaptureMetadata } from "./metadata.ts";

export const PROTOCOL = "fluiddeck.capture";
export const PROTOCOL_VERSION = 1;
export { MAX_ARCHIVE_BYTES } from "@fluid-deck/core";
/**
 * A capture envelope may carry up to 250 KB of article text and HTML each plus
 * an opt-in offline snapshot capped at 1.5 MB.
 */
export const MAX_ENVELOPE_BYTES = MAX_ARCHIVE_BYTES + MAX_ARTICLE_LENGTH * 2 + 128 * 1024;
export const MAX_STRING_LENGTH = 8 * 1024;
export const MAX_ARTICLE_FIELD_LENGTH = MAX_ARTICLE_LENGTH;

export const MESSAGE_TYPES = [
  "capture.deliver",
  "capture.ack",
  "capture.nack",
  "capture.ready",
  /**
   * Web app → extension: these pages are no longer in the library, so the
   * popup's "Saved" claim for them is stale and must be dropped.
   */
  "library.removed",
  /**
   * Extension → web app: the library is the authority, so on every handshake
   * the app is asked which of the pages the extension remembers still exist.
   */
  "library.verify",
  /**
   * Web app → extension: the collections the library holds, so the popup can
   * offer real destinations. Additive: an app that does not send it leaves the
   * popup with the default collection.
   */
  "library.collections",
  /** Web app → extension: mirrored preferences such as offline archival. */
  "library.settings",
] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

export const NACK_CODES = [
  "version",
  "payload_too_large",
  "invalid_payload",
  "invalid_url",
  "quota",
  "db_unavailable",
  "transient",
] as const;
export type NackCode = (typeof NACK_CODES)[number];

/** Permanent nacks are discarded from the outbox; the rest are retried. */
export const PERMANENT_NACK_CODES: readonly NackCode[] = [
  "version",
  "payload_too_large",
  "invalid_payload",
  "invalid_url",
];

const shortString = z.string().max(MAX_STRING_LENGTH);

export const envelopeSchema = z.object({
  protocol: z.literal(PROTOCOL),
  protocolVersion: z.number().int().positive(),
  type: z.enum(MESSAGE_TYPES),
  messageId: z.uuid(),
  captureId: z.uuid(),
  sentAt: z.number().int().nonnegative().optional(),
  senderRole: z.enum(["extension", "webapp"]),
  payload: z.record(z.string(), z.unknown()),
  meta: z
    .object({ nonce: shortString.optional(), attempts: z.number().int().nonnegative().optional() })
    .optional(),
});
export type Envelope = z.infer<typeof envelopeSchema>;

export const captureDraftSchema = z.object({
  captureId: z.uuid(),
  url: httpUrlSchema,
  title: shortString,
  capturedAt: z.number().int().nonnegative(),
  source: z.literal("extension"),
  description: shortString.optional(),
  thumbnailUrl: shortString.optional(),
  /**
   * Captured viewport thumbnail (base64 data URL, bounded by the shared
   * budget). Optional: a capture without one is still a complete capture, and a
   * malformed one is dropped here instead of failing the whole draft — the
   * bookmark always lands.
   */
  thumbnail: z.preprocess((value) => sanitizeThumbnail(value), thumbnailSchema.optional()),
  faviconUrl: shortString.optional(),
  type: z.enum(RESOURCE_TYPES).optional(),
  collectionIds: z.array(z.uuid()).optional(),
  tagNames: z.array(z.string().min(1).max(200)).optional(),
  notes: shortString.optional(),
  canonicalUrlHint: z.string().max(MAX_STRING_LENGTH).optional(),
  /** Reader metadata extracted from a readable page; each field is optional. */
  articleText: z.string().max(MAX_ARTICLE_LENGTH).optional(),
  articleHtml: z.string().max(MAX_ARTICLE_LENGTH).optional(),
  byline: shortString.optional(),
  siteName: shortString.optional(),
  wordCount: z.number().int().nonnegative().optional(),
  /** Opt-in single-file HTML snapshot. Capped at 1.5 MB of UTF-8 bytes. */
  archiveHtml: z
    .string()
    .refine((value) => new TextEncoder().encode(value).byteLength <= MAX_ARCHIVE_BYTES, {
      message: `archiveHtml must be at most ${MAX_ARCHIVE_BYTES} bytes`,
    })
    .optional(),
  archiveTruncatedReason: shortString.optional(),
  /** Machine-readable notes about how this capture was classified. */
  extractionNotes: z.array(z.string().max(200)).max(50).optional(),
});
export type CaptureDraft = z.infer<typeof captureDraftSchema>;

export const ackPayloadSchema = z.object({
  captureId: z.uuid(),
  outcome: z.enum(["created", "duplicate"]),
  resourceId: z.string().optional(),
  duplicateOf: z.string().optional(),
});

export const nackPayloadSchema = z.object({
  captureId: z.uuid(),
  code: z.enum(NACK_CODES),
  permanent: z.boolean(),
  message: z.string().optional(),
});

/** A collection as the popup needs it: an id it can file with, a name it can show. */
export const collectionSummarySchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(200),
});

export const readyPayloadSchema = z.object({
  nonce: z.string().min(1),
  protocolVersion: z.number().int().positive(),
  /**
   * The app's collections, so the popup can offer real destinations.
   * Optional on purpose: an app that predates this field sends none, and the
   * popup then keeps the default collection.
   */
  collections: z.array(collectionSummarySchema).max(200).optional(),
});

/** The collection list the app syncs to the extension. */
export const collectionsPayloadSchema = z.object({
  collections: z.array(collectionSummarySchema).max(200),
});

/** Mirrored app preferences the popup uses as capture defaults. */
export const librarySettingsPayloadSchema = z.object({
  archiveSnapshotsEnabled: z.boolean(),
});

/** Bounded batch of canonical URLs removed from the library in one action. */
export const libraryRemovedPayloadSchema = z.object({
  urls: z.array(z.string().min(1).max(MAX_STRING_LENGTH)).min(1).max(20),
});

/** The "saved" registry is capped at 40 entries, so one verify covers all. */
export const libraryVerifyPayloadSchema = z.object({
  urls: z.array(z.string().min(1).max(MAX_STRING_LENGTH)).min(1).max(40),
});

export function isSupportedVersion(version: number): boolean {
  return version === PROTOCOL_VERSION;
}

/**
 * Triage the popup adds on top of the extracted metadata: a cleaned-up title,
 * the collection to file into, the tags to apply and a note.
 *
 * Every field is optional and every field is user input, so it is normalised
 * before it reaches the draft — an unknown collection id or an empty tag must
 * never turn a valid capture into a rejected one.
 */
export interface CaptureOverrides {
  title?: string;
  collectionIds?: string[];
  tagNames?: string[];
  notes?: string;
  /** Per-capture override of the mirrored offline archive preference. */
  archiveSnapshot?: boolean;
  /** Explicit type chosen by the user; skips automatic detection when set. */
  type?: ResourceType;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TAGS = 10;
const MAX_COLLECTIONS = 20;

/** Trims, drops empties and bounds every override. Never throws. */
export function normalizeOverrides(
  overrides: CaptureOverrides | undefined,
): Required<Omit<CaptureOverrides, "archiveSnapshot" | "type">> &
  Pick<CaptureOverrides, "archiveSnapshot" | "type"> {
  const title = typeof overrides?.title === "string" ? overrides.title.trim() : "";
  const notes = typeof overrides?.notes === "string" ? overrides.notes.trim() : "";
  const tagNames: string[] = [];
  for (const raw of Array.isArray(overrides?.tagNames) ? overrides.tagNames : []) {
    if (typeof raw !== "string") continue;
    const tag = raw.trim().slice(0, 200);
    if (tag === "" || tagNames.includes(tag)) continue;
    tagNames.push(tag);
    if (tagNames.length >= MAX_TAGS) break;
  }
  const collectionIds = (Array.isArray(overrides?.collectionIds) ? overrides.collectionIds : [])
    .filter((id): id is string => typeof id === "string" && UUID_PATTERN.test(id))
    .slice(0, MAX_COLLECTIONS);
  return {
    title: title.slice(0, MAX_STRING_LENGTH),
    collectionIds,
    tagNames,
    notes: notes.slice(0, MAX_STRING_LENGTH),
    ...(typeof overrides?.archiveSnapshot === "boolean"
      ? { archiveSnapshot: overrides.archiveSnapshot }
      : {}),
    ...(typeof overrides?.type === "string" &&
    (RESOURCE_TYPES as readonly string[]).includes(overrides.type)
      ? { type: overrides.type }
      : {}),
  };
}

export * from "./outbox.ts";
export * from "./capture.ts";
export * from "./popup-status.ts";
export * from "./alarm-driver.ts";
export * from "./metadata.ts";
export * from "./thumbnail.ts";
export * from "./thumbnail-capture.ts";
export * from "./bridge-transport.ts";
export * from "./bridge-relay.ts";
export * from "./domain-cover.ts";
export * from "./popup-triage.ts";

/** Maps EXT-002 metadata onto the frozen R-2 draft (validated at the boundary). */
export function createCaptureDraft(input: {
  url: string;
  metadata: CaptureMetadata;
  captureId: string;
  capturedAt: number;
  /** Encoded 640×400 thumbnail, when the viewport capture succeeded. */
  thumbnail?: string;
  /** Popup triage applied on top of the extracted metadata. */
  overrides?: CaptureOverrides;
}): CaptureDraft {
  // The thumbnail is a bonus, never a precondition: an invalid or oversized
  // string is dropped here so the draft (and the bookmark) still lands.
  const thumbnail = sanitizeThumbnail(input.thumbnail);
  const overrides = normalizeOverrides(input.overrides);
  // Article fields are a bonus, never a precondition: over-cap values are
  // truncated here so a long page can never reject the whole bookmark.
  const capArticle = (value: string | undefined): string | undefined => {
    if (typeof value !== "string" || value.length === 0) return undefined;
    return value.slice(0, MAX_ARTICLE_LENGTH);
  };
  const articleText = capArticle(input.metadata.articleText);
  const articleHtml = capArticle(input.metadata.articleHtml);
  const wordCount =
    input.metadata.wordCount !== undefined
      ? Math.max(0, Math.floor(input.metadata.wordCount))
      : articleText !== undefined
        ? articleText.trim().split(/\s+/).filter(Boolean).length
        : undefined;
  const optionalMetadata = (value: string | undefined): string | undefined => {
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim().slice(0, MAX_STRING_LENGTH);
    return trimmed.length > 0 ? trimmed : undefined;
  };
  const byline = optionalMetadata(input.metadata.byline);
  const siteName = optionalMetadata(input.metadata.siteName);
  // Offline archival is a bonus between bookmark fields and reader text: an
  // over-cap snapshot is skipped here with a reason, never rejecting the save.
  const rawArchive = input.metadata.archiveHtml;
  let archiveHtml: string | undefined;
  let archiveTruncatedReason = optionalMetadata(input.metadata.archiveTruncatedReason);
  if (typeof rawArchive === "string" && rawArchive.length > 0) {
    if (new TextEncoder().encode(rawArchive).byteLength <= MAX_ARCHIVE_BYTES) {
      archiveHtml = rawArchive;
      archiveTruncatedReason = undefined;
    } else {
      archiveTruncatedReason = "size_cap_exceeded";
    }
  }
  // M3 — automatic type detection. An explicit override wins; otherwise the
  // pure classifier decides from the URL and the metadata already extracted.
  const detection = overrides.type
    ? { type: overrides.type, reason: "override:user" }
    : detectResourceType({
        url: input.url,
        ogType: input.metadata.ogType,
        twitterCard: input.metadata.twitterCard,
        siteName: input.metadata.siteName,
        hasArticleText: Boolean(input.metadata.articleText),
      });
  const typeNote =
    detection.reason === "fallback:other"
      ? "type:fallback:other"
      : detection.reason === "override:user"
        ? `type:override:${detection.type}`
        : `type:detected:${detection.type}`;
  return captureDraftSchema.parse({
    captureId: input.captureId,
    url: input.url,
    capturedAt: input.capturedAt,
    source: "extension",
    // An empty override keeps the extracted title: the user cleared the field
    // by accident more often than they meant to save a nameless bookmark.
    title: overrides.title || input.metadata.title,
    description: input.metadata.description,
    thumbnailUrl: input.metadata.imageUrl,
    faviconUrl: input.metadata.faviconUrl,
    canonicalUrlHint: input.metadata.canonicalUrl,
    ...(thumbnail === undefined ? {} : { thumbnail }),
    ...(overrides.collectionIds.length > 0 ? { collectionIds: overrides.collectionIds } : {}),
    ...(overrides.tagNames.length > 0 ? { tagNames: overrides.tagNames } : {}),
    ...(overrides.notes === "" ? {} : { notes: overrides.notes }),
    ...(articleText === undefined ? {} : { articleText }),
    ...(articleHtml === undefined ? {} : { articleHtml }),
    ...(byline === undefined ? {} : { byline }),
    ...(siteName === undefined ? {} : { siteName }),
    ...(wordCount === undefined ? {} : { wordCount }),
    ...(archiveHtml === undefined ? {} : { archiveHtml }),
    ...(archiveTruncatedReason === undefined ? {} : { archiveTruncatedReason }),
    type: detection.type,
    extractionNotes: [typeNote],
  });
}
