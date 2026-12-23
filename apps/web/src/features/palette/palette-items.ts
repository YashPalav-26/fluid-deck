import { useMemo } from "react";
import type { ViewState } from "@fluid-deck/core";
import { useCollections, useSavedSearches, useTags } from "../../hooks/queries.ts";
import { readSavedViews } from "../../services/saved-views.ts";

export interface SavedViewItem {
  id: string;
  name: string;
  view: ViewState;
}

export function useCollectionItems() {
  return useCollections().data ?? [];
}

export function useTagItems() {
  return useTags().data ?? [];
}

export function useSavedViewItems(): SavedViewItem[] {
  const saved = useSavedSearches().data;
  return useMemo(
    () =>
      readSavedViews(saved ?? []).map(({ saved: item, view }) => ({
        id: item.id,
        name: item.name,
        view,
      })),
    [saved],
  );
}
