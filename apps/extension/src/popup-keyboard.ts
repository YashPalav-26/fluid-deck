/** Enter saves from anywhere except the note/tag fields and selects; ⌘/Ctrl+Enter always saves. */
export const TAG_INPUT_ID = "tag-input";

/** The one field where Enter belongs to the field: the note takes a newline. */
export const NOTE_FIELD_ID = "note-field";

/** Structural target type so the policy can be tested without a DOM. */
export interface KeyTarget {
  tagName?: string;
  id?: string;
  isContentEditable?: boolean;
}

export interface KeyModifiers {
  ctrlKey?: boolean;
  metaKey?: boolean;
}

export function shouldSaveOnEnter(
  target: KeyTarget | null | undefined,
  modifiers?: KeyModifiers,
): boolean {
  if (modifiers?.ctrlKey === true || modifiers?.metaKey === true) return true;
  const tag = target?.tagName?.toUpperCase();
  if (tag === "SELECT") return false;
  if (target?.isContentEditable === true) return false;
  if (target?.id === NOTE_FIELD_ID) return false;
  if (target?.id === TAG_INPUT_ID) return false;
  return true;
}
