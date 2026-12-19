/** Shared bridge protocol; browser-independent (no chrome.*). */
import { z } from "zod";
import {
  MAX_ARTICLE_LENGTH,
  RESOURCE_TYPES,
  detectResourceType,
  httpUrlSchema,
  isGitHubRepoLike,
  parseGitHubUrl,
  sanitizeThumbnail,
  thumbnailSchema,
} from "@fluid-deck/core";
import type { ResourceType } from "@fluid-deck/core";
import type { CaptureMetadata } from "./metadata.ts";

export const PROTOCOL = "fluiddeck.capture";
export const PROTOCOL_VERSION = 1;
/** A capture envelope may carry up to 250 KB of article text and HTML each. */
export const MAX_ENVELOPE_BYTES = 640 * 1024;
export const MAX_STRING_LENGTH = 8 * 1024;
export const MAX_ARTICLE_FIELD_LENGTH = MAX_ARTICLE_LENGTH;

export const MESSAGE_TYPES = [
  "capture.deliver",
  "capture.ack",
  "capture.nack",
  "capture.ready",
  /** Pages no longer in the library; drop any stale "Saved" claim in the popup. */
  "library.removed",
  /** Ask which remembered pages still exist; the library is the authority. */
  "library.verify",
  /** Collections synced from the app; optional so older apps keep the default collection. */
  "library.collections",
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
  /** Optional viewport thumbnail; malformed values are dropped so the bookmark still lands. */
  thumbnail: z.preprocess((value) => sanitizeThumbnail(value), thumbnailSchema.optional()),
  faviconUrl: shortString.optional(),
  type: z.enum(RESOURCE_TYPES).optional(),
  collectionIds: z.array(z.uuid()).optional(),
  tagNames: z.array(z.string().min(1).max(200)).optional(),
  notes: shortString.optional(),
  canonicalUrlHint: z.string().max(MAX_STRING_LENGTH).optional(),
  articleText: z.string().max(MAX_ARTICLE_LENGTH).optional(),
  articleHtml: z.string().max(MAX_ARTICLE_LENGTH).optional(),
  byline: shortString.optional(),
  siteName: shortString.optional(),
  wordCount: z.number().int().nonnegative().optional(),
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

export const collectionSummarySchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(200),
});

export const readyPayloadSchema = z.object({
  nonce: z.string().min(1),
  protocolVersion: z.number().int().positive(),
  /** Optional so older apps still send no collections and the popup uses the default. */
  collections: z.array(collectionSummarySchema).max(200).optional(),
});

export const collectionsPayloadSchema = z.object({
  collections: z.array(collectionSummarySchema).max(200),
});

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

/** User input is normalized before it reaches the draft so bad overrides never reject a capture. */
export interface CaptureOverrides {
  title?: string;
  collectionIds?: string[];
  tagNames?: string[];
  notes?: string;
  type?: ResourceType;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TAGS = 10;
const MAX_COLLECTIONS = 20;

/** Never throws; bad values are dropped. */
export function normalizeOverrides(
  overrides: CaptureOverrides | undefined,
): Required<Omit<CaptureOverrides, "type">> & Pick<CaptureOverrides, "type"> {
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

export function createCaptureDraft(input: {
  url: string;
  metadata: CaptureMetadata;
  captureId: string;
  capturedAt: number;
  thumbnail?: string;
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
  // Explicit override wins; otherwise detect from URL and extracted metadata.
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
    // GitHub repo pages use the styled card fallback, never an og:image banner.
    ...(isGitHubRepoLike(parseGitHubUrl(input.url)) || input.metadata.imageUrl === undefined
      ? {}
      : { thumbnailUrl: input.metadata.imageUrl }),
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
    type: detection.type,
    extractionNotes: [typeNote],
  });
}
