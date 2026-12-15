/**
 * EXT-004 — web app capture inbox (hop 3).
 *
 * Receives `capture.deliver` envelopes from the content-script relay, proves
 * they belong to this tab load (origin + source + per-load nonce + envelope
 * schema), writes through the existing Dexie repository, and **only after the
 * transaction commits** posts `capture.ack`. Nothing is acked on a failed or
 * partial write.
 *
 * Idempotency has two layers, both already owned by the repository:
 * - `captureId` becomes `resources.id` (replay of the same capture);
 * - `canonicalUrl` is a unique index (same page captured twice).
 * A duplicate delivery therefore acks `outcome: "duplicate"` and creates no
 * second resource. There is deliberately no in-memory replay cache.
 *
 * Not here: retry loops, queue state, thumbnail probing, or metadata
 * extraction. Those belong to the extension core and the resource card.
 */
import {
  canonicalizeUrl,
  detectResourceType,
  httpUrlSchema,
  isThumbnailDataUrl,
  MAX_EXTRACTION_NOTES,
} from "@fluid-deck/core";
import type { Resource, ResourcePatch, ResourceType } from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import type { CreateResourceResult } from "../repositories/resources.ts";
import {
  createResourceWithMembers,
  restoreResource,
  updateResource,
} from "../repositories/resources.ts";
import { syncResource } from "../services/search.ts";
import { saveResourceArticle } from "../repositories/articles.ts";
import { saveResourceArchive } from "../repositories/archives.ts";
import { getPreference } from "../repositories/preferences.ts";
import { RepositoryError } from "../repositories/errors.ts";
import {
  MAX_ENVELOPE_BYTES,
  PERMANENT_NACK_CODES,
  PROTOCOL,
  PROTOCOL_VERSION,
  isSupportedVersion,
  librarySettingsPayloadSchema,
  libraryVerifyPayloadSchema,
  parseCaptureDraft,
  parseEnvelope,
  type CaptureDraft,
  type Envelope,
  type MessageType,
  type NackCode,
} from "./contract.ts";

/** Per-tab-load binding. sessionStorage survives reloads, matching the relay. */
export const NONCE_STORAGE_KEY = "fluid-deck:bridge-nonce";

/** Matches `libraryRemovedPayloadSchema`; a batch larger than this is trimmed. */
const MAX_REMOVED_URLS = 20;

/** Structural view of the browser window; lets tests inject a fake surface. */
export interface InboxWindow {
  location: { origin: string };
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  postMessage(message: unknown, targetOrigin: string): void;
}

type NonceStorage = Pick<Storage, "getItem" | "setItem">;

export interface InboxOptions {
  database: FluidDeckDatabase;
  windowRef?: InboxWindow;
  sessionStorageRef?: NonceStorage | null;
  now?: () => number;
  createNonce?: () => string;
  /** Test seam only; production uses the real transactional repository. */
  persist?: (draft: CaptureDraft) => Promise<CreateResourceResult>;
  /** Called after a commit so the UI can invalidate its query cache. */
  onCommitted?: (result: CreateResourceResult) => void;
}

export interface InboxHandle {
  readonly nonce: string;
  stop(): void;
}

function defaultWindow(): InboxWindow {
  return window as unknown as InboxWindow;
}

function defaultSessionStorage(): NonceStorage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

function serializedBytes(value: unknown): number | null {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength;
  } catch {
    return null;
  }
}

function safeOptionalUrl(value: string | undefined): string {
  return value !== undefined && httpUrlSchema.safeParse(value).success ? value : "";
}

/**
 * Builds one outbound envelope. `meta.nonce` binds it to this tab load; the
 * relay drops anything without the nonce it installed from `capture.ready`.
 */
function buildEnvelope(
  type: MessageType,
  captureId: string,
  payload: Record<string, unknown>,
  nonce: string,
  sentAt: number,
): Envelope {
  return {
    protocol: PROTOCOL,
    protocolVersion: PROTOCOL_VERSION,
    type,
    messageId: crypto.randomUUID(),
    captureId,
    sentAt,
    senderRole: "webapp",
    payload,
    meta: { nonce },
  };
}

export interface NotifyLibraryRemovedOptions {
  windowRef?: InboxWindow;
  sessionStorageRef?: NonceStorage | null;
  now?: () => number;
}

