/** Sidebar saved views: lightweight links with rename and delete, never live count badges. */
import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import type { SavedSearch, ViewState } from "@fluid-deck/core";
import { cn } from "@fluid-deck/ui";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { useToast } from "../../contexts/toast.tsx";
import {
  useDeleteSavedSearch,
  useRenameSavedSearch,
  useSavedSearches,
} from "../../hooks/queries.ts";
import {
  readSavedViews,
  savedViewMatches,
  validateSavedViewName,
} from "../../services/saved-views.ts";
import { ConfirmDialog } from "../dialogs/ConfirmDialog.tsx";
import { FormDialog } from "../dialogs/FormDialog.tsx";

interface SavedViewsPanelProps {
  /** Null outside the library surface so unrelated pages never highlight a view. */
  activeView: ViewState | null;
  onApply: (view: ViewState) => void;
}

export function SavedViewsPanel({ activeView, onApply }: SavedViewsPanelProps) {
  const saved = useSavedSearches();
  const rename = useRenameSavedSearch();
  const remove = useDeleteSavedSearch();
  const { pushToast } = useToast();
  const [renaming, setRenaming] = useState<SavedSearch | null>(null);
  const [deleting, setDeleting] = useState<SavedSearch | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const items = readSavedViews(saved.data ?? []);
  if (items.length === 0) return null;

  const handleRename = async (raw: string) => {
    if (!renaming) return;
    const valid = validateSavedViewName(raw);
    if (!valid.ok) {
      setError(valid.error);
      return;
    }
    setPending(true);
    setError(null);
    try {
      await rename.mutateAsync({ id: renaming.id, name: valid.name });
      pushToast("View renamed");
      setRenaming(null);
    } catch {
      setError("Could not rename this view.");
    } finally {
      setPending(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setPending(true);
    try {
      await remove.mutateAsync(deleting.id);
      pushToast("View deleted");
      setDeleting(null);
    } catch {
      pushToast("Could not delete this view");
    } finally {
      setPending(false);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between px-2 pb-1">
        <span className="text-xs font-medium text-ink-3">Saved views</span>
      </div>
      <ul className="space-y-px">
        {items.map(({ saved: item, view }) => {
          const active = activeView !== null && savedViewMatches(activeView, view);
          return (
            <li
              key={item.id}
              className={cn(
                "group/row relative flex h-8 items-center gap-0.5 rounded-control pr-0.5",
                "max-sm:h-11 [@media(hover:none)]:h-11",
                active ? "bg-raised" : "hover:bg-hover",
              )}
            >
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-accent"
                />
              ) : null}
              <button
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => onApply(view)}
                className={cn(
                  "flex h-full min-w-0 flex-1 items-center truncate px-2 text-left text-sm",
                  active ? "font-medium text-ink" : "text-ink-2 group-hover/row:text-ink",
                )}
              >
                <span className="truncate">{item.name}</span>
              </button>
              <span className="flex shrink-0 items-center">
                <IconButton
                  aria-label={`Rename view ${item.name}`}
                  tone="muted"
                  className="h-6 w-6 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 max-sm:opacity-100 [@media(hover:none)]:opacity-100"
                  onClick={() => {
                    setError(null);
                    setRenaming(item);
                  }}
                >
                  <Pencil aria-hidden="true" className="h-3 w-3" strokeWidth={1.75} />
                </IconButton>
                <IconButton
                  aria-label={`Delete view ${item.name}`}
                  tone="danger"
                  className="h-6 w-6 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 max-sm:opacity-100 [@media(hover:none)]:opacity-100"
                  onClick={() => setDeleting(item)}
                >
                  <Trash2 aria-hidden="true" className="h-3 w-3" strokeWidth={1.75} />
                </IconButton>
              </span>
            </li>
          );
        })}
      </ul>

      <FormDialog
        open={renaming !== null}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
        title="Rename view"
        inputLabel="View name"
        initialValue={renaming?.name ?? ""}
        error={error}
        isPending={pending}
        onSubmit={(value) => void handleRename(value)}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`Delete view "${deleting?.name ?? ""}"?`}
        description="This saved view is removed. Your resources stay."
        confirmLabel="Delete"
        onConfirm={() => void handleDelete()}
        isPending={pending}
      />
    </div>
  );
}
