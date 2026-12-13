/**
 * EXT-009 — the popup's pure view decisions.
 *
 * The popup controller owns DOM and timing; this module owns the wording and
 * the rules behind it, so the behaviour that matters (a page that is already
 * saved reads differently from a new one) can be checked without a browser.
 */
import type { PageCaptureStatus } from "./popup-status.ts";

/** The destination every capture lands in when the user files it nowhere. */
export const DEFAULT_COLLECTION_NAME = "Capture inbox";

/** The id of the default option: no collection, i.e. the capture inbox. */
export const DEFAULT_COLLECTION_ID = "";

/** A collection the bridge has synced, as the popup needs it. */
export interface CollectionSummary {
  id: string;
  name: string;
}

export interface CollectionOption {
  id: string;
  name: string;
}

/**
 * The collection options the picker offers. The default is always first and
 * always present: when the bridge has not synced a collection list yet, the
 * picker still works and the capture still lands somewhere sensible.
 */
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
  /** The badge on the preview card. */
  badge: string;
  tone: BadgeTone;
  /** The label of the primary call to action. */
  cta: string;
  /** True when this page is already in the library. */
  duplicate: boolean;
}

/**
 * Whether the page is already saved, and what the popup says about it. Only
 * an acknowledged capture counts as saved — a queued or retrying capture is
 * not in the library yet, so it still reads as new.
 */
export function duplicateDecision(status: PageCaptureStatus): DuplicateDecision {
  if (status.kind === "saved") {
    return { badge: "Saved", tone: "accent", cta: "Update / Save copy", duplicate: true };
  }
  return { badge: "New", tone: "neutral", cta: "Save page", duplicate: false };
}

/** The secondary action a queued capture offers while it waits for the app. */
export const OPEN_APP_LABEL = "Open Fluid Deck";

/**
 * What the popup says about a capture the background has just accepted (the
 * record is durable). "Sent" only means an open app tab took the delivery;
 * the ACK is still the only thing that makes a page "saved".
 */
export function acceptedCaptureNotice(appReachable: boolean): string {
  return appReachable ? "Sent to Fluid Deck" : "Queued in outbox — open Fluid Deck tab to sync";
}

export interface SaveButtonState {
  label: string;
  disabled: boolean;
  /** The button opens the app tab instead of capturing the page again. */
  openApp: boolean;
}

/**
 * The primary button's label and enabled state. A page that is already saved
 * offers the copy instead of a second save.
 *
 * A capture that left the popup is durable: it is in the outbox and no amount
 * of waiting in the popup moves it. So the button never spins on "Saving…" —
 * it offers the one action that does move the queue, opening the app tab.
 */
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