/** Mirrors a preference to the extension only when this tab load has a nonce. */
export function notifyArchiveSnapshotsPreference(
  enabled: boolean,
  options: NotifyLibraryRemovedOptions = {},
): boolean {
  const payload = librarySettingsPayloadSchema.safeParse({ archiveSnapshotsEnabled: enabled });
  if (!payload.success) return false;
  const windowRef = options.windowRef ?? defaultWindow();
  const storage =
    options.sessionStorageRef === undefined ? defaultSessionStorage() : options.sessionStorageRef;
  let nonce = "";
  try {
    nonce = storage?.getItem(NONCE_STORAGE_KEY) ?? "";
  } catch {
    nonce = "";
  }
  if (nonce === "") return false;
  const now = options.now ?? (() => Date.now());
  windowRef.postMessage(
    buildEnvelope("library.settings", crypto.randomUUID(), payload.data, nonce, now()),
    windowRef.location.origin,
  );
  return true;
}

/**
 * Tells the extension that these pages are no longer in the library, so its
 * popup stops reporting them as "Saved". Best effort: without a relay nonce
 * (this tab load never announced readiness, or no extension is installed) the
 * message is simply not posted — the library itself is already updated.
 */
export function notifyLibraryRemoved(
  urls: readonly string[],
  options: NotifyLibraryRemovedOptions = {},
): boolean {
  const targets = urls.filter((url) => url !== "").slice(0, MAX_REMOVED_URLS);
  if (targets.length === 0) return false;
  const windowRef = options.windowRef ?? defaultWindow();
  const storage =
    options.sessionStorageRef === undefined ? defaultSessionStorage() : options.sessionStorageRef;
  let nonce = "";
  try {
    nonce = storage?.getItem(NONCE_STORAGE_KEY) ?? "";
  } catch {
    // Privacy mode: no shared nonce, so nothing can be forwarded.
    nonce = "";
  }
  if (nonce === "") return false;
  const now = options.now ?? (() => Date.now());
  windowRef.postMessage(
    buildEnvelope("library.removed", crypto.randomUUID(), { urls: targets }, nonce, now()),
    windowRef.location.origin,
  );
  return true;
}

/**
 * The captured thumbnail crosses the bridge as a bounded data URL. A malformed
 * or oversized one is dropped here, at the boundary: the bookmark still lands,
 * it just has no captured image.
 */
function safeThumbnail(value: string | undefined): string {
  return value !== undefined && isThumbnailDataUrl(value) ? value : "";
}

/**
 * True when the stored title says nothing the page says: empty, or the URL the
 * page was saved from. A bookmark captured before metadata extraction landed
 * carries its own address as a title.
 */
function isPlaceholderTitle(title: string, draft: CaptureDraft): boolean {
  const value = title.trim();
  if (value === "") return true;
  if (value === draft.url) return true;
  try {
    return canonicalizeUrl(value) === canonicalizeUrl(draft.url);
  } catch {
    // A human title is not a URL; keep it.
    return false;
  }
}

/**
 * A re-capture of a page already in the library is the only way an old row can
 * gain what it never had: the viewport screenshot and the metadata that was not
 * collected then. Only empty fields are filled — nothing the user may have
 * edited is overwritten, and an existing capture is never replaced.
 */
export function backfillPatch(existing: Resource, draft: CaptureDraft): ResourcePatch {
  const patch: ResourcePatch = {};

  const thumbnail = safeThumbnail(draft.thumbnail);
  if (!existing.thumbnail && thumbnail !== "") patch.thumbnail = thumbnail;

  if (!existing.description && draft.description) patch.description = draft.description;

  const faviconUrl = safeOptionalUrl(draft.faviconUrl);
  if (!existing.faviconUrl && faviconUrl !== "") patch.faviconUrl = faviconUrl;

  const thumbnailUrl = safeOptionalUrl(draft.thumbnailUrl);
  if (!existing.thumbnailUrl && thumbnailUrl !== "") patch.thumbnailUrl = thumbnailUrl;

  if (draft.title && isPlaceholderTitle(existing.title, draft)) patch.title = draft.title;

  // A row saved before type detection landed carries `other`. A re-capture
  // upgrades it unless the user chose the type themselves.
  const overridden = existing.extractionNotes.some((note) => note.startsWith("type:override:"));
  if (existing.type === "other" && !overridden) {
    const { type } = resolveDraftType(draft);
    if (type !== "other") patch.type = type;
  }

  return patch;
}

/**
 * The type and its note for a delivered draft. An explicit type from the
 * extension wins; a missing type (an older extension build or a queued draft)
 * or an `other` fallback is classified here from the URL, so the saved page
 * gets a real type even when the extension only sent the URL.
 */
export function resolveDraftType(draft: CaptureDraft): { type: ResourceType; notes: string[] } {
  const incoming = draft.extractionNotes ?? [];
  const kept = incoming.filter(
    (note) => !note.startsWith("type:detected:") && !note.startsWith("type:fallback:"),
  );
  const overridden = kept.some((note) => note.startsWith("type:override:"));

  if (draft.type !== undefined && draft.type !== "other") {
    const notes = overridden ? kept : [...kept, `type:detected:${draft.type}`];
    return { type: draft.type, notes: notes.slice(0, MAX_EXTRACTION_NOTES) };
  }
  if (overridden) return { type: "other", notes: kept };

  const detection = detectResourceType({ url: draft.url, siteName: draft.siteName });
  const note =
    detection.type === "other" ? "type:fallback:other" : `type:detected:${detection.type}`;
  return {
    type: detection.type,
    notes: [...kept, note].slice(0, MAX_EXTRACTION_NOTES),
  };
}

