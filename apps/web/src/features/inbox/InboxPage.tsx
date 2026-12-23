/** Capture inbox view: Dated is live unorganized resources; Linked is filed resources. */
import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Plus, Trash2, Upload } from "lucide-react";
import { cn } from "@fluid-deck/ui";
import { db } from "../../persistence/db.ts";
import { getDatedResources, getLinkedResources } from "../../services/inbox.ts";
import { GRID_WINDOW_SIZE } from "../../services/library.ts";
import { useAssignTag, useMarkOpened, useTags, useTrashResource } from "../../hooks/queries.ts";
import { useToast } from "../../contexts/toast.tsx";
import { EmptyState } from "../dialogs/EmptyState.tsx";
import { Skeleton } from "../../components/ui/Skeleton.tsx";
import { Blur, blurStaggerDelay } from "../../components/ui/animate/blur.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { Thumbnail } from "../library/Thumbnail.tsx";
import { SelectionBar } from "../library/SelectionBar.tsx";
import { CollectionPopover } from "../library/CollectionPopover.tsx";
import { CreationParticles } from "../../components/ui/animate/creation-particles.tsx";

type InboxTab = "dated" | "linked";

const TABS: { id: InboxTab; label: string }[] = [
  { id: "dated", label: "Dated" },
  { id: "linked", label: "Linked" },
];

interface InboxPageProps {
  onAddResource?: () => void;
  onImport?: () => void;
}

