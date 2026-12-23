// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Collection, SavedSearch, Tag } from "@fluid-deck/core";

const queries = vi.hoisted(() => ({
  collections: { data: undefined as Collection[] | undefined },
  tags: { data: undefined as Tag[] | undefined },
  savedSearches: { data: undefined as SavedSearch[] | undefined },
}));

vi.mock("../../hooks/queries.ts", () => ({
  useCollections: () => ({ data: queries.collections.data }),
  useTags: () => ({ data: queries.tags.data }),
  useSavedSearches: () => ({ data: queries.savedSearches.data }),
}));

import { useCollectionItems, useSavedViewItems, useTagItems } from "./palette-items.ts";

afterEach(() => {
  cleanup();
  queries.savedSearches.data = undefined;
});

describe("palette items", () => {
  it("returns empty lists before collections and tags load", () => {
    queries.collections.data = undefined;
    queries.tags.data = undefined;

    expect(renderHook(() => useCollectionItems()).result.current).toEqual([]);
    expect(renderHook(() => useTagItems()).result.current).toEqual([]);
  });

  it("returns the loaded collections and tags", () => {
    const collection: Collection = {
      id: "c1",
      name: "Reading",
      parentId: null,
      orderIndex: 1,
      createdAt: 1,
      updatedAt: 1,
    };
    const tag: Tag = {
      id: "t1",
      name: "React",
      normalizedName: "react",
      usageCount: 2,
      createdAt: 1,
    };
    queries.collections.data = [collection];
    queries.tags.data = [tag];

    expect(renderHook(() => useCollectionItems()).result.current).toEqual([collection]);
    expect(renderHook(() => useTagItems()).result.current).toEqual([tag]);
  });

  it("returns decoded saved views and skips malformed rows", () => {
    queries.savedSearches.data = [
      {
        id: "s1",
        name: "React reading",
        filterStateJson: JSON.stringify("q=react&type=article"),
        createdAt: 1,
        alertEnabled: false,
      },
      {
        id: "s2",
        name: "Broken",
        filterStateJson: JSON.stringify("not-a-view"),
        createdAt: 1,
        alertEnabled: false,
      },
    ];

    const views = renderHook(() => useSavedViewItems()).result.current;
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ id: "s1", name: "React reading" });
    expect(views[0]?.view.q).toBe("react");
    expect(views[0]?.view.type).toBe("article");
  });
});
