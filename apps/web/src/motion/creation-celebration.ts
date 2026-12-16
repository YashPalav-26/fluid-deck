/** Marks the just-created item to celebrate; one target at a time and nothing subscribes under reduced motion. */
import { useSyncExternalStore } from "react";

export type CreationKind = "resource" | "collection";

export interface Creation {
  id: string;
  kind: CreationKind;
}

/** How long a new item stays "just created". One burst, then it is an item. */
export const CREATION_REVEAL_MS = 900;

let current: Creation | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): Creation | null {
  return current;
}

/** Announce a written item. Called by the create mutations, never by a render. */
export function celebrateCreation(id: string, kind: CreationKind): void {
  current = { id, kind };
  emit();
  if (timer !== undefined) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    current = null;
    emit();
  }, CREATION_REVEAL_MS);
}

export function useRecentCreation(): Creation | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** True for the item that was just created, and only for it. */
export function useIsRecentCreation(id: string, kind: CreationKind): boolean {
  const recent = useRecentCreation();
  return recent !== null && recent.id === id && recent.kind === kind;
}

/** Test seam: drop the target and its timer. */
export function resetCreationCelebration(): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  current = null;
  emit();
}
