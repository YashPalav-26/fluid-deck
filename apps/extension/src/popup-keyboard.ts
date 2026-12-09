/**
 * EXT-009 — the popup's keyboard policy.
 *
 * The popup is keyboard-first: Enter saves the page from wherever the caret
 * is, so saving never needs the mouse. Two controls need Enter for
 * themselves — the note field (a newline) and the tag field (Enter adds the
 * tag) — and a select needs it to open. ⌘/Ctrl+Enter saves from anywhere,
 * the note field included.
 */
export const TAG_INPUT_ID = "tag-input";

/** The one field where Enter belongs to the field: the note takes a newline. */
export const NOTE_FIELD_ID = "note-field";

/** The bits of an event target this policy needs; kept structural so the
 * policy can be tested without a DOM. */
export interface KeyTarget {
  tagName?: string;
  id?: string;
  isContentEditable?: boolean;
}

export interface KeyModifiers {
  ctrlKey?: boolean;
  metaKey?: boolean;
}

/** Whether an Enter press should save the page. */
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
