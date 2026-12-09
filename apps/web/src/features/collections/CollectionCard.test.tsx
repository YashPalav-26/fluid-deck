// @vitest-environment jsdom
/**
 * The 2×2 mosaic renders through the shared `Thumbnail`, so a captured
 * screenshot wins, a dead remote URL leaves no broken `<img>` behind, and the
 * empty tiles keep the collection gradient.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import type { Collection } from "@fluid-deck/core";
import type { CollectionCover, CollectionSummary } from "../../services/library.ts";
import { CollectionCard } from "./CollectionCard.tsx";

afterEach(() => cleanup());

const collection: Collection = {
  id: "0f4c4a1e-1111-4a2b-8c3d-1234567890ab",
  name: "Reading",
  parentId: null,
  orderIndex: 1024,
  createdAt: 1,
  updatedAt: 1,
};

function cover(overrides: Partial<CollectionCover> = {}): CollectionCover {
  return { domain: "example.com", title: "Example article", ...overrides };
}

function summary(covers: CollectionCover[]): CollectionSummary {
  return { collection, count: covers.length, childCount: 0, covers };
}

function noop(): void {}

function renderCard(covers: CollectionCover[]) {
  return render(
    <CollectionCard summary={summary(covers)} onOpen={noop} onRename={noop} onDelete={noop} />,
  );
}

const CAPTURED = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";

describe("CollectionCard mosaic", () => {
  it("shows the captured screenshot rather than the remote og:image", () => {
    renderCard([
      cover({
        domain: "api.empero.org",
        thumbnail: CAPTURED,
        thumbnailUrl: "https://api.empero.org/og.png",
      }),
    ]);

    const images = screen.getAllByTestId("resource-thumbnail-image");
    expect(images).toHaveLength(1);
    expect(images[0]).toHaveAttribute("src", CAPTURED);
    expect(images[0]).toHaveClass("object-cover", "object-top");
  });

  it("replaces a dead remote thumbnail with the gradient instead of a broken icon", () => {
    renderCard([cover({ domain: "gpt.me", thumbnailUrl: "https://gpt.me/missing.png" })]);

    fireEvent.error(screen.getByTestId("resource-thumbnail-image"));

    expect(screen.queryAllByTestId("resource-thumbnail-image")).toHaveLength(0);
    expect(screen.getByTestId("thumbnail-placeholder")).toBeInTheDocument();
    // No tile is left holding an <img>, broken or otherwise.
    expect(document.querySelectorAll("img")).toHaveLength(0);
  });

  it("keeps the collection gradient and monogram in an empty mosaic", () => {
    const { container } = renderCard([]);

    expect(screen.queryAllByTestId("resource-thumbnail-image")).toHaveLength(0);
    expect(screen.getByText("R")).toBeInTheDocument();
    // Four tiles, all painted with the deterministic gradient.
    expect(container.querySelectorAll(".aspect-\\[4\\/3\\] > div")).toHaveLength(4);
  });

  it("drops the monogram once a real cover fills the first tile", () => {
    renderCard([cover({ thumbnail: CAPTURED })]);

    expect(screen.getAllByTestId("resource-thumbnail-image")).toHaveLength(1);
    expect(screen.queryByText("R")).not.toBeInTheDocument();
  });

  it("still opens the collection from the card", () => {
    renderCard([]);
    expect(screen.getByRole("button", { name: "Open collection Reading" })).toBeInTheDocument();
  });
});
