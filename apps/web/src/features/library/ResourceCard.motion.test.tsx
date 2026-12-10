// @vitest-environment jsdom
/**
 * UI-016 - the pointer tilt is decorative motion, so it must be bypassed when
 * the user asks for reduced motion. With the preference on, the pointer handler
 * returns before it ever measures the card.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Resource } from "@fluid-deck/core";

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useReducedMotion: () => true };
});

import { ResourceCard } from "./ResourceCard.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function resource(): Resource {
  return {
    id: "6f1f0a2e-1c5b-4a7e-9f0d-2b8c3d4e5f60",
    url: "https://example.com/article",
    canonicalUrl: "https://example.com/article",
    title: "Example article",
    description: "A description",
    thumbnailUrl: "",
    faviconUrl: "",
    domain: "example.com",
    type: "article",
    source: "extension",
    notes: "",
    extractionStatus: "complete",
    extractionNotes: [],
    createdAt: 0,
    updatedAt: 0,
    lastOpenedAt: null,
    deletedAt: null,
  };
}

describe("ResourceCard reduced motion", () => {
  it("does not tilt or measure the card on pointer move", () => {
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ x: 0, y: 0, top: 0, left: 0, width: 200, height: 100 } as DOMRect);

    render(<ResourceCard resource={resource()} />);

    fireEvent.pointerMove(screen.getByTestId("resource-card"), {
      clientX: 150,
      clientY: 25,
      pointerType: "mouse",
    });

    expect(rect).not.toHaveBeenCalled();
  });
});
