/** Narrow popup imports: status decisions and domain cover without protocol schemas or zod. */
export * from "./popup-triage.ts";
export * from "./domain-cover.ts";
export {
  derivePageCaptureStatus,
  summarizeOutbox,
  OUTBOX_STORAGE_KEY,
  SAVED_CAPTURES_STORAGE_KEY,
  FAILED_CAPTURES_STORAGE_KEY,
  COLLECTIONS_STORAGE_KEY,
  POPUP_CAPTURE_MESSAGE,
  POPUP_PREVIEW_MESSAGE,
  POPUP_BRIDGE_STATUS_MESSAGE,
} from "./popup-status.ts";
export type { PageCaptureStatus, SavedCaptureEntry, FailedCaptureEntry } from "./popup-status.ts";
export type { OutboxRecord } from "./outbox.ts";
export type { CaptureOverrides } from "./index.ts";
