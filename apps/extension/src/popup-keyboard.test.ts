/**
 * EXT-009 — the popup's keyboard policy.
 *
 * Enter saves the page, except where Enter belongs to the control the caret
 * is in. The rule is deliberately small and structural so it can be checked
 * without a DOM.
 */
import { describe, expect, it } from "vitest";
import { NOTE_FIELD_ID, TAG_INPUT_ID, shouldSaveOnEnter } from "./popup-keyboard.ts";

describe("shouldSaveOnEnter", () => {
  it("saves from a plain field", () => {
    expect(shouldSaveOnEnter({ tagName: "INPUT", id: "page-title" })).toBe(true);
  });

  it("saves when nothing is focused", () => {
    expect(shouldSaveOnEnter(null)).toBe(true);
    expect(shouldSaveOnEnter(undefined)).toBe(true);
  });

  it("leaves the note field alone so it can take a newline", () => {
    expect(shouldSaveOnEnter({ tagName: "TEXTAREA", id: NOTE_FIELD_ID })).toBe(false);
  });

  it("saves from the title field, which is a textarea but not the note", () => {
    expect(shouldSaveOnEnter({ tagName: "TEXTAREA", id: "page-title" })).toBe(true);
  });

  it("leaves the tag field alone so Enter can add the tag", () => {
    expect(shouldSaveOnEnter({ tagName: "INPUT", id: TAG_INPUT_ID })).toBe(false);
  });

  it("leaves a select alone so Enter can open it", () => {
    expect(shouldSaveOnEnter({ tagName: "SELECT", id: "collection-select" })).toBe(false);
  });

  it("saves from a contentEditable region", () => {
    expect(shouldSaveOnEnter({ tagName: "DIV", isContentEditable: true })).toBe(false);
  });

  it("saves from the note field with the modifier held", () => {
    expect(shouldSaveOnEnter({ tagName: "TEXTAREA", id: NOTE_FIELD_ID }, { ctrlKey: true })).toBe(
      true,
    );
    expect(shouldSaveOnEnter({ tagName: "TEXTAREA", id: NOTE_FIELD_ID }, { metaKey: true })).toBe(
      true,
    );
  });
});
