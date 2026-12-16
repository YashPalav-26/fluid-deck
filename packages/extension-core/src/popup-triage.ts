/** Pure popup view decisions, kept apart from DOM and timing so they can be tested without a browser. */
import type { PageCaptureStatus } from "./popup-status.ts";

export const DEFAULT_COLLECTION_NAME = "Capture inbox";

export const DEFAULT_COLLECTION_ID = "";

export interface CollectionSummary {
  id: string;
  name: string;
}

export interface CollectionOption {
  id: string;
  name: string;
}

/** Default option is always first so the picker works before collections sync. */
export function collectionOptions(collections: readonly CollectionSummary[]): CollectionOption[] {
  const options: CollectionOption[] = [
    { id: DEFAULT_COLLECTION_ID, name: DEFAULT_COLLECTION_NAME },
  ];
  const seen = new Set<string>();
  const sorted = [...collections].sort((a, b) => a.name.localeCompare(b.name));
  for (const collection of sorted) {
    if (collection.id === DEFAULT_COLLECTION_ID || seen.has(collection.id)) continue;
    seen.add(collection.id);
    options.push({ id: collection.id, name: collection.name });
  }
  return options;
}

export type BadgeTone = "neutral" | "accent";

export interface DuplicateDecision {
  badge: string;
  tone: BadgeTone;
  cta: string;
  duplicate: boolean;
}

/** Only an acknowledged capture counts as saved; queued captures still read as new. */
export function duplicateDecision(status: PageCaptureStatus): DuplicateDecision {
  if (status.kind === "saved") {
    return { badge: "Saved", tone: "accent", cta: "Update / Save copy", duplicate: true };
  }
  return { badge: "New", tone: "neutral", cta: "Save page", duplicate: false };
}

export const OPEN_APP_LABEL = "Open Fluid Deck";

/** Accepted means durable; "Sent" only means a tab took it, not saved. */
export function acceptedCaptureNotice(appReachable: boolean): string {
  return appReachable ? "Sent to Fluid Deck" : "Queued in outbox — open Fluid Deck tab to sync";
}

export interface SaveButtonState {
  label: string;
  disabled: boolean;
  openApp: boolean;
}

/** Saved pages offer copy; queued captures offer opening the app tab, never a spinning save. */
export function saveButtonState(
  status: PageCaptureStatus,
  options: { submitted: boolean; blocked: boolean },
): SaveButtonState {
  if (options.blocked) return { label: "Save page", disabled: true, openApp: false };
  if (status.kind === "saved") {
    return {
      label: options.submitted ? "Saved ✓" : duplicateDecision(status).cta,
      disabled: false,
      openApp: false,
    };
  }
  if (status.kind === "queued" || status.kind === "saving" || status.kind === "retrying") {
    return { label: OPEN_APP_LABEL, disabled: false, openApp: true };
  }
  return { label: "Save page", disabled: false, openApp: false };
}