function toResourceInput(draft: CaptureDraft) {
  const { type, notes } = resolveDraftType(draft);
  return {
    url: draft.url,
    title: draft.title,
    description: draft.description ?? "",
    // Both are optional URLs in the domain model; an unsafe value is dropped
    // rather than rejecting an otherwise valid capture.
    thumbnailUrl: safeOptionalUrl(draft.thumbnailUrl),
    thumbnail: safeThumbnail(draft.thumbnail),
    faviconUrl: safeOptionalUrl(draft.faviconUrl),
    type,
    source: "extension" as const,
    notes: draft.notes ?? "",
    extractionNotes: notes,
  };
}

function errorName(error: unknown): string {
  if (typeof error === "object" && error !== null && "name" in error) {
    return String((error as { name: unknown }).name);
  }
  return "";
}

function classifyFailure(error: unknown): NackCode {
  const name = errorName(error);
  if (name === "QuotaExceededError") return "quota";
  if (name === "DatabaseClosedError" || name === "InvalidStateError") return "db_unavailable";
  if (error instanceof RepositoryError) {
    return error.code === "VALIDATION" || error.code === "CONSTRAINT"
      ? "invalid_payload"
      : "transient";
  }
  return "transient";
}

function initialNonce(storage: NonceStorage | null, createNonce: () => string): string {
  try {
    const stored = storage?.getItem(NONCE_STORAGE_KEY);
    if (stored) return stored;
  } catch {
    // Storage can throw in privacy modes; fall back to memory-only.
  }
  const nonce = createNonce();
  try {
    storage?.setItem(NONCE_STORAGE_KEY, nonce);
  } catch {
    // See above.
  }
  return nonce;
}

