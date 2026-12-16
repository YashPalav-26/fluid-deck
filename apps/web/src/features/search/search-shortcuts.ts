/** Pure `/` shortcut rule: ignored while typing in a field or when a dialog owns the keyboard. */
const EDITABLE_ROLES = new Set(["textbox", "searchbox", "combobox"]);

export function isEditableTarget(target: unknown): boolean {
  if (typeof target !== "object" || target === null) return false;
  const element = target as {
    tagName?: unknown;
    isContentEditable?: unknown;
    getAttribute?: (name: string) => string | null;
  };
  const tag = typeof element.tagName === "string" ? element.tagName.toLowerCase() : "";
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (element.isContentEditable === true) return true;
  const role = typeof element.getAttribute === "function" ? element.getAttribute("role") : null;
  return role !== null && EDITABLE_ROLES.has(role);
}
