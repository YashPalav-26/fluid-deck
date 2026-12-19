// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import type { Resource } from "@fluid-deck/core";
import { ResourceCard } from "./ResourceCard.tsx";

afterEach(() => cleanup());

const THUMBNAIL = "https://cdn.example.com/cover.jpg";

/** Distinct sources per test, so the session failure cache cannot leak. */
let counter = 0;
function nextId(): number {
  counter += 1;
  return counter;
}
function remoteUrl(): string {
  return `https://cdn.example.com/${nextId()}/cover.jpg`;
}
function capturedThumbnail(): string {
  return `data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA${nextId()}`;
}

function resource(overrides: Partial<Resource> = {}): Resource {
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
    ...overrides,
  };
}

describe("ResourceCard thumbnail", () => {
  it("renders a valid thumbnail lazily without leaking the referrer", () => {
    render(<ResourceCard resource={resource({ thumbnailUrl: THUMBNAIL })} />);

    const image = screen.getByTestId("resource-thumbnail-image");
    expect(image).toHaveAttribute("src", THUMBNAIL);
    expect(image).toHaveAttribute("loading", "lazy");
    expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(screen.queryByTestId("thumbnail-placeholder")).not.toBeInTheDocument();
    expect(screen.getByTestId("resource-thumbnail")).toHaveClass("aspect-[16/10]");
  });

  it("prefers the captured page image over the site's og:image", () => {
    const captured = capturedThumbnail();
    render(
      <ResourceCard resource={resource({ thumbnail: captured, thumbnailUrl: remoteUrl() })} />,
    );

    const image = screen.getByTestId("resource-thumbnail-image");
    expect(image).toHaveAttribute("src", captured);
    expect(image).toHaveClass("object-cover", "object-top");
  });

  it("falls back to the deterministic cover when the captured image fails to decode", () => {
    render(<ResourceCard resource={resource({ thumbnail: capturedThumbnail() })} />);

    fireEvent.error(screen.getByTestId("resource-thumbnail-image"));

    expect(screen.queryByTestId("resource-thumbnail-image")).not.toBeInTheDocument();
    expect(screen.getByTestId("thumbnail-placeholder")).toHaveTextContent("E");
  });

  it("uses the placeholder when there is no thumbnail URL", () => {
    render(<ResourceCard resource={resource({ thumbnailUrl: "" })} />);

    expect(screen.queryByTestId("resource-thumbnail-image")).not.toBeInTheDocument();
    expect(screen.getByTestId("thumbnail-placeholder")).toBeInTheDocument();
    expect(screen.getByTestId("resource-thumbnail")).toHaveClass("aspect-[16/10]");
  });

  it("rejects an unsafe thumbnail URL before rendering an image", () => {
    render(
      <ResourceCard resource={resource({ thumbnailUrl: "javascript:alert(1)" } as Resource)} />,
    );

    expect(screen.queryByTestId("resource-thumbnail-image")).not.toBeInTheDocument();
    expect(screen.getByTestId("thumbnail-placeholder")).toBeInTheDocument();
  });

  it("switches to the placeholder on a failed image request and keeps the card intact", () => {
    render(<ResourceCard resource={resource({ thumbnailUrl: remoteUrl() })} />);

    fireEvent.error(screen.getByTestId("resource-thumbnail-image"));

    expect(screen.queryByTestId("resource-thumbnail-image")).not.toBeInTheDocument();
    expect(screen.getByTestId("thumbnail-placeholder")).toBeInTheDocument();
    expect(screen.getByTestId("resource-thumbnail")).toHaveClass("aspect-[16/10]");
    expect(screen.getByRole("link", { name: "Example article" })).toHaveAttribute(
      "href",
      "https://example.com/article",
    );
    expect(screen.getAllByText("example.com").length).toBeGreaterThan(0);
  });

  it("replaces the single-letter cover with the site name and domain", () => {
    render(<ResourceCard resource={resource({ thumbnailUrl: "" })} />);

    const placeholder = screen.getByTestId("thumbnail-placeholder");
    expect(placeholder).toHaveTextContent("Example article");
    expect(screen.getAllByText("example.com").length).toBeGreaterThan(0);
  });

  it("stays in the failed state across re-renders of the same resource", () => {
    const item = resource({ thumbnailUrl: remoteUrl() });
    const { rerender } = render(<ResourceCard resource={item} />);

    fireEvent.error(screen.getByTestId("resource-thumbnail-image"));
    rerender(<ResourceCard resource={item} />);

    expect(screen.queryByTestId("resource-thumbnail-image")).not.toBeInTheDocument();
    expect(screen.getByTestId("thumbnail-placeholder")).toBeInTheDocument();
  });

  it("uses the GitHub repo fallback instead of stored images and keeps domain intact", () => {
    const item = resource({
      url: "https://github.com/org/repo",
      canonicalUrl: "https://github.com/org/repo",
      domain: "github.com",
      type: "github",
      title: "Local-first bookmarks",
      thumbnail: capturedThumbnail(),
      thumbnailUrl: remoteUrl(),
    });
    render(<ResourceCard resource={item} />);

    expect(screen.queryByTestId("resource-thumbnail-image")).not.toBeInTheDocument();
    const placeholder = screen.getByTestId("thumbnail-placeholder");
    expect(placeholder).toHaveTextContent("repo");
    expect(placeholder).toHaveTextContent("org/repo");
    expect(placeholder).not.toHaveTextContent("github.com");
    expect(placeholder).not.toHaveTextContent("Github");
    expect(placeholder.querySelector(".font-semibold")).toHaveTextContent("repo");
    expect(screen.getByTitle("https://github.com/org/repo")).toHaveTextContent("org/repo");
    expect(item.domain).toBe("github.com");
    expect(screen.getByText("github")).toBeInTheDocument();
  });

  it("shows the image again when the resource gets a new thumbnail URL", () => {
    const first = resource({ thumbnailUrl: remoteUrl() });
    const { rerender } = render(<ResourceCard resource={first} />);

    fireEvent.error(screen.getByTestId("resource-thumbnail-image"));
    const replacement = remoteUrl();
    rerender(<ResourceCard resource={resource({ thumbnailUrl: replacement })} />);

    expect(screen.getByTestId("resource-thumbnail-image")).toHaveAttribute("src", replacement);
  });

  it("cleans a stored GitHub title prefix and hides a duplicate description", () => {
    render(
      <ResourceCard
        resource={resource({
          url: "https://github.com/affaan-m/ecc",
          canonicalUrl: "https://github.com/affaan-m/ecc",
          domain: "github.com",
          type: "github",
          title: "affaan-m/ECC: The agent harness",
          description: "  the agent   harness ",
        })}
      />,
    );

    expect(screen.getByRole("link", { name: "The agent harness" })).toBeInTheDocument();
    expect(screen.queryByText("the agent   harness")).not.toBeInTheDocument();
    expect(screen.getByTitle("https://github.com/affaan-m/ecc")).toHaveTextContent("affaan-m/ecc");
  });

  it("hides a description line that repeats the title for any card", () => {
    render(
      <ResourceCard
        resource={resource({ title: "Example article", description: "EXAMPLE ARTICLE" })}
      />,
    );

    expect(screen.getByRole("link", { name: "Example article" })).toBeInTheDocument();
    expect(screen.queryByText("EXAMPLE ARTICLE")).not.toBeInTheDocument();
  });

  it("hides a description when a truncated title repeats it", () => {
    const full =
      "A local-first bookmark manager that keeps every saved page searchable and editable";
    render(
      <ResourceCard
        resource={resource({
          title: `${full.slice(0, 52)}...`,
          description: full,
        })}
      />,
    );

    expect(screen.getByRole("link", { name: `${full.slice(0, 52)}...` })).toBeInTheDocument();
    expect(screen.queryByText(full)).not.toBeInTheDocument();
  });

  it("keeps a distinct GitHub description visible", () => {
    render(
      <ResourceCard
        resource={resource({
          url: "https://github.com/affaan-m/ecc",
          canonicalUrl: "https://github.com/affaan-m/ecc",
          domain: "github.com",
          type: "github",
          title: "affaan-m/ECC: The agent harness",
          description: "Runs coding agents locally with a small config",
        })}
      />,
    );

    expect(screen.getByText("Runs coding agents locally with a small config")).toBeInTheDocument();
  });
});
