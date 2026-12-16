/** Read-only popup status derived from durable outbox records plus saved/failed registries; owns no transitions. */
import { canonicalizeUrl } from "@fluid-deck/core/url";
import type { CaptureResult, CaptureTrigger } from "./capture.ts";
import type { OutboxRecord } from "./outbox.ts";

export const OUTBOX_STORAGE_KEY = "fluid-deck:outbox";

export const SAVED_CAPTURES_STORAGE_KEY = "fluid-deck:saved-captures";
export const FAILED_CAPTURES_STORAGE_KEY = "fluid-deck:failed-captures";

/** Last collection list synced from the app; empty means not synced yet. */
export const COLLECTIONS_STORAGE_KEY = "fluid-deck:collections";

/** Popup → background capture request; extension-internal, never part of the web bridge. */
export const POPUP_CAPTURE_MESSAGE = "fluiddeck:popup:capture";

/** Popup → background viewport preview request; extension-internal. */
export const POPUP_PREVIEW_MESSAGE = "fluiddeck:popup:preview";

/** Popup → background bridge status request; extension-internal. */
export const POPUP_BRIDGE_STATUS_MESSAGE = "fluiddeck:popup:bridge-status";

/** Serialisable result shape; `error` becomes a plain message. */
export interface PopupCaptureResult {
  status: "accepted" | "rejected" | "failed";
  trigger: CaptureTrigger;
  captureId?: string;
  url?: string;
  degraded?: boolean;
  queueDepth?: number;
  reason?: string;
  errorMessage?: string;
}

export function toPopupCaptureResult(result: CaptureResult): PopupCaptureResult {
  if (result.status === "accepted") {
    return {
      status: "accepted",
      trigger: result.trigger,
      captureId: result.captureId,
      url: result.url,
      degraded: result.degraded,
      queueDepth: result.queueDepth,
    };
  }
  if (result.status === "rejected") {
    return { status: "rejected", trigger: result.trigger, reason: result.reason, url: result.url };
  }
  return {
    status: "failed",
    trigger: result.trigger,
    reason: result.reason,
    captureId: result.captureId,
    url: result.url,
    errorMessage: result.error instanceof Error ? result.error.message : String(result.error),
  };
}

export interface SavedCaptureEntry {
  captureId: string;
  url: string;
  canonicalUrlHint?: string;
  /** ACK arrival time (accepted boundary for "Saved"). */
  savedAt: number;
}

export interface FailedCaptureEntry {
  captureId: string;
  url?: string;
  code?: string;
  at: number;
}

/** One kind per user-facing state; only an acknowledged capture counts as saved. */
export type PageCaptureStatus =
  | { kind: "not-captured" }
  | { kind: "queued"; captureId: string; position: number }
  | {
      /** An attempt is in flight. At best "saving"; never "saved". */
      kind: "saving";
      captureId: string;
    }
  | {
      /** Durable retry scheduled after a timeout or transient nack. */
      kind: "retrying";
      captureId: string;
      attempts: number;
      nextRetryAt?: number;
    }
  | { kind: "saved"; captureId: string; savedAt: number }
  | {
      /** Permanent nack (record discarded) or an outbox storage failure. */
      kind: "failed";
      captureId?: string;
      reason: string;
      code?: string;
    };

const MAX_REGISTRY_ENTRIES = 40;

function captureUrl(item: Record<string, unknown>): string | undefined {
  return typeof item.url === "string" ? item.url : undefined;
}

function captureCanonical(item: Record<string, unknown>): string | undefined {
  const value = item.canonicalUrlHint;
  return typeof value === "string" ? value : undefined;
}

/** Same page when either side's URL or canonical hint matches exactly or canonically. */
function samePage(pageUrl: string, payload: Record<string, unknown>): boolean {
  const url = captureUrl(payload);
  const canonical = captureCanonical(payload);
  if (pageUrl === url || pageUrl === canonical) return true;
  // Tracking params/`#fragment` differences count as the same library page.
  const pageCanonical = canonicalUrlHint(pageUrl);
  return (
    pageCanonical !== undefined &&
    (pageCanonical === url ||
      pageCanonical === canonical ||
      canonicalUrlHint(url) === pageCanonical ||
      canonicalUrlHint(canonical) === pageCanonical)
  );
}

