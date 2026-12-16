// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Collection, Tag } from "@fluid-deck/core";

const queries = vi.hoisted(() => ({
  collections: { data: undefined as Collection[] | undefined },
  tags: { data: undefined as Tag[] | undefined },
}));

vi.mock("../../hooks/queries.ts", () => ({
  useCollections: () => ({ data: queries.collections.data }),
  useTags: () => ({ data: queries.tags.data }),
}));

import { useCollectionItems, useTagItems } from "./palette-items.ts";

afterEach(() => cleanup());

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
});
