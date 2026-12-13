/**
 * EXT-009 — a queued capture leaves the popup's "Saving…" state.
 *
 * The popup showed "Saving…" for as long as a record stayed in the outbox,
 * which is forever when no app tab is open. A durable capture must instead say
 * where it went and offer the one action that moves it: the app tab.
 */
import { describe, expect, it } from "vitest";
import { acceptedCaptureNotice, saveButtonState } from "@fluid-deck/extension-core/popup";
import type { PageCaptureStatus } from "@fluid-deck/extension-core/popup";

const QUEUED: PageCaptureStatus = { kind: "queued", captureId: "c1", position: 1 };
const RETRYING: PageCaptureStatus = {
  kind: "retrying",
  captureId: "c1",
  attempts: 6,
  nextRetryAt: 0,
};

describe("queued capture", () => {
  it("offers the app instead of a stuck spinner", () => {
    for (const status of [QUEUED, RETRYING]) {
      const button = saveButtonState(status, { submitted: true, blocked: false });
      expect(button.label).toBe("Open Fluid Deck");
      expect(button.openApp).toBe(true);
      expect(button.disabled).toBe(false);
    }
  });

  it("says the capture is queued when no app tab is open", () => {
    expect(acceptedCaptureNotice(false)).toBe("Queued in outbox — open Fluid Deck tab to sync");
  });

  it("says the capture was sent when an app tab is open", () => {
    expect(acceptedCaptureNotice(true)).toBe("Sent to Fluid Deck");
  });
});
