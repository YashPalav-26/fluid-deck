/**
 * UI-002 - resource grid. Acceptance: 500-item cap + windowing.
 *
 * The service caps results at RESOURCE_GRID_CAP (500); this grid renders a
 * 50-item window that grows on scroll, so DOM size stays bounded without a
 * virtualization library. Skeletons reuse the card's geometry so the page does
 * not jump when data arrives.
 */
import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import type { Resource } from "@fluid-deck/core";
import { cn } from "@fluid-deck/ui";
import { GRID_WINDOW_SIZE, nextWindowSize, windowedResources } from "../../services/library.ts";
import { Button } from "../../components/ui/Button.tsx";
import { Skeleton } from "../../components/ui/Skeleton.tsx";
import { EmptyState } from "../dialogs/EmptyState.tsx";
import { ResourceCard } from "./ResourceCard.tsx";
import { ResourceRow } from "./ResourceRow.tsx";
import type { ViewMode } from "../../contexts/shell.tsx";

interface ResourceGridProps {
  resources: Resource[];
  totalCount: number;
  isLoading: boolean;
  isError: boolean;
  trashed?: boolean;
  emptyTitle: string;
  /** UI-004: search has no matches — the "save a page" hint would be wrong. */
  emptyHint?: string;
  /** Empty state gets the "clear filters" escape hatch when filters are on. */
  onClearFilters?: () => void;
  /** M9-021: ids ticked for export. Omit `onSelectChange` to hide the checkboxes. */
  selectedIds?: ReadonlySet<string>;
  onSelectChange?: (id: string, next: boolean) => void;
  onTrash?: (id: string) => void;
  onRestore?: (id: string) => void;
  onOpen?: (id: string) => void;
  viewMode?: ViewMode;
  onRetry?: () => void;
}

export function ResourceGrid({
  resources,
  totalCount,
  isLoading,
  isError,
  trashed = false,
  emptyTitle,
  emptyHint,
  onClearFilters,
  selectedIds,
  onSelectChange,
  onTrash,
  onRestore,
  onOpen,
  viewMode = "grid",
  onRetry,
}: ResourceGridProps) {
  const [visibleCount, setVisibleCount] = useState(GRID_WINDOW_SIZE);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Reset the window whenever the underlying result set changes identity.
  useEffect(() => {
    setVisibleCount(GRID_WINDOW_SIZE);
  }, [resources]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) {
        setVisibleCount((current) => nextWindowSize(current));
      }
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [resources.length]);

  if (isLoading) {
    return (
      <div
        data-testid="grid-loading"
        aria-busy="true"
        className={cn(
          viewMode === "grid"
            ? "grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4"
            : "space-y-1",
        )}
      >
        {Array.from({ length: 6 }, (_, index) =>
          viewMode === "grid" ? (
            <div key={index} className="overflow-hidden rounded-card border border-line bg-surface">
              <Skeleton className="aspect-[16/10] w-full rounded-none" />
              <div className="space-y-2 p-3">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-2/3" />
              </div>
            </div>
          ) : (
            <div key={index} className="flex h-13 items-center gap-3 px-2">
              <Skeleton className="h-10 w-16" />
              <Skeleton className="h-3.5 flex-1" />
              <Skeleton className="h-3 w-24" />
            </div>
          ),
        )}
      </div>
    );
  }

  if (isError) {
    return (
      <div
        data-testid="grid-error"
        role="alert"
        className="rounded-card border border-line bg-surface p-8 text-center"
      >
        <h2 className="text-base font-medium text-ink">Could not load your library</h2>
        <p className="mt-1 text-sm text-ink-2">
          Your data is untouched. Reload to try again, or retry below.
        </p>
        {onRetry ? (
          <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
            <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
            Retry
          </Button>
        ) : null}
      </div>
    );
  }

  if (resources.length === 0) {
    return (
      <div data-testid="grid-empty">
        <EmptyState
          title={emptyTitle}
          description={
            emptyHint ?? "Save a page with the Fluid Deck extension, or import your bookmarks."
          }
          glow={!trashed}
          action={
            onClearFilters ? (
              <Button variant="secondary" size="sm" onClick={onClearFilters}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  const visible = windowedResources(resources, visibleCount);
  const selectionActive = (selectedIds?.size ?? 0) > 0;

  return (
    <div>
      <p data-testid="grid-count" className="mb-3 text-xs text-ink-3">
        Showing {visible.length} of {totalCount} resources
      </p>

      {viewMode === "grid" ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
          {visible.map((resource) => (
            <ResourceCard
              key={resource.id}
              resource={resource}
              trashed={trashed}
              selected={selectedIds?.has(resource.id) ?? false}
              selectionActive={selectionActive}
              onSelectChange={onSelectChange}
              onTrash={onTrash}
              onRestore={onRestore}
              onOpen={onOpen}
            />
          ))}
        </div>
      ) : (
        <ul className="-mx-2 space-y-0.5">
          {visible.map((resource) => (
            <ResourceRow
              key={resource.id}
              resource={resource}
              trashed={trashed}
              selected={selectedIds?.has(resource.id) ?? false}
              selectionActive={selectionActive}
              onSelectChange={onSelectChange}
              onTrash={onTrash}
              onRestore={onRestore}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}

      {visible.length < resources.length ? <div ref={sentinelRef} aria-hidden="true" /> : null}
      {totalCount > resources.length ? (
        <p className="mt-4 text-center text-xs text-ink-3">
          Grid shows the first {resources.length} of {totalCount} — narrow the view to see more.
        </p>
      ) : null}
    </div>
  );
}
