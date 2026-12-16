import { useCollections, useTags } from "../../hooks/queries.ts";

export function useCollectionItems() {
  return useCollections().data ?? [];
}

export function useTagItems() {
  return useTags().data ?? [];
}
