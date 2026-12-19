/**
 * Single capture path; a worker has no DOMParser, so metadata comes from the content script. Accepted means durable, never saved.
 */
import { httpUrlSchema, isGitHubRepoLike, parseGitHubUrl } from "@fluid-deck/core";
import { createCaptureDraft, type CaptureOverrides } from "./index.ts";
import { fallbackMetadata, type CaptureMetadata } from "./metadata.ts";
import type { OutboxEntry } from "./outbox.ts";

export const CAPTURE_TRIGGERS = ["context-menu", "command", "popup"] as const;
export type CaptureTrigger = (typeof CAPTURE_TRIGGERS)[number];

/** Extension-internal message; not part of the web bridge protocol. */
export const READ_METADATA_MESSAGE = "fluiddeck:internal:read-metadata";

export type CaptureRejectionReason = "missing-url" | "unsupported-url";

export interface CaptureTarget {
  url?: string;
  tabId?: number;
  /** Optional popup triage applied on top of the extracted metadata. */
  overrides?: CaptureOverrides;
}

export type CaptureResult =
  | {
      status: "accepted";
      trigger: CaptureTrigger;
      captureId: string;
      url: string;
      /** True when metadata fell back; the capture itself is retained. */
      degraded: boolean;
      queueDepth: number;
    }
  | { status: "rejected"; trigger: CaptureTrigger; reason: CaptureRejectionReason; url?: string }
  | {
      status: "failed";
      trigger: CaptureTrigger;
      reason: "outbox-unavailable";
      captureId: string;
      url: string;
      error: unknown;
    };

export interface CaptureServiceOptions {
  extract: (target: { url: string; tabId?: number }) => Promise<CaptureMetadata>;
  /** Viewport thumbnail capture; must never throw, and starts while the tab is active. */
  captureThumbnail?: (target: { url: string; tabId?: number }) => Promise<string | undefined>;
  enqueue: (entry: OutboxEntry) => Promise<void>;
  queueDepth?: () => number;
  now?: () => number;
  createId?: () => string;
}

export interface CaptureService {
  capture(input: CaptureTarget & { trigger: CaptureTrigger }): Promise<CaptureResult>;
}

const EXTRACTION_STATUSES: readonly string[] = ["complete", "partial", "failed"];

/** Structural gate for the content-script response; still an untrusted boundary. */
export function isCaptureMetadata(value: unknown): value is CaptureMetadata {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<CaptureMetadata>;
  return (
    typeof candidate.title === "string" &&
    typeof candidate.status === "string" &&
    EXTRACTION_STATUSES.includes(candidate.status) &&
    Array.isArray(candidate.notes) &&
    candidate.notes.every((note) => typeof note === "string") &&
    (candidate.description === undefined || typeof candidate.description === "string") &&
    (candidate.canonicalUrl === undefined || typeof candidate.canonicalUrl === "string") &&
    (candidate.faviconUrl === undefined || typeof candidate.faviconUrl === "string") &&
    (candidate.imageUrl === undefined || typeof candidate.imageUrl === "string") &&
    (candidate.siteName === undefined || typeof candidate.siteName === "string") &&
    (candidate.articleText === undefined || typeof candidate.articleText === "string") &&
    (candidate.articleHtml === undefined || typeof candidate.articleHtml === "string") &&
    (candidate.byline === undefined || typeof candidate.byline === "string") &&
    (candidate.wordCount === undefined || typeof candidate.wordCount === "number")
  );
}

export function createCaptureService(options: CaptureServiceOptions): CaptureService {
  const {
    extract,
    captureThumbnail,
    enqueue,
    queueDepth = () => 0,
    now = Date.now,
    createId = () => crypto.randomUUID(),
  } = options;

  return {
    async capture({ url, tabId, trigger, overrides }) {
      const candidate = url?.trim();
      if (!candidate) return { status: "rejected", trigger, reason: "missing-url" };
      if (!httpUrlSchema.safeParse(candidate).success) {
        return { status: "rejected", trigger, reason: "unsupported-url", url: candidate };
      }

      // Started alongside extraction: the viewport has to be screenshotted
      // while this tab is still the active one. GitHub repo cards use the
      // styled fallback instead, so they skip the screenshot.
      const skipThumbnail = isGitHubRepoLike(parseGitHubUrl(candidate));
      const thumbnailPromise =
        captureThumbnail === undefined || skipThumbnail
          ? Promise.resolve(undefined)
          : captureThumbnail({ url: candidate, tabId }).catch(() => undefined);

      // Started immediately after the screenshot call (not awaited) so the
      // thumbnail's capture/encode can never gate, cancel or overwrite the
      // page's own title/description/favicon.
      const extractionPromise = (async (): Promise<CaptureMetadata> => {
        // The extractor never throws by contract; a throw here still degrades
        // rather than dropping an otherwise valid capture.
        try {
          return await extract({ url: candidate, tabId });
        } catch {
          return fallbackMetadata(candidate);
        }
      })();

      const metadata = await extractionPromise;
      const thumbnail = await thumbnailPromise;

      const captureId = createId();
      const draft = createCaptureDraft({
        url: candidate,
        metadata,
        captureId,
        capturedAt: now(),
        thumbnail,
        overrides,
      });

      try {
        await enqueue({ captureId, payload: draft });
      } catch (error) {
        // Storage refused the write: nothing is queued, so nothing is saved.
        return {
          status: "failed",
          trigger,
          reason: "outbox-unavailable",
          captureId,
          url: candidate,
          error,
        };
      }

      return {
        status: "accepted",
        trigger,
        captureId,
        url: candidate,
        degraded: metadata.status !== "complete",
        queueDepth: queueDepth(),
      };
    },
  };
}
