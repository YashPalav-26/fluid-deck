// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import type { Collection, Resource } from "@fluid-deck/core";
import type { CollectionCover, CollectionSummary } from "../../services/library.ts";
import { ResourceCard } from "../library/ResourceCard.tsx";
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
    expect(document.querySelectorAll("img")).toHaveLength(0);
  });

  it("keeps the collection gradient and monogram in an empty mosaic", () => {
    const { container } = renderCard([]);

    expect(screen.queryAllByTestId("resource-thumbnail-image")).toHaveLength(0);
    expect(screen.getByText("R")).toBeInTheDocument();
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

  it("paints each tile with its persisted coverColor so no two tiles repeat", () => {
    const { container } = renderCard([
      cover({ url: "https://github.com/org/one", domain: "github.com", coverColor: "terracotta" }),
      cover({ url: "https://github.com/org/two", domain: "github.com", coverColor: "emerald" }),
      cover({ url: "https://github.com/org/three", domain: "github.com", coverColor: "amber" }),
      cover({ url: "https://github.com/org/four", domain: "github.com", coverColor: "sapphire" }),
    ]);

    const styles = Array.from(container.querySelectorAll('[data-testid="thumbnail-frame"]')).map(
      (frame) => frame.getAttribute("style"),
    );
    expect(styles).toHaveLength(4);
    expect(new Set(styles).size).toBe(4);
    expect(styles[0]).toContain("oklch(0.42 0.15 32)");
    expect(styles[1]).toContain("oklch(0.41 0.12 158)");
  });

  it("falls back to the GitHub identity hash only when coverColor is unset", () => {
    const { container: hashed } = renderCard([
      cover({ url: "https://github.com/affaan-m/ecc", domain: "github.com" }),
      cover({ url: "https://github.com/XiaomiMiMo/MiMo-Code", domain: "github.com" }),
    ]);
    const hashedStyles = Array.from(hashed.querySelectorAll('[data-testid="thumbnail-frame"]')).map(
      (frame) => frame.getAttribute("style"),
    );
    expect(new Set(hashedStyles).size).toBe(2);
    cleanup();

    const { container } = renderCard([
      cover({
        url: "https://github.com/affaan-m/ecc",
        domain: "github.com",
        coverColor: "not-a-swatch",
      }),
      cover({ url: "https://github.com/XiaomiMiMo/MiMo-Code", domain: "github.com" }),
    ]);
    const styles = Array.from(container.querySelectorAll('[data-testid="thumbnail-frame"]')).map(
      (frame) => frame.getAttribute("style"),
    );
    expect(styles).toEqual(hashedStyles);
  });

  it("matches the main library card cover for the same resource", () => {
    const url = "https://github.com/org/repo";
    const resource: Resource = {
      id: "6f1f0a2e-1c5b-4a7e-9f0d-2b8c3d4e5f60",
      url,
      canonicalUrl: url,
      title: "Repo",
      description: "",
      thumbnailUrl: "https://cdn.example.com/legacy.png",
      faviconUrl: "",
      domain: "github.com",
      type: "github",
      source: "extension",
      notes: "",
      extractionStatus: "complete",
      extractionNotes: [],
      createdAt: 0,
      updatedAt: 0,
      lastOpenedAt: null,
      deletedAt: null,
      coverColor: "violet",
    };

    const { container: library } = render(<ResourceCard resource={resource} />);
    const libraryStyle = library
      .querySelector('[data-testid="thumbnail-frame"]')
      ?.getAttribute("style");
    cleanup();

    const { container: mosaic } = renderCard([
      cover({
        url: "https://github.com/org/repo",
        domain: "github.com",
        thumbnailUrl: "https://cdn.example.com/legacy.png",
        coverColor: "violet",
      }),
    ]);
    const tileStyle = mosaic
      .querySelector('[data-testid="thumbnail-frame"]')
      ?.getAttribute("style");

    expect(libraryStyle).toContain("oklch");
    expect(tileStyle).toBe(libraryStyle);
  });

  it("skips legacy screenshots and og:image for GitHub repo and skill tiles", () => {
    renderCard([
      cover({
        url: "https://github.com/org/repo",
        domain: "github.com",
        thumbnail: CAPTURED,
        thumbnailUrl: "https://cdn.example.com/og.png",
      }),
      cover({
        url: "https://github.com/org/skills/tree/main/.claude/skills/pdf",
        domain: "github.com",
        thumbnailUrl: "https://cdn.example.com/skill.png",
      }),
    ]);

    expect(screen.queryAllByTestId("resource-thumbnail-image")).toHaveLength(0);
    expect(screen.getAllByTestId("thumbnail-placeholder")).toHaveLength(2);
  });

  it("keeps legacy images for GitHub profiles and non-GitHub tiles", () => {
    renderCard([
      cover({ url: "https://github.com/org", domain: "github.com", thumbnail: CAPTURED }),
      cover({
        url: "https://example.com/article",
        domain: "example.com",
        thumbnailUrl: "https://cdn.example.com/og.png",
      }),
    ]);

    const images = screen.getAllByTestId("resource-thumbnail-image");
    expect(images).toHaveLength(2);
    expect(images[0]).toHaveAttribute("src", CAPTURED);
    expect(images[1]).toHaveAttribute("src", "https://cdn.example.com/og.png");
  });
});
