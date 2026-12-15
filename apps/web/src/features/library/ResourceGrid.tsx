/**
 * UI-002 - resource grid. Acceptance: 500-item cap + windowing.
 *
 * The service caps results at RESOURCE_GRID_CAP (500); this grid renders a
 * 50-item window that grows on scroll, so DOM size stays bounded without a
 * virtualization library. Skeletons reuse the card's geometry so the page does
 * not jump when data arrives.
 *
 * Phase 2: the window reveals through Animate UI's `Blur` — 20ms between
 * neighbours, capped at 160ms — and every card slides to its new slot when the
 * filter set changes. There is deliberately no `AnimatePresence` here: an exit animation
 * on `resource-card` would keep removed nodes in the DOM and make
 * `toHaveCount` assertions racy.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { LayoutGroup } from "motion/react";
import * as m from "motion/react-m";
import type { Resource } from "@fluid-deck/core";
import { cn } from "@fluid-deck/ui";
import { GRID_WINDOW_SIZE, nextWindowSize, windowedResources } from "../../services/library.ts";
import { cascadeContainer } from "../../motion/presets.ts";
import { Blur, blurStaggerDelay } from "../../components/ui/animate/blur.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Skeleton } from "../../components/ui/Skeleton.tsx";
import { EmptyState } from "../dialogs/EmptyState.tsx";
import { ResourceCard } from "./ResourceCard.tsx";
import { ResourceRow } from "./ResourceRow.tsx";
import type { ViewMode } from "../../contexts/shell.tsx";

/**
 * Module level on purpose: a component declared inside the render would get a
 * new identity on every pass and remount every card.
 */
function Entrance({
  enabled,
  index,
  children,
}: {
  enabled: boolean;
  index: number;
  children: ReactNode;
}) {
  if (!enabled) return <>{children}</>;
  return (
    <Blur
      inView
      initialBlur={8}
      delay={blurStaggerDelay(index)}
      className="min-w-0"
      data-testid="resource-card-entrance"
    >
      {children}
    </Blur>
  );
}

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
  /** Opens Reader View for a resource. */
  onRead?: (id: string) => void;
  /** Body-match snippets keyed by resource id (search results only). */
  snippets?: Record<string, string>;
  viewMode?: ViewMode;
  onRetry?: () => void;
  /** Empty-state actions: the two things a new library needs. */
  onAddResource?: () => void;
  onImport?: () => void;
  /** Stage 0: seed a demo library so a first-time visitor sees what the app does. */
  onLoadSample?: () => void;
  /** True while the sample seed is running; the button disables itself. */
  isSampleLoading?: boolean;
  /** Offered from an empty collection, where the inbox is the other source. */
  onGoInbox?: () => void;
  /**
   * The blur entrance. Off for a live search result set: it remounts on every
   * keystroke, and an entrance there is noise rather than a welcome.
   */
  entrance?: boolean;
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
  onRead,
  snippets,
  viewMode = "grid",
  onRetry,
  onAddResource,
  onImport,
  onLoadSample,
  isSampleLoading = false,
  onGoInbox,
  entrance = true,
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
            onAddResource || onImport || onLoadSample || onGoInbox || onClearFilters ? (
              <>
                {onAddResource ? (
                  <Button variant="primary" size="sm" onClick={onAddResource}>
                    Add resource
                  </Button>
                ) : null}
                {onImport ? (
                  <Button variant="secondary" size="sm" onClick={onImport}>
                    Import bookmarks
                  </Button>
                ) : null}
                {onLoadSample ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={onLoadSample}
                    disabled={isSampleLoading}
                  >
                    {isSampleLoading ? "Loading sample…" : "Load sample library"}
                  </Button>
                ) : null}
                {onGoInbox ? (
                  <Button variant="ghost" size="sm" onClick={onGoInbox}>
                    Capture inbox
                  </Button>
                ) : null}
                {onClearFilters ? (
                  <Button variant="secondary" size="sm" onClick={onClearFilters}>
                    Clear filters
                  </Button>
                ) : null}
              </>
            ) : undefined
          }
        />
      </div>
    );
  }

  const visible = windowedResources(resources, visibleCount);
  const selectionActive = (selectedIds?.size ?? 0) > 0;

  // `key={viewMode}` remounts the list on a view switch, so grid and list both
  // play their cascade instead of morphing twenty cards into twenty rows.
  const cascade = { variants: cascadeContainer, initial: "hidden", animate: "show" } as const;
  return (
    <div>
      <p data-testid="grid-count" className="mb-3 text-xs text-ink-3">
        Showing {visible.length} of {totalCount} resources
      </p>

      <LayoutGroup>
        {viewMode === "grid" ? (
          <m.div
            key={viewMode}
            {...cascade}
            className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4"
          >
            {visible.map((resource, index) => (
              <Entrance key={resource.id} enabled={entrance} index={index}>
                <ResourceCard
                  resource={resource}
                  index={index}
                  trashed={trashed}
                  selected={selectedIds?.has(resource.id) ?? false}
                  selectionActive={selectionActive}
                  onSelectChange={onSelectChange}
                  onTrash={onTrash}
                  onRestore={onRestore}
                  onOpen={onOpen}
                  onRead={onRead}
                  snippet={snippets?.[resource.id]}
                />
              </Entrance>
            ))}
          </m.div>
        ) : (
          <m.ul key={viewMode} {...cascade} className="-mx-2 space-y-0.5">
            {visible.map((resource, index) => (
              <ResourceRow
                key={resource.id}
                resource={resource}
                index={index}
                reveal={entrance}
                trashed={trashed}
                selected={selectedIds?.has(resource.id) ?? false}
                selectionActive={selectionActive}
                onSelectChange={onSelectChange}
                onTrash={onTrash}
                onRestore={onRestore}
                onOpen={onOpen}
                onRead={onRead}
                snippet={snippets?.[resource.id]}
              />
            ))}
          </m.ul>
        )}
      </LayoutGroup>

      {visible.length < resources.length ? <div ref={sentinelRef} aria-hidden="true" /> : null}
      {totalCount > resources.length ? (
        <p className="mt-4 text-center text-xs text-ink-3">
          Grid shows the first {resources.length} of {totalCount}. Narrow the view to see more.
        </p>
      ) : null}
    </div>
  );
}
