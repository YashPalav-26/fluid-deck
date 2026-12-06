/**
 * UI-007 — sidebar tags: create/rename/merge/delete using the Sprint 2
 * repository ops. U6 free-form names (trim, 1–200 chars) are the repository's
 * authority (`normalizeTagName`); this UI only surfaces errors textually.
 *
 * A tag is a pill, not a nav row: tags are many, dense, and often short. The
 * selected state is the accent tint; the dot is the only other mark.
 */
import { useState } from "react";
import type { Tag } from "@fluid-deck/core";
import { Plus } from "lucide-react";
import { cn } from "@fluid-deck/ui";
import { useQueryClient } from "@tanstack/react-query";
import { db } from "../../persistence/db.ts";
import { queryKeys, useTags } from "../../hooks/queries.ts";
import { createTag, deleteTag, listTags, mergeTags, renameTag } from "../../repositories/tags.ts";
import { listTaggedResources } from "../../repositories/relationships.ts";
import { syncTagMerge, syncTagRename, syncResourcesBatch } from "../../services/search.ts";
import { useToast } from "../../contexts/toast.tsx";
import { FormDialog } from "../../features/dialogs/FormDialog.tsx";
import { ConfirmDialog } from "../../features/dialogs/ConfirmDialog.tsx";

interface TagDialogState {
  kind: "create" | "rename" | "merge" | "delete";
  tag?: Tag;
}

export function TagsPanel({
  activeNames,
  onToggle,
  collapsed = false,
}: {
  activeNames: string[];
  onToggle: (normalizedName: string) => void;
  collapsed?: boolean;
}) {
  const tags = useTags();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [dialog, setDialog] = useState<TagDialogState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [mergeTarget, setMergeTarget] = useState("");

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.tags });
    void queryClient.invalidateQueries({ queryKey: queryKeys.collections });
    void queryClient.invalidateQueries({ queryKey: ["resources"] });
  };

  const handleSubmit = async (value: string) => {
    setIsPending(true);
    setFormError(null);
    try {
      if (dialog?.kind === "create") {
        await createTag(db, value.trim());
      } else if (dialog?.kind === "rename" && dialog.tag) {
        await renameTag(db, dialog.tag.id, value.trim());
        void syncTagRename(db, dialog.tag.id);
        pushToast("Tag renamed");
      } else if (dialog?.kind === "merge" && dialog.tag) {
        const targetId = mergeTarget;
        if (!targetId) throw new Error("Choose a tag to merge into");
        const count = await mergeTags(db, dialog.tag.id, targetId);
        void syncTagMerge(db, targetId);
        pushToast(`Merged ${count} resources`);
      }
      invalidate();
      setDialog(null);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not save tag");
    } finally {
      setIsPending(false);
    }
  };

  const handleDelete = async () => {
    if (!dialog?.tag) return;
    setIsPending(true);
    try {
      const tagged = await listTaggedResources(db, dialog.tag.id);
      await deleteTag(db, dialog.tag.id);
      void syncResourcesBatch(
        db,
        tagged.map((r) => r.id),
      );
      invalidate();
      setDialog(null);
      pushToast("Tag deleted");
    } catch {
      setFormError("Could not delete tag");
    } finally {
      setIsPending(false);
    }
  };

  if (collapsed) return null;

  const tagList = tags.data ?? [];

  return (
    <div>
      <div className="flex items-center justify-between px-2 pb-1.5">
        <span className="text-[11px] font-medium tracking-[0.08em] text-ink-3 uppercase">Tags</span>
        <button
          type="button"
          aria-label="New tag"
          onClick={() => setDialog({ kind: "create" })}
          className="flex h-5 w-5 items-center justify-center rounded-[4px] text-ink-3 transition-colors duration-[120ms] hover:bg-hover hover:text-ink"
        >
          <Plus aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>

      {tags.isLoading ? (
        <p className="px-2 text-xs text-ink-3">Loading…</p>
      ) : tagList.length === 0 ? (
        <p className="px-2 text-xs text-ink-3">No tags yet — tag a resource to start.</p>
      ) : (
        <ul className="flex flex-wrap gap-1 px-1">
          {tagList.map((tag) => {
            const active = activeNames.includes(tag.normalizedName);
            return (
              <li key={tag.id} className="group/tag flex items-center">
                <button
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => onToggle(tag.normalizedName)}
                  className={cn(
                    "inline-flex h-[22px] items-center gap-1.5 rounded-full border px-2 text-xs",
                    "transition-colors duration-[120ms] ease-deck",
                    active
                      ? "border-accent/50 bg-accent-soft text-ink"
                      : "border-line-strong text-ink-2 hover:bg-hover hover:text-ink",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn("h-1.5 w-1.5 rounded-full", active ? "bg-accent" : "bg-ink-3")}
                  />
                  {tag.name}
                  <span className="tnum text-[10px] text-ink-3">{tag.usageCount}</span>
                </button>
                <span className="flex w-0 overflow-hidden transition-[width] duration-[120ms] group-hover/tag:w-auto group-focus-within/tag:w-auto">
                  <button
                    type="button"
                    aria-label={`Rename tag ${tag.name}`}
                    onClick={() => setDialog({ kind: "rename", tag })}
                    className="px-1 text-[10px] text-ink-3 hover:text-ink"
                  >
                    edit
                  </button>
                  <button
                    type="button"
                    aria-label={`Merge tag ${tag.name}`}
                    onClick={() => setDialog({ kind: "merge", tag })}
                    className="px-1 text-[10px] text-ink-3 hover:text-ink"
                  >
                    merge
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete tag ${tag.name}`}
                    onClick={() => setDialog({ kind: "delete", tag })}
                    className="px-1 text-[10px] text-ink-3 hover:text-danger"
                  >
                    del
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <FormDialog
        open={dialog?.kind === "create" || dialog?.kind === "rename"}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={dialog?.kind === "rename" ? "Rename tag" : "New tag"}
        description="Free-form names: leading/trailing spaces are trimmed."
        inputLabel="Tag name"
        initialValue={dialog?.kind === "rename" ? (dialog.tag?.name ?? "") : ""}
        error={formError}
        isPending={isPending}
        onSubmit={handleSubmit}
      />
      <FormDialog
        open={dialog?.kind === "merge"}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={`Merge "${dialog?.tag?.name ?? ""}" into…`}
        inputLabel="Target tag"
        initialValue=""
        error={formError}
        isPending={isPending}
        onSubmit={(value) => {
          const target = tagList.find(
            (t) => t.normalizedName === value.trim().normalize("NFC").toLowerCase(),
          );
          if (!target) {
            setFormError("No tag with that name");
            return;
          }
          void (async () => {
            setMergeTarget(target.id);
            await handleSubmit("");
          })();
        }}
      />
      <ConfirmDialog
        open={dialog?.kind === "delete"}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={`Delete tag "${dialog?.tag?.name ?? ""}"?`}
        description="Memberships are removed; resources are kept."
        confirmLabel="Delete"
        onConfirm={handleDelete}
        isPending={isPending}
      />
    </div>
  );
}

export { listTags };