export function startInbox(options: InboxOptions): InboxHandle {
  const windowRef = options.windowRef ?? defaultWindow();
  const origin = windowRef.location.origin;
  const now = options.now ?? (() => Date.now());
  const createNonce = options.createNonce ?? (() => crypto.randomUUID());
  const nonce = initialNonce(
    options.sessionStorageRef === undefined ? defaultSessionStorage() : options.sessionStorageRef,
    createNonce,
  );

  const persist =
    options.persist ??
    ((draft: CaptureDraft) =>
      createResourceWithMembers(
        options.database,
        toResourceInput(draft),
        { collectionIds: draft.collectionIds, tagNames: draft.tagNames },
        { id: draft.captureId, dropMissingMembers: true },
      ));

  const post = (type: MessageType, captureId: string, payload: Record<string, unknown>) => {
    windowRef.postMessage(buildEnvelope(type, captureId, payload, nonce, now()), origin);
  };

  // Acks/nacks are statements about a database state, so the code travels in
  // the payload and `permanent` follows the approved NACK table.
  const nack = (captureId: string, code: NackCode) => {
    post("capture.nack", captureId, {
      captureId,
      code,
      permanent: PERMANENT_NACK_CODES.includes(code),
    });
  };

  /**
   * Answers the extension's "are these pages still in your library?" question
   * with the same notice a deletion produces, so a stale "Saved" note heals on
   * the next app load instead of persisting until the page is deleted again.
   */
  const verifyLibrary = async (payload: Record<string, unknown>) => {
    const parsed = libraryVerifyPayloadSchema.safeParse(payload);
    if (!parsed.success) return;
    const gone: string[] = [];
    for (const url of parsed.data.urls) {
      let canonical: string;
      try {
        canonical = canonicalizeUrl(url);
      } catch {
        continue;
      }
      const row = await options.database.resources.where("canonicalUrl").equals(canonical).first();
      if (!row || row.deletedAt !== null) gone.push(url);
    }
    if (gone.length > 0) post("library.removed", crypto.randomUUID(), { urls: gone });
  };

  const commit = async (captureId: string, draft: CaptureDraft) => {
    try {
      const result = await persist(draft);
      // A trashed bookmark still owns its canonical URL, so a re-capture of
      // the same page resolves to it. Saving a page means it is in the library
      // again, so the trashed row is restored instead of staying hidden.
      let resource =
        result.duplicate && result.resource.deletedAt !== null
          ? await restoreResource(options.database, result.resource.id)
          : result.resource;
      if (result.duplicate) {
        // Re-saving an old bookmark upgrades it. A backfill failure must not
        // turn a successful delivery into a NACK the extension would retry, so
        // the row is kept as it was and the capture is still acked.
        const patch = backfillPatch(resource, draft);
        if (Object.keys(patch).length > 0) {
          resource = await updateResource(options.database, resource.id, patch).catch(
            () => resource,
          );
        }
      }
      // Reader metadata lives beside the resource so the grid stays light.
      // A failed article write never turns a saved bookmark into a NACK.
      if (
        draft.articleText !== undefined ||
        draft.articleHtml !== undefined ||
        draft.byline !== undefined ||
        draft.siteName !== undefined
      ) {
        await saveResourceArticle(options.database, resource.id, {
          ...(draft.articleText === undefined ? {} : { articleText: draft.articleText }),
          ...(draft.articleHtml === undefined ? {} : { articleHtml: draft.articleHtml }),
          ...(draft.byline === undefined ? {} : { byline: draft.byline }),
          ...(draft.siteName === undefined ? {} : { siteName: draft.siteName }),
          ...(draft.wordCount === undefined ? {} : { wordCount: draft.wordCount }),
        }).catch(() => undefined);
      }
      // Offline snapshot lives in its own 1:1 store. A storage failure never
      // turns a committed bookmark into a NACK.
      if (typeof draft.archiveHtml === "string" && draft.archiveHtml !== "") {
        await saveResourceArchive(options.database, resource.id, {
          htmlSnapshot: draft.archiveHtml,
          sourceUrl: resource.url,
        }).catch(() => undefined);
      }
      post("capture.ack", captureId, {
        captureId,
        outcome: result.duplicate ? "duplicate" : "created",
        resourceId: resource.id,
        ...(result.duplicate ? { duplicateOf: resource.id } : {}),
      });
      options.onCommitted?.({ ...result, resource });
      void syncResource(options.database, resource);
    } catch (error) {
      // Never ack a failed write: the extension keeps the draft and retries.
      nack(captureId, classifyFailure(error));
    }
  };

  const handler = (event: MessageEvent) => {
    try {
      if (event.source !== windowRef) return;
      if (event.origin !== origin) return;

      const envelope = parseEnvelope(event.data);
      if (!envelope.success) return;
      const message = envelope.data;
      if (message.senderRole !== "extension") return;
      if (message.type !== "capture.deliver" && message.type !== "library.verify") return;
      // No nonce, no reply: an unbound message is untrusted, not merely invalid.
      if (nonce === "" || message.meta?.nonce !== nonce) return;

      if (!isSupportedVersion(message.protocolVersion)) {
        // A version mismatch is only a capture failure; a verify just expires.
        if (message.type === "capture.deliver") nack(message.captureId, "version");
        return;
      }

      if (message.type === "library.verify") {
        void verifyLibrary(message.payload);
        return;
      }

      const bytes = serializedBytes(event.data);
      if (bytes === null) {
        nack(message.captureId, "invalid_payload");
        return;
      }
      if (bytes > MAX_ENVELOPE_BYTES) {
        nack(message.captureId, "payload_too_large");
        return;
      }

      const draft = parseCaptureDraft(message.payload);
      if (!draft.success) {
        const candidate = message.payload.url;
        const code: NackCode =
          typeof candidate === "string" && !httpUrlSchema.safeParse(candidate).success
            ? "invalid_url"
            : "invalid_payload";
        nack(message.captureId, code);
        return;
      }
      if (draft.data.captureId !== message.captureId) {
        nack(message.captureId, "invalid_payload");
        return;
      }

      void commit(message.captureId, draft.data);
    } catch {
      // A malformed event must never take down the app shell.
    }
  };

  windowRef.addEventListener("message", handler);

  // Announce readiness once per load, after the listener exists. `captureId`
  // is unused for ready but required by the envelope contract.
  post("capture.ready", crypto.randomUUID(), {
    nonce,
    protocolVersion: PROTOCOL_VERSION,
  });

  // Mirror the archive preference before any capture is triggered; default
  // false either way, so a failed read leaves the extension off.
  void getPreference(options.database, "archiveSnapshotsEnabled")
    .then((value) => {
      post("library.settings", crypto.randomUUID(), {
        archiveSnapshotsEnabled: value === "true",
      });
    })
    .catch(() => undefined);

  // The extension's popup files captures into collections, so it needs to
  // know which ones exist. Best effort: when this never arrives the popup
  // keeps the default collection, and the capture still lands.
  void options.database.collections
    .toArray()
    .then((collections) => {
      post("library.collections", crypto.randomUUID(), {
        collections: collections.map((collection) => ({
          id: collection.id,
          name: collection.name,
        })),
      });
    })
    .catch(() => undefined);

  return {
    nonce,
    stop() {
      windowRef.removeEventListener("message", handler);
    },
  };
}
