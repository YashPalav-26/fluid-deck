/** Pure picker logic, kept out of the component so it can be tested without rendering a popover. */
import type { Collection } from "@fluid-deck/core";
import { normalizeCollectionName } from "../../repositories/collections.ts";
import { buildTree, type TreeNode } from "./tree.ts";

export interface PickerRow {
  id: string;
  name: string;
  depth: number;
  selected: boolean;
}

export function pickerRows(
  collections: readonly Collection[],
  memberIds: ReadonlySet<string>,
): PickerRow[] {
  const rows: PickerRow[] = [];
  const walk = (nodes: readonly TreeNode[]) => {
    for (const node of nodes) {
      rows.push({
        id: node.collection.id,
        name: node.collection.name,
        depth: node.depth,
        selected: memberIds.has(node.collection.id),
      });
      walk(node.children);
    }
  };
  walk(buildTree([...collections]));
  return rows;
}

export interface TogglePlan {
  action: "add" | "remove";
  next: Set<string>;
}

/** Clicking a ticked collection un-files the resource; it never deletes it. */
export function planToggle(memberIds: ReadonlySet<string>, collectionId: string): TogglePlan {
  const next = new Set(memberIds);
  if (next.has(collectionId)) {
    next.delete(collectionId);
    return { action: "remove", next };
  }
  next.add(collectionId);
  return { action: "add", next };
}

export type QuickCreatePlan =
  { kind: "create"; name: string } | { kind: "reuse"; collection: Collection } | { kind: "empty" };

/** Quick-create makes root collections; an existing root name (case/spacing-insensitive) is reused instead of failing. */
export function planQuickCreate(
  rawName: string,
  collections: readonly Collection[],
): QuickCreatePlan {
  const name = rawName.normalize("NFC").trim().replace(/\s+/g, " ");
  if (name === "") return { kind: "empty" };

  const identity = normalizeCollectionName(name);
  const existing = collections.find(
    (collection) =>
      collection.parentId === null && normalizeCollectionName(collection.name) === identity,
  );
  return existing ? { kind: "reuse", collection: existing } : { kind: "create", name };
}
