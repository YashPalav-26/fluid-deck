/**
 * The one item a completed create should celebrate, for a short while.
 *
 * A create resolves before the list re-reads its rows, so a card cannot know on
 * its own that it is the thing that just arrived. The write paths announce the
 * new id here; the item that matches renders the burst around itself, and the
 * id expires on its own.
 *
 * One target at a time: a form that creates a collection and a resource makes
 * two writes, and the later one is the item the user is looking at.
 *
 * Nothing here starts a timer or a subscription under reduced motion — the
 * burst component never subscribes, so no particle is created at all.
 */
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

/** The creation being celebrated right now, or `null`. */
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
