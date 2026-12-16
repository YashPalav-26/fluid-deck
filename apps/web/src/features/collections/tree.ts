/** Pure collection tree helpers, kept out of component modules so search does not pull in dnd/dialog dependencies. */
import type { Collection } from "@fluid-deck/core";

export interface TreeNode {
  collection: Collection;
  children: TreeNode[];
  depth: number;
}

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
