/**
 * UI-008 — capture inbox view: Dated and Linked tabs over the same resource
 * rows as the grid. The capture extension (M6) feeds this view; today it reads
 * existing Dexie data.
 *
 * The inbox is a *view*, not a separate queue: `getDatedResources` is every live
 * resource newest-first and `getLinkedResources` is the subset with at least one
 * collection membership. That is the whole "inbox to library" model — filing a
 * capture into a collection is what takes it out of the unorganized set, so the
 * collection picker is the triage action here. There is no accept flag in the
 * schema and none is invented for this screen.
 */
import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Plus, Trash2, Upload } from "lucide-react";
import { cn } from "@fluid-deck/ui";
import { db } from "../../persistence/db.ts";
import { getDatedResources, getLinkedResources } from "../../services/inbox.ts";
import { useAssignTag, useMarkOpened, useTags, useTrashResource } from "../../hooks/queries.ts";
import { useToast } from "../../contexts/toast.tsx";
import { EmptyState } from "../dialogs/EmptyState.tsx";
import { Skeleton } from "../../components/ui/Skeleton.tsx";
import { BlurFade } from "../../components/ui/blur-fade.tsx";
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
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          {/* The header already prints this title, so the heading stays for the
              document outline and the name the e2e suite asks for, not the eye. */}
          <h2 className="sr-only">Capture inbox</h2>
          <p className="mt-0.5 text-sm text-ink-2">
            Newly captured resources land here before they are organized.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {onAddResource ? (
            <Button variant="secondary" size="sm" onClick={onAddResource}>
              <Plus aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
              Add resource
            </Button>
          ) : null}
          {onImport ? (
            <Button variant="secondary" size="sm" onClick={onImport}>
              <Upload aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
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
            <Skeleton key={index} className="h-13 w-full" />
          ))}
        </div>
      ) : resources.length === 0 ? (
        <EmptyState
          title="Inbox is empty"
          description="Save a page with the Fluid Deck extension, add one by hand, or import your bookmarks."
          action={
            <>
              {onAddResource ? (
                <Button variant="primary" size="sm" onClick={onAddResource}>
                  <Plus aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
                  Add resource
                </Button>
              ) : null}
              {onImport ? (
                <Button variant="secondary" size="sm" onClick={onImport}>
                  <Upload aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
                  Import bookmarks
                </Button>
              ) : null}
            </>
          }
        />
      ) : (
        <>
          {/* One entrance for the list, keyed to the tab: a row-level wrapper
              would put a div between `ul` and its `li`s. */}
          <BlurFade key={tab}>
            <ul className="divide-y divide-line">
              {resources.map((resource) => {
                const selected = selectedIds.has(resource.id);
                return (
                  <li
                    key={resource.id}
                    data-selected={selected ? "" : undefined}
                    className="group relative flex h-13 items-center gap-2"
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
                        "max-sm:h-11 max-sm:opacity-100",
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
                      domain={resource.domain}
                      title={resource.title}
                      faviconUrl={resource.faviconUrl}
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
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-control px-2 text-xs text-ink-3 transition-colors duration-[120ms] hover:bg-hover hover:text-ink max-sm:h-11"
                    >
                      Open
                      <ExternalLink aria-hidden="true" className="h-3 w-3" strokeWidth={1.75} />
                    </a>
                    <IconButton
                      aria-label={`Move ${resource.title} to trash`}
                      tone="danger"
                      className="shrink-0"
                      onClick={() => void moveToTrash([resource.id])}
                    >
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
          </BlurFade>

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
