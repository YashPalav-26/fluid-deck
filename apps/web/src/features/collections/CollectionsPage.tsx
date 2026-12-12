/**
 * `?view=collections` — the collection index. Collection cards need a surface
 * of their own: the sidebar tree is for navigation, not for browsing covers or
 * seeing what is inside a collection before opening it.
 *
 * Create/rename/delete come from `useCollectionDialogs`, the same controller the
 * sidebar uses; nothing here is a second implementation of a collection rule.
 */
import { Plus } from "lucide-react";
import { useCollectionSummaries } from "../../hooks/queries.ts";
import { Button } from "../../components/ui/Button.tsx";
import { Skeleton } from "../../components/ui/Skeleton.tsx";
import { Blur, blurStaggerDelay } from "../../components/ui/animate/blur.tsx";
import { EmptyState } from "../dialogs/EmptyState.tsx";
import { CollectionCard } from "./CollectionCard.tsx";
import { CollectionDialogs, useCollectionDialogs } from "./collection-dialogs.tsx";

interface CollectionsPageProps {
  onOpenCollection: (id: string) => void;
}

export function CollectionsPage({ onOpenCollection }: CollectionsPageProps) {
  const summaries = useCollectionSummaries();
  const dialogs = useCollectionDialogs();
  const items = summaries.data ?? [];

  return (
    <section aria-label="Collections">
      <header className="mb-5 flex items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-[-0.01em] text-ink">Collections</h2>
          <p className="mt-0.5 text-sm text-ink-2">
            <span className="tnum">{items.length}</span>{" "}
            {items.length === 1 ? "collection" : "collections"} in this library
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => dialogs.openCreate()}>
          <Plus aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
          New collection
        </Button>
      </header>

      {summaries.isLoading ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="overflow-hidden rounded-card border border-line">
              <Skeleton className="aspect-[4/3] w-full rounded-none" />
              <div className="space-y-2 p-3">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-3 w-16" />
              </div>
            </div>
          ))}
        </div>
      ) : summaries.isError ? (
        <div role="alert" className="rounded-card border border-line bg-surface p-8 text-center">
          <h2 className="text-base font-medium text-ink">Could not load collections</h2>
          <p className="mt-1 text-sm text-ink-2">Your data is untouched. Reload to try again.</p>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="No collections yet"
          description="Collections group resources without moving them. Create one and add resources from the library."
          action={
            <Button variant="primary" size="sm" onClick={() => dialogs.openCreate()}>
              New collection
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
          {items.map((summary, index) => (
            <Blur
              key={summary.collection.id}
              inView
              initialBlur={8}
              delay={blurStaggerDelay(index)}
              className="min-w-0"
            >
              <CollectionCard
                summary={summary}
                onOpen={() => onOpenCollection(summary.collection.id)}
                onRename={() => dialogs.openRename(summary.collection)}
                onDelete={() => dialogs.openDelete(summary.collection)}
              />
            </Blur>
          ))}
        </div>
      )}

      <CollectionDialogs controller={dialogs} />
    </section>
  );
}
