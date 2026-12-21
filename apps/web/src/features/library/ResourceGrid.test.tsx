// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Resource } from "@fluid-deck/core";
import { ResourceGrid } from "./ResourceGrid.tsx";

vi.mock("./ResourceCard.tsx", () => ({
  ResourceCard: ({ resource }: { resource: Resource }) => (
    <div data-testid="card">{resource.title}</div>
  ),
}));
vi.mock("./ResourceRow.tsx", () => ({
  ResourceRow: ({ resource }: { resource: Resource }) => (
    <div data-testid="row">{resource.title}</div>
  ),
}));

let observerCallback: IntersectionObserverCallback | null = null;

class FakeIntersectionObserver {
  constructor(callback: IntersectionObserverCallback) {
    observerCallback = callback;
  }
  observe(): void {}
  disconnect(): void {}
  unobserve(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
  root = null;
  rootMargin = "";
  thresholds = [];
}

function resource(index: number): Resource {
  const url = `https://example.com/${index}`;
  return {
    id: `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`,
    url,
    canonicalUrl: url,
    title: `Item ${index}`,
    description: "",
    thumbnailUrl: "",
    faviconUrl: "",
    domain: "example.com",
    type: "article",
    source: "other",
    notes: "",
    extractionStatus: "complete",
    extractionNotes: [],
    createdAt: index,
    updatedAt: index,
    lastOpenedAt: null,
    deletedAt: null,
  };
}

beforeEach(() => {
  observerCallback = null;
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderGrid(resources: Resource[], resetKey: string) {
  return render(
    <ResourceGrid
      resources={resources}
      totalCount={resources.length}
      isLoading={false}
      isError={false}
      emptyTitle="Empty"
      entrance={false}
      resetKey={resetKey}
    />,
  );
}

describe("ResourceGrid window", () => {
  it("keeps the grown window when resources get a new array identity", async () => {
    const resources = Array.from({ length: 120 }, (_, index) => resource(index + 1));
    const view = renderGrid(resources, "all|newest");

    expect(screen.getByTestId("grid-count")).toHaveTextContent("Showing 50 of 120 resources");
    await act(async () => {
      observerCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(screen.getByTestId("grid-count")).toHaveTextContent("Showing 100 of 120 resources");

    view.rerender(
      <ResourceGrid
        resources={resources.map((item) => ({ ...item }))}
        totalCount={resources.length}
        isLoading={false}
        isError={false}
        emptyTitle="Empty"
        entrance={false}
        resetKey="all|newest"
      />,
    );
    expect(screen.getByTestId("grid-count")).toHaveTextContent("Showing 100 of 120 resources");
  });

  it("resets the window when the view key changes", async () => {
    const resources = Array.from({ length: 120 }, (_, index) => resource(index + 1));
    const view = renderGrid(resources, "all|newest");

    await act(async () => {
      observerCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(screen.getByTestId("grid-count")).toHaveTextContent("Showing 100 of 120 resources");

    view.rerender(
      <ResourceGrid
        resources={resources}
        totalCount={resources.length}
        isLoading={false}
        isError={false}
        emptyTitle="Empty"
        entrance={false}
        resetKey="collection:reading|newest"
      />,
    );
    expect(screen.getByTestId("grid-count")).toHaveTextContent("Showing 50 of 120 resources");
  });

  it("clamps safely when the list shrinks below the window", async () => {
    const resources = Array.from({ length: 120 }, (_, index) => resource(index + 1));
    const view = renderGrid(resources, "all|newest");
    await act(async () => {
      observerCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });

    const smaller = resources.slice(0, 10);
    view.rerender(
      <ResourceGrid
        resources={smaller}
        totalCount={smaller.length}
        isLoading={false}
        isError={false}
        emptyTitle="Empty"
        entrance={false}
        resetKey="all|newest"
      />,
    );
    expect(screen.getByTestId("grid-count")).toHaveTextContent("Showing 10 of 10 resources");
    expect(screen.getAllByTestId("card")).toHaveLength(10);
  });
});
