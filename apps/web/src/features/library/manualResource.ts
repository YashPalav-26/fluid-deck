/** Pure manual-add helpers; validation reuses httpUrlSchema so bad URLs are explained before a transaction. */
import {
  detectResourceType,
  httpUrlSchema,
  isGitHubRepoLike,
  parseGitHubUrl,
  suggestGitHubTitle,
  type ResourceInput,
  type ResourceType,
} from "@fluid-deck/core";

export const NEW_COLLECTION = "__new_collection__";

export interface ResourceFormValues {
  url: string;
  title: string;
  type: ResourceType;
  notes: string;
  tags: string;
}

export const EMPTY_RESOURCE_FORM: ResourceFormValues = {
  url: "",
  title: "",
  type: "other",
  notes: "",
  tags: "",
};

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

/** Offline title suggestion for GitHub repo/skill URLs; never touches non-GitHub links. */
export function suggestGitHubTitleForUrl(rawUrl: string): string | undefined {
  const info = parseGitHubUrl(rawUrl);
  if (!isGitHubRepoLike(info)) return undefined;
  return suggestGitHubTitle(info);
}

/** Type shown for a URL: the user's choice when set, otherwise the detected type. */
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
      // An untitled resource is hard to find again; GitHub links get the repo name.
      title: title === "" ? (suggestGitHubTitleForUrl(parsed.data) ?? parsed.data) : title,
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
