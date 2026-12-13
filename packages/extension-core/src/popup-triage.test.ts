/**
 * EXT-009 - the popup's view decisions.
 *
 * Three things the popup must get right, with no browser involved:
 *
 *   - a page that is already in the library reads differently from a new one;
 *   - a capture that has not been synced yet still offers a destination;
 *   - the save button says what is actually happening.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_COLLECTION_ID,
  DEFAULT_COLLECTION_NAME,
  collectionOptions,
  duplicateDecision,
  acceptedCaptureNotice,
  saveButtonState,
} from "./popup-triage.ts";
import { normalizeOverrides } from "./index.ts";
import type { PageCaptureStatus } from "./popup-status.ts";

const NOT_CAPTURED: PageCaptureStatus = { kind: "not-captured" };
const SAVED: PageCaptureStatus = { kind: "saved", captureId: "c1", savedAt: 1 };
const QUEUED: PageCaptureStatus = { kind: "queued", captureId: "c1", position: 1 };
const RETRYING: PageCaptureStatus = { kind: "retrying", captureId: "c1", attempts: 1 };
const FAILED: PageCaptureStatus = { kind: "failed", reason: "delivery-rejected" };

describe("duplicate detection", () => {
  it("offers a new capture when the page is not in the library", () => {
    const decision = duplicateDecision(NOT_CAPTURED);
    expect(decision.duplicate).toBe(false);
    expect(decision.badge).toBe("New");
    expect(decision.cta).toBe("Save page");
  });

  it("offers a copy when the page is already saved", () => {
    const decision = duplicateDecision(SAVED);
    expect(decision.duplicate).toBe(true);
    expect(decision.badge).toBe("Saved");
    expect(decision.tone).toBe("accent");
    expect(decision.cta).toBe("Update / Save copy");
  });

  it("does not call a page saved while it is still queued", () => {
    for (const status of [QUEUED, RETRYING, FAILED]) {
      expect(duplicateDecision(status).duplicate).toBe(false);
      expect(duplicateDecision(status).cta).toBe("Save page");
    }
  });
});

describe("collection options", () => {
  it("falls back to the default collection when nothing has been synced", () => {
    expect(collectionOptions([])).toEqual([
      { id: DEFAULT_COLLECTION_ID, name: DEFAULT_COLLECTION_NAME },
    ]);
  });

  it("lists the synced collections after the default one", () => {
    const options = collectionOptions([
      { id: "b", name: "Reading" },
      { id: "a", name: "Archive" },
    ]);
    expect(options.map((option) => option.name)).toEqual([
      DEFAULT_COLLECTION_NAME,
      "Archive",
      "Reading",
    ]);
  });

  it("drops duplicate ids so the picker cannot file into the same place twice", () => {
    const options = collectionOptions([
      { id: "a", name: "Archive" },
      { id: "a", name: "Archive copy" },
    ]);
    expect(options).toHaveLength(2);
    expect(options[1]).toEqual({ id: "a", name: "Archive" });
  });
});

describe("save button state", () => {
  it("is idle for a page that is not saved", () => {
    expect(saveButtonState(NOT_CAPTURED, { submitted: false, blocked: false })).toEqual({
      label: "Save page",
      disabled: false,
      openApp: false,
    });
  });

  it("offers the app instead of spinning while the capture waits", () => {
    const saving: PageCaptureStatus = { kind: "saving", captureId: "c1" };
    for (const status of [QUEUED, RETRYING, saving]) {
      expect(saveButtonState(status, { submitted: true, blocked: false })).toEqual({
        label: "Open Fluid Deck",
        disabled: false,
        openApp: true,
      });
    }
  });

  it("confirms the save once the library has acknowledged it", () => {
    expect(saveButtonState(SAVED, { submitted: true, blocked: false })).toEqual({
      label: "Saved ✓",
      disabled: false,
      openApp: false,
    });
  });

  it("offers a copy of a page that was already saved", () => {
    expect(saveButtonState(SAVED, { submitted: false, blocked: false })).toEqual({
      label: "Update / Save copy",
      disabled: false,
      openApp: false,
    });
  });

  it("stays disabled when the page cannot be captured at all", () => {
    expect(saveButtonState(NOT_CAPTURED, { submitted: false, blocked: true })).toEqual({
      label: "Save page",
      disabled: true,
      openApp: false,
    });
  });

  it("says where an accepted capture went", () => {
    expect(acceptedCaptureNotice(true)).toBe("Sent to Fluid Deck");
    expect(acceptedCaptureNotice(false)).toBe("Queued in outbox — open Fluid Deck tab to sync");
  });
});

describe("override normalisation", () => {
  it("keeps a trimmed title and note", () => {
    const overrides = normalizeOverrides({ title: "  Clean title  ", notes: " a note " });
    expect(overrides.title).toBe("Clean title");
    expect(overrides.notes).toBe("a note");
  });

  it("drops empty and duplicate tags", () => {
    const overrides = normalizeOverrides({ tagNames: ["  ", "read", "read", " later "] });
    expect(overrides.tagNames).toEqual(["read", "later"]);
  });

  it("drops collection ids that are not uuids", () => {
    const overrides = normalizeOverrides({
      collectionIds: ["3f1b2c44-1111-4222-8333-444455556666", "not-an-uuid", ""],
    });
    expect(overrides.collectionIds).toEqual(["3f1b2c44-1111-4222-8333-444455556666"]);
  });

  it("survives missing overrides entirely", () => {
    expect(normalizeOverrides(undefined)).toEqual({
      title: "",
      collectionIds: [],
      tagNames: [],
      notes: "",
    });
  });
});