export function InboxPage({ onAddResource, onImport }: InboxPageProps) {
  const [tab, setTab] = useState<InboxTab>("dated");
  const [visibleCount, setVisibleCount] = useState(GRID_WINDOW_SIZE);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const markOpened = useMarkOpened();
  const trashResource = useTrashResource();
  const assignTag = useAssignTag();
  const tags = useTags();
  const { pushToast } = useToast();
  const query = useQuery({
    queryKey: ["inbox", tab],
    queryFn: () => (tab === "dated" ? getDatedResources(db) : getLinkedResources(db)),
  });

  const resources = query.data ?? [];
  const visible = resources.slice(0, visibleCount);

  // Only a tab change resets the window; refetches keep what the reader expanded.
  useEffect(() => {
    setVisibleCount(GRID_WINDOW_SIZE);
  }, [tab]);

  // Switching tabs changes the result set, so a selection of rows that are no
  // longer on screen is dropped: a bulk action must never hit invisible items.
  const selectTab = (next: InboxTab) => {
    setTab(next);
    setSelectedIds(new Set());
  };

  const toggleSelection = useCallback((id: string, next: boolean) => {
    setSelectedIds((current) => {
      const updated = new Set(current);
      if (next) updated.add(id);
      else updated.delete(id);
      return updated;
    });
  }, []);

  const moveToTrash = async (ids: readonly string[]) => {
    try {
      for (const id of ids) await trashResource.mutateAsync(id);
      setSelectedIds(new Set());
      pushToast(ids.length === 1 ? "Moved to trash" : `Moved ${ids.length} items to trash`);
    } catch {
      pushToast("Could not move items to trash");
    }
  };

  return (
    <section aria-label="Capture inbox">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          {/* The header already prints this title, so the heading stays for the
              document outline and the name the e2e suite asks for, not the eye. */}
          <h2 className="sr-only">Capture inbox</h2>
          <p className="mt-0.5 text-sm text-ink-2">
            New captures land here until you file them into a collection.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {onAddResource ? (
            <Button variant="secondary" size="sm" onClick={onAddResource}>
              <Plus aria-hidden="true" className="h-4 w-4" strokeWidth={1.5} />
              Add resource
            </Button>
          ) : null}
          {onImport ? (
            <Button variant="secondary" size="sm" onClick={onImport}>
              <Upload aria-hidden="true" className="h-4 w-4" strokeWidth={1.5} />
              Import bookmarks
            </Button>
          ) : null}
        </div>
      </header>

      <div role="tablist" aria-label="Inbox filters" className="mb-4 flex gap-1">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => selectTab(item.id)}
            className={cn(
              "inline-flex h-8 items-center rounded-control px-3 text-sm",
              "transition-colors duration-[120ms] ease-deck",
              tab === item.id
                ? "bg-raised font-medium text-ink"
                : "text-ink-3 hover:bg-hover hover:text-ink",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {query.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-14 w-full" />
          ))}
        </div>
      ) : resources.length === 0 ? (
        <EmptyState
          title={tab === "dated" ? "Inbox is empty" : "No linked resources"}
          description={
            tab === "dated"
              ? "Save a page with the Fluid Deck extension, add one by hand, or import your bookmarks."
              : "Resources filed into a collection appear here."
          }
          action={
            <>
              {onAddResource ? (
                <Button variant="primary" size="sm" onClick={onAddResource}>
                  <Plus aria-hidden="true" className="h-4 w-4" strokeWidth={1.5} />
                  Add resource
                </Button>
              ) : null}
              {onImport ? (
                <Button variant="secondary" size="sm" onClick={onImport}>
                  <Upload aria-hidden="true" className="h-4 w-4" strokeWidth={1.5} />
                  Import bookmarks
                </Button>
              ) : null}
            </>
          }
        />
      ) : (
        <>
          {/* Each row is its own `li` and its own blur: Animate UI's `as="li"`
              keeps the `ul > li` shape the e2e suite selects on. */}
          <ul className="divide-y divide-line">
            {visible.map((resource, index) => {
              const selected = selectedIds.has(resource.id);
              return (
                <Blur
                  as="li"
                  key={resource.id}
                  inView
                  initialBlur={7}
                  delay={blurStaggerDelay(index)}
                  data-selected={selected ? "" : undefined}
                  className={cn(
                    "group relative flex h-14 items-center gap-2.5 rounded-control px-2",
                    "transition-colors duration-[120ms] ease-deck",
                    selected ? "bg-raised/70" : "hover:bg-hover/40",
                  )}
                >
                  {/* A capture or a hand-added resource bursts on its own row. */}
                  <CreationParticles
                    id={resource.id}
                    kind="resource"
                    side="left"
                    sideOffset={-24}
                  />
                  <label
                    className={cn(
                      "flex h-8 w-6 shrink-0 items-center justify-center",
                      "opacity-0 transition-opacity duration-[120ms] group-hover:opacity-100 group-focus-within:opacity-100 has-[:checked]:opacity-100",
                      selectedIds.size > 0 && "opacity-100",
                      "max-sm:h-11 max-sm:w-11 max-sm:opacity-100 [@media(hover:none)]:h-11 [@media(hover:none)]:w-11 [@media(hover:none)]:opacity-100",
                    )}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Select ${resource.title}`}
                      checked={selected}
                      onChange={(event) => toggleSelection(resource.id, event.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--accent)]"
                    />
                  </label>
                  {/* The capture is the proof of what was saved: show it first. */}
                  <Thumbnail
                    layout="compact"
                    thumbnail={resource.thumbnail}
                    thumbnailUrl={resource.thumbnailUrl}
                    url={resource.url}
                    domain={resource.domain}
                    title={resource.title}
                    faviconUrl={resource.faviconUrl}
                    coverColor={resource.coverColor}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{resource.title}</p>
                    <p className="truncate font-mono text-xs text-ink-3">{resource.domain}</p>
                  </div>
                  <CollectionPopover
                    resourceId={resource.id}
                    title={resource.title}
                    className="shrink-0"
                  />
                  <a
                    href={resource.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    onClick={() => markOpened.mutate(resource.id)}
                    aria-label={`Open ${resource.title}`}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-control px-2 text-xs text-ink-3 transition-colors duration-[120ms] hover:bg-hover hover:text-ink max-sm:h-11 [@media(hover:none)]:h-11"
                  >
                    Open
                    <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </a>
                  <IconButton
                    aria-label={`Move ${resource.title} to trash`}
                    tone="danger"
                    className="shrink-0"
                    onClick={() => void moveToTrash([resource.id])}
                  >
                    <Trash2 aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </IconButton>
                </Blur>
              );
            })}
          </ul>

          {visible.length < resources.length ? (
            <div className="mt-3 flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setVisibleCount((current) => current + GRID_WINDOW_SIZE)}
              >
                Show more
              </Button>
            </div>
          ) : null}

          <SelectionBar
            open={selectedIds.size > 0}
            count={selectedIds.size}
            resourceIds={[...selectedIds]}
            tags={tags.data ?? []}
            onClear={() => setSelectedIds(new Set())}
            onTrash={() => void moveToTrash([...selectedIds])}
            onTag={(tagId) => {
              const ids = [...selectedIds];
              assignTag.mutate(
                { ids, tagId },
                {
                  onSuccess: () =>
                    pushToast(
                      ids.length === 1 ? "Tagged 1 resource" : `Tagged ${ids.length} resources`,
                    ),
                  onError: () => pushToast("Could not tag resources"),
                },
              );
            }}
          />
        </>
      )}
    </section>
  );
}
