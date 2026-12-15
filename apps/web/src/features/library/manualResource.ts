/**
 * Pure helpers for the manual "Add resource" form. Validation reuses the same
 * `httpUrlSchema` the repository applies, so the dialog can explain a bad URL
 * before opening a transaction instead of surfacing a Zod message from Dexie.
 */
import {
  detectResourceType,
  httpUrlSchema,
  type ResourceInput,
  type ResourceType,
} from "@fluid-deck/core";

/** Sentinel `<select>` value that reveals the new-collection field. */
export const NEW_COLLECTION = "__new_collection__";

export interface ResourceFormValues {
  url: string;
  title: string;
  type: ResourceType;
  notes: string;
  /** Comma separated. Identity is normalized by the repository. */
  tags: string;
}

export const EMPTY_RESOURCE_FORM: ResourceFormValues = {
  url: "",
  title: "",
  type: "other",
  notes: "",
  tags: "",
};

/** "AI, reading , ai," -> ["AI", "reading"] — first spelling wins. */
export function parseTagNames(raw: string): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const part of raw.split(",")) {
    const display = part.normalize("NFC").trim().replace(/\s+/g, " ");
    if (display === "") continue;
    const identity = display.toLowerCase();
    if (seen.has(identity)) continue;
    seen.add(identity);
    names.push(display);
  }
  return names;
}

export type ResourceDraft = { input: ResourceInput; tagNames: string[] } | { error: string };

/**
 * The type the form should show for a URL: the detected type when the user has
 * not chosen one, otherwise their choice. Used by the dialog's live pre-select.
 */
export function previewTypeForUrl(
  url: string,
  userOverrodeType: boolean,
  current: ResourceType,
): { type: ResourceType; detected: boolean } {
  if (userOverrodeType) return { type: current, detected: false };
  const detection = detectResourceType({ url });
  return { type: detection.type, detected: detection.reason !== "fallback:other" };
}

export function buildResourceDraft(values: ResourceFormValues): ResourceDraft {
  const url = values.url.trim();
  if (url === "") return { error: "A URL is required." };

  const parsed = httpUrlSchema.safeParse(url);
  if (!parsed.success) {
    return { error: "Enter a full http(s) URL, for example https://example.com/page." };
  }

  const title = values.title.trim();
  // The form's Type select is pre-filled from detection, so `values.type` is
  // already the answer; the reason is recorded for auditability.
  const detection = detectResourceType({ url: parsed.data });
  const typeNote =
    values.type === detection.type && detection.reason !== "fallback:other"
      ? `type:detected:${detection.type}`
      : detection.reason === "fallback:other" && values.type === "other"
        ? "type:fallback:other"
        : `type:override:${values.type}`;
  return {
    input: {
      url: parsed.data,
      // An untitled resource is hard to find again; the URL is the honest fallback.
      title: title === "" ? parsed.data : title,
      type: values.type,
      notes: values.notes.trim(),
      source: "other",
      extractionNotes: [typeNote],
    },
    tagNames: parseTagNames(values.tags),
  };
}

/** `collectionChoice` is a collection id, "" for none, or the new-collection sentinel. */
export function resolveCollectionId(
  collectionChoice: string,
  createdId: string | null,
): string | undefined {
  if (collectionChoice === NEW_COLLECTION) return createdId ?? undefined;
  return collectionChoice === "" ? undefined : collectionChoice;
}
