/**
 * Picker logic: the hierarchy the popover renders, what a click means, and the
 * quick-create naming rule that keeps a typed name from colliding with an
 * existing root collection.
 */
import { describe, expect, it } from "vitest";
import type { Collection } from "@fluid-deck/core";
import { pickerRows, planQuickCreate, planToggle } from "./collection-picker.ts";

function collection(overrides: Partial<Collection> & { id: string; name: string }): Collection {
  return {
    parentId: null,
    orderIndex: 0,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

const AI_TOOLS = collection({ id: "ai", name: "AI Tools", orderIndex: 1 });
const SUB = collection({ id: "sub", name: "Sub", parentId: "ai", orderIndex: 1 });
const MOVIES = collection({ id: "movies", name: "Movie Sites", orderIndex: 2 });
const COLLECTIONS = [AI_TOOLS, SUB, MOVIES];

describe("pickerRows", () => {
  it("flattens the tree depth-first with sibling order intact", () => {
    expect(pickerRows(COLLECTIONS, new Set()).map((row) => [row.name, row.depth])).toEqual([
      ["AI Tools", 1],
      ["Sub", 2],
      ["Movie Sites", 1],
    ]);
  });

  it("marks the collections the resources are already filed in", () => {
    const rows = pickerRows(COLLECTIONS, new Set(["sub"]));
    expect(rows.map((row) => [row.id, row.selected])).toEqual([
      ["ai", false],
      ["sub", true],
      ["movies", false],
    ]);
  });

  it("returns nothing when the library has no collections yet", () => {
    expect(pickerRows([], new Set(["ai"]))).toEqual([]);
  });
});

describe("planToggle", () => {
  it("adds a collection the resources are not in", () => {
    const plan = planToggle(new Set<string>(), "ai");
    expect(plan.action).toBe("add");
    expect([...plan.next]).toEqual(["ai"]);
  });

  it("removes a collection the resources are in without mutating the input", () => {
    const memberIds = new Set(["ai", "movies"]);
    const plan = planToggle(memberIds, "ai");

    expect(plan.action).toBe("remove");
    expect([...plan.next]).toEqual(["movies"]);
    expect([...memberIds]).toEqual(["ai", "movies"]);
  });
});

describe("planQuickCreate", () => {
  it("reuses a root collection whose name only differs by case and spacing", () => {
    expect(planQuickCreate("  ai   tools ", COLLECTIONS)).toEqual({
      kind: "reuse",
      collection: AI_TOOLS,
    });
  });

  it("creates a trimmed name when nothing at the root matches", () => {
    expect(planQuickCreate("  Movie   Sites 2 ", COLLECTIONS)).toEqual({
      kind: "create",
      name: "Movie Sites 2",
    });
  });

  it("creates a root collection even when a nested one shares the name", () => {
    // A clash with a sibling of the same parent would be a constraint error, but
    // quick-create only makes roots, so a nested name is free.
    expect(planQuickCreate("Sub", COLLECTIONS)).toEqual({ kind: "create", name: "Sub" });
  });

  it("treats a blank name as nothing to do", () => {
    expect(planQuickCreate("   ", COLLECTIONS)).toEqual({ kind: "empty" });
  });
});
