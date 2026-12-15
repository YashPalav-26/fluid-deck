/**
 * EXT-009 — the popup's runtime surface.
 *
 * The popup has to paint fast, so it imports from here instead of the
 * protocol barrel: the decisions, the domain cover and the status model, with
 * no protocol schemas and no zod. The barrel stays the full contract for the
 * background and the web app; this is the narrow door the popup uses.
 */
export * from "./popup-triage.ts";
export * from "./domain-cover.ts";
export {
  derivePageCaptureStatus,
  summarizeOutbox,
  OUTBOX_STORAGE_KEY,
  SAVED_CAPTURES_STORAGE_KEY,
  FAILED_CAPTURES_STORAGE_KEY,
  COLLECTIONS_STORAGE_KEY,
  ARCHIVE_SNAPSHOTS_STORAGE_KEY,
  POPUP_CAPTURE_MESSAGE,
  POPUP_PREVIEW_MESSAGE,
  POPUP_BRIDGE_STATUS_MESSAGE,
} from "./popup-status.ts";
export type { PageCaptureStatus, SavedCaptureEntry, FailedCaptureEntry } from "./popup-status.ts";
export type { OutboxRecord } from "./outbox.ts";
export type { CaptureOverrides } from "./index.ts";
