// @vitest-environment jsdom
/**
 * List rows: the 40px thumbnail uses the same frame as the card, so a broken
 * image resolves to the domain cover instead of the old flat grey block.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import type { Resource } from "@fluid-deck/core";
import { ResourceRow } from "./ResourceRow.tsx";

afterEach(() => cleanup());

function resource(overrides: Partial<Resource> = {}): Resource {
  return {
    id: "6f1f0a2e-1c5b-4a7e-9f0d-2b8c3d4e5f60",
    url: "https://example.com/article",
    canonicalUrl: "https://example.com/article",
    title: "Example article",
    description: "",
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
    ...overrides,
  };
}

describe("ResourceRow thumbnail", () => {
  it("renders the captured thumbnail in the 40px frame", () => {
    const captured = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";
    render(<ResourceRow resource={resource({ thumbnail: captured })} />);

    expect(screen.getByTestId("resource-thumbnail-image")).toHaveAttribute("src", captured);
    expect(screen.getByTestId("thumbnail-frame")).toHaveClass("h-10", "w-16");
  });

  it("replaces a broken remote image with the deterministic domain cover", () => {
    render(<ResourceRow resource={resource({ thumbnailUrl: "https://broken.example/x.jpg" })} />);

    fireEvent.error(screen.getByTestId("resource-thumbnail-image"));

    expect(screen.queryByTestId("resource-thumbnail-image")).not.toBeInTheDocument();
    const frame = screen.getByTestId("thumbnail-frame");
    // A 64×40 frame takes the brand label, never the whole name.
    expect(screen.getByTestId("thumbnail-placeholder")).toHaveTextContent("Example");
    // The cover is a gradient painted on the frame, not a grey box.
    expect(frame.getAttribute("style")).toContain("linear-gradient");
    // The row itself is untouched.
    expect(screen.getByRole("link", { name: "Example article" })).toHaveAttribute(
      "href",
      "https://example.com/article",
    );
  });
});
