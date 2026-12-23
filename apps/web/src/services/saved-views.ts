/** Saved smart views: canonical ViewState encoding plus tolerant decode and deleted-reference cleanup. */
import {
  encodeViewState,
  MAX_SAVED_VIEW_NAME_LENGTH,
  parseSavedViewJson,
  type Collection,
  type SavedSearch,
  type Tag,
  type ViewState,
} from "@fluid-deck/core";

export const SAVED_VIEW_NAME_MAX = MAX_SAVED_VIEW_NAME_LENGTH;

/** Stores the canonical encoded query as a JSON string in the existing filterStateJson column. */
export function serializeSavedView(view: ViewState): string {
  return JSON.stringify(encodeViewState(view));
}

export function parseSavedView(raw: string): ViewState | null {
  return parseSavedViewJson(raw);
}

export function savedViewMatches(current: ViewState, saved: ViewState): boolean {
  return encodeViewState(current) === encodeViewState(saved);
}

/** Drops deleted collections and tags; undefined lookup data keeps the reference untouched. */
export function sanitizeSavedView(
  view: ViewState,
  collections: readonly Pick<Collection, "id">[] | undefined,
  tags: readonly Pick<Tag, "normalizedName">[] | undefined,
): ViewState {
  const collectionExists =
    view.collection !== undefined &&
    (collections === undefined ||
      collections.some((collection) => collection.id === view.collection));
  const tagNames = tags === undefined ? null : new Set(tags.map((tag) => tag.normalizedName));
  return {
    ...view,
    collection: collectionExists ? view.collection : undefined,
    tags: tagNames === null ? view.tags : view.tags.filter((name) => tagNames.has(name)),
  };
}

export function validateSavedViewName(
  raw: string,
): { ok: true; name: string } | { ok: false; error: string } {
  const name = raw.trim();
  if (name.length === 0) return { ok: false, error: "Enter a name for this view." };
  if (name.length > SAVED_VIEW_NAME_MAX) {
    return { ok: false, error: `Use ${SAVED_VIEW_NAME_MAX} characters or fewer.` };
  }
  return { ok: true, name };
}

export function readSavedViews(
  items: readonly SavedSearch[],
): Array<{ saved: SavedSearch; view: ViewState }> {
  const result: Array<{ saved: SavedSearch; view: ViewState }> = [];
  for (const saved of items) {
    const view = parseSavedView(saved.filterStateJson);
    if (view) result.push({ saved, view });
  }
  return result;
}