function canonicalUrlHint(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  try {
    return canonicalizeUrl(url);
  } catch {
    return undefined;
  }
}

function classifyRecord(record: OutboxRecord, position: number): PageCaptureStatus {
  const captureId = record.captureId;
  if (record.status === "waiting") {
    return {
      kind: "retrying",
      captureId,
      attempts: record.attempts,
      nextRetryAt: record.nextAttemptAt > 0 ? record.nextAttemptAt : undefined,
    };
  }
  if (record.attempts > 0) {
    // An attempt is armed on the durable record: in flight, best case.
    return { kind: "saving", captureId };
  }
  return { kind: "queued", captureId, position };
}

export interface DerivePageStatusInput {
  pageUrl?: string;
  records: OutboxRecord[];
  saved: SavedCaptureEntry[];
  failed: FailedCaptureEntry[];
}

/** Outbox record (newest first), then saved/failed exit entry, else not captured. */
export function derivePageCaptureStatus(input: DerivePageStatusInput): PageCaptureStatus {
  const { pageUrl, records, saved, failed } = input;
  if (!pageUrl) return { kind: "not-captured" };

  // Newest record for this URL wins: it is what a repeat trigger produced.
  let newest: OutboxRecord | undefined;
  let position = 0;
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    if (record === undefined) continue;
    const payload = record.payload as Record<string, unknown>;
    if (!samePage(pageUrl, payload)) continue;
    if (newest === undefined || (record.createdAt ?? 0) > (newest.createdAt ?? 0)) {
      newest = record;
      position = index + 1;
    }
  }

  if (newest) return classifyRecord(newest, position);

  const exits: Array<{ kind: PageCaptureStatus; stamp: number }> = [
    ...failed
      .filter((f) => f.url === pageUrl)
      .map((f) => ({
        stamp: f.at,
        kind: {
          kind: "failed",
          captureId: f.captureId,
          reason: "delivery-rejected",
          code: f.code,
        } as PageCaptureStatus,
      })),
    ...saved
      .filter((s) => samePage(pageUrl, s as unknown as Record<string, unknown>))
      .map((s) => ({
        stamp: s.savedAt,
        kind: { kind: "saved", captureId: s.captureId, savedAt: s.savedAt } as PageCaptureStatus,
      })),
  ];
  if (exits.length === 0) return { kind: "not-captured" };
  // Newest exit wins: a recaptured saved page shows as saved, and the reverse shows as failed.
  exits.sort((a, b) => b.stamp - a.stamp);
  const latest = exits[0];
  return latest ? latest.kind : { kind: "not-captured" };
}

export function summarizeOutbox(records: OutboxRecord[]): { pending: number; retrying: number } {
  let pending = 0;
  let retrying = 0;
  for (const record of records) {
    if (record.status === "waiting") retrying++;
    else pending++;
  }
  return { pending, retrying };
}

function mergeRegistry<T extends { captureId: string } & { savedAt?: number; at?: number }>(
  entry: T,
  existing: T[],
  limit: number,
): T[] {
  const withoutId = existing.filter((item) => item.captureId !== entry.captureId);
  return [{ ...entry }, ...withoutId]
    .sort((a, b) => (b.savedAt ?? b.at ?? 0) - (a.savedAt ?? a.at ?? 0))
    .slice(0, limit);
}

export function addSavedCapture(
  entry: SavedCaptureEntry,
  existing: SavedCaptureEntry[],
  limit = MAX_REGISTRY_ENTRIES,
): SavedCaptureEntry[] {
  return mergeRegistry(entry, existing, limit);
}

/** Drops saved entries for pages the library no longer holds; this registry is a cache, not the authority. */
export function removeSavedCaptures(
  urls: readonly string[],
  existing: SavedCaptureEntry[],
): SavedCaptureEntry[] {
  const targets = urls.filter((url) => url !== "");
  if (targets.length === 0) return existing;
  return existing.filter(
    (entry) => !targets.some((url) => samePage(url, entry as unknown as Record<string, unknown>)),
  );
}

export function addFailedCapture(
  entry: FailedCaptureEntry,
  existing: FailedCaptureEntry[],
  limit = MAX_REGISTRY_ENTRIES,
): FailedCaptureEntry[] {
  return mergeRegistry(entry, existing, limit);
}
