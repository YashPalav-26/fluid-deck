/**
 * Collection tree helpers, kept out of the sidebar component: the filter panel
 * needs the same ordering and indentation, and importing a component module for
 * a pure function would drag the tree's dnd/dialog dependencies into search.
 */
import type { Collection } from "@fluid-deck/core";

export interface TreeNode {
  collection: Collection;
  children: TreeNode[];
  depth: number;
}

/** Siblings in `orderIndex` order, children nested under their parent. */
export function buildTree(collections: Collection[]): TreeNode[] {
  const childrenByParent = new Map<string | null, Collection[]>();
  for (const collection of collections) {
    const key = collection.parentId ?? null;
    const list = childrenByParent.get(key) ?? [];
    list.push(collection);
    childrenByParent.set(key, list);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.orderIndex - b.orderIndex);
  }
  const make = (parentId: string | null, depth: number): TreeNode[] =>
    (childrenByParent.get(parentId) ?? []).map((collection) => ({
      collection,
      depth,
      children: make(collection.id, depth + 1),
    }));
  return make(null, 1);
}

/** Depth-first flatten for a `<select>`: children are indented under parents. */
export function collectionOptions(collections: Collection[]): { id: string; label: string }[] {
  const options: { id: string; label: string }[] = [];
  const walk = (nodes: TreeNode[]) => {
    for (const node of nodes) {
      options.push({
        id: node.collection.id,
        label: `${"— ".repeat(node.depth - 1)}${node.collection.name}`,
      });
      walk(node.children);
    }
  };
  walk(buildTree(collections));
  return options;
}
