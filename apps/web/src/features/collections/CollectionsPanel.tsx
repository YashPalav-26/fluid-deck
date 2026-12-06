/**
 * UI-006 — sidebar collection management: a disclosure tree with counts,
 * create/rename/delete, and keyboard-accessible drag reorder (U1 fractional
 * indexing via Sprint 2's `reorderCollection`). Depth warning at 4 levels
 * (U2: warn-only, never blocks).
 *
 * The drag handle is a separate control from the row: dragging a whole row made
 * every click a potential reorder.
 */
import { useState } from "react";
import type { Collection } from "@fluid-deck/core";
import { ChevronRight, GripVertical, Plus, Trash2, Pencil } from "lucide-react";
import { DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import type { DragEndEvent } from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@fluid-deck/ui";
import { db } from "../../persistence/db.ts";
import { useCollectionSummaries, useCollections } from "../../hooks/queries.ts";
import { listCollectionMembers } from "../../repositories/relationships.ts";
import { syncCollectionRename, syncResourcesBatch } from "../../services/search.ts";
import {
  createCollection,
  deleteCollection,
  getCollectionDepth,
  listSiblings,
  renameCollection,
  reorderCollection,
} from "../../repositories/collections.ts";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../hooks/queries.ts";
import { useToast } from "../../contexts/toast.tsx";
import { FormDialog } from "../../features/dialogs/FormDialog.tsx";
import { ConfirmDialog } from "../../features/dialogs/ConfirmDialog.tsx";
import { PopoverContent, PopoverRoot, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { isDepthWarning } from "@fluid-deck/core";

interface Node {
  collection: Collection;
  children: Node[];
  depth: number;
}

export function buildTree(collections: Collection[]): Node[] {
  const childrenByParent = new Map<string | null, Collection[]>();
  for (const c of collections) {
    const key = c.parentId ?? null;
    const list = childrenByParent.get(key) ?? [];
    list.push(c);
    childrenByParent.set(key, list);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.orderIndex - b.orderIndex);
  }
  const make = (parentId: string | null, depth: number): Node[] =>
    (childrenByParent.get(parentId) ?? []).map((collection) => ({
      collection,
      depth,
      children: make(collection.id, depth + 1),
    }));
  return make(null, 1);
}

interface RowProps {
  node: Node;
  activeId: string | null;
  counts: Map<string, number>;
  openIds: ReadonlySet<string>;
  onToggleOpen: (id: string) => void;
  onSelect: (id: string) => void;
  onRename: (collection: Collection) => void;
  onDelete: (collection: Collection) => void;
}

function SortableNode({
  node,
  activeId,
  counts,
  openIds,
  onToggleOpen,
  onSelect,
  onRename,
  onDelete,
}: RowProps) {
  const { collection, children, depth } = node;
  const active = activeId === collection.id;
  const open = openIds.has(collection.id);
  const control = useSortable({ id: collection.id });
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = control;
  const count = counts.get(collection.id) ?? 0;

  return (
    <li
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : 1,
      }}
      ref={setNodeRef}
    >
      <div
        className={cn(
          "group/row relative flex h-8 items-center gap-0.5 rounded-control pr-0.5",
          "transition-colors duration-[120ms] ease-deck",
          active ? "bg-raised" : "hover:bg-hover",
        )}
      >
        {active ? (
          <span
            aria-hidden="true"
            className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-accent"
          />
        ) : null}

        {children.length > 0 ? (
          <button
            type="button"
            aria-label={`${open ? "Collapse" : "Expand"} ${collection.name}`}
            aria-expanded={open}
            onClick={() => onToggleOpen(collection.id)}
            className="ml-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-ink-3 hover:text-ink"
          >
            <ChevronRight
              aria-hidden="true"
              className={cn("h-3 w-3 transition-transform duration-[120ms]", open && "rotate-90")}
              strokeWidth={2}
            />
          </button>
        ) : (
          <span aria-hidden="true" className="ml-1 w-5 shrink-0" />
        )}

        <button
          type="button"
          aria-label={`Collection ${collection.name}`}
          aria-current={active ? "page" : undefined}
          onClick={() => onSelect(collection.id)}
          className={cn(
            "flex h-full min-w-0 flex-1 items-center gap-1 text-left text-sm",
            active ? "font-medium text-ink" : "text-ink-2 group-hover/row:text-ink",
            depth > 1 && "pl-1",
          )}
        >
          <span className="truncate">{collection.name}</span>
          {isDepthWarning(depth) ? (
            <span
              role="note"
              aria-label={`Depth warning: ${collection.name} is at level ${depth}`}
              title={`Depth warning: nesting reaches ${depth} levels (U2)`}
              className="text-xs text-warning"
            >
              ⚠
            </span>
          ) : null}
        </button>

        <span className="tnum shrink-0 text-[11px] text-ink-3">{count > 0 ? count : ""}</span>

        <button
          type="button"
          aria-label={`Reorder ${collection.name}`}
          className="flex h-5 w-4 shrink-0 cursor-grab items-center justify-center text-ink-3 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
          {...attributes}
          {...listeners}
        >
          <GripVertical aria-hidden="true" className="h-3 w-3" strokeWidth={2} />
        </button>

        <PopoverRoot>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`Actions for ${collection.name}`}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-ink-3 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 hover:bg-surface"
            >
              ⋯
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-44 p-1">
            <button
              type="button"
              onClick={() => onRename(collection)}
              className="flex w-full items-center gap-2 rounded-control px-2 py-1.5 text-left text-sm text-ink hover:bg-hover"
            >
              <Pencil aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
              Rename
            </button>
            <button
              type="button"
              onClick={() => onDelete(collection)}
              className="flex w-full items-center gap-2 rounded-control px-2 py-1.5 text-left text-sm text-ink-2 hover:bg-danger-soft hover:text-danger"
            >
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
              Delete
            </button>
          </PopoverContent>
        </PopoverRoot>
      </div>

      {children.length > 0 && open ? (
        <ul className="ml-4 border-l border-line pl-1">
          {children.map((child) => (
            <SortableNode
              key={child.collection.id}
              node={child}
              activeId={activeId}
              counts={counts}
              openIds={openIds}
              onToggleOpen={onToggleOpen}
              onSelect={onSelect}
              onRename={onRename}
              onDelete={onDelete}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

interface CollectionDialogState {
  kind: "create" | "rename" | "delete";
  parentId?: string | null;
  collection?: Collection;
}

export function CollectionsPanel({
  activeId,
  onSelect,
  collapsed = false,
}: {
  activeId: string | null;
  onSelect: (id: string | null) => void;
  collapsed?: boolean;
}) {
  const collections = useCollections();
  const summaries = useCollectionSummaries();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [dialog, setDialog] = useState<CollectionDialogState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [closedIds, setClosedIds] = useState<ReadonlySet<string>>(() => new Set());

  const counts = new Map(
    (summaries.data ?? []).map((summary) => [summary.collection.id, summary.count]),
  );
  // Everything starts expanded; only what the reader collapsed is remembered.
  const openIds = new Set(
    (collections.data ?? []).map((collection) => collection.id).filter((id) => !closedIds.has(id)),
  );

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.collections });
    void queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
    void queryClient.invalidateQueries({ queryKey: ["resources"] });
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    try {
      const moved = await db.collections.get(String(active.id));
      if (!moved) return;
      const siblings = await listSiblings(db, moved.parentId);
      const ids = siblings.map((c) => c.id);
      const from = ids.indexOf(String(active.id));
      const to = ids.indexOf(String(over.id));
      if (from === -1 || to === -1) return;
      ids.splice(from, 1);
      ids.splice(to, 0, String(active.id));
      const newIndex = ids.indexOf(String(active.id));
      await reorderCollection(db, String(active.id), {
        previousId: newIndex > 0 ? ids[newIndex - 1]! : null,
        nextId: newIndex < ids.length - 1 ? ids[newIndex + 1]! : null,
      });
      invalidate();
    } catch {
      pushToast("Could not reorder collection");
    }
  };

  const handleDialogSubmit = async (value: string) => {
    setIsPending(true);
    setFormError(null);
    try {
      if (dialog?.kind === "create") {
        const parentId = dialog.parentId ?? null;
        if (parentId) {
          const depth = await getCollectionDepth(db, parentId);
          if (isDepthWarning(depth + 1)) {
            setFormError(
              `Depth warning: this collection will be at level ${depth + 1} (warn at 4). You can still create it.`,
            );
          }
        }
        await createCollection(db, { name: value.trim(), parentId });
      } else if (dialog?.kind === "rename" && dialog.collection) {
        await renameCollection(db, dialog.collection.id, value.trim());
        void syncCollectionRename(db, dialog.collection.id);
      }
      invalidate();
      setDialog(null);
      pushToast("Saved");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not save");
    } finally {
      setIsPending(false);
    }
  };

  const handleDelete = async () => {
    if (!dialog?.collection) return;
    setIsPending(true);
    try {
      const members = await listCollectionMembers(db, dialog.collection.id);
      await deleteCollection(db, dialog.collection.id);
      void syncResourcesBatch(
        db,
        members.map((r) => r.id),
      );
      invalidate();
      setDialog(null);
      pushToast("Collection deleted");
    } catch {
      setFormError("Could not delete collection");
    } finally {
      setIsPending(false);
    }
  };

  if (collapsed) return null;

  const tree = buildTree(collections.data ?? []);

  return (
    <div>
      <div className="flex items-center justify-between px-2 pb-1">
        <span className="text-[11px] font-medium tracking-[0.08em] text-ink-3 uppercase">
          Collections
        </span>
        <button
          type="button"
          aria-label="New collection"
          onClick={() => setDialog({ kind: "create", parentId: null })}
          className="flex h-5 w-5 items-center justify-center rounded-[4px] text-ink-3 transition-colors duration-[120ms] hover:bg-hover hover:text-ink"
        >
          <Plus aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>

      {collections.isLoading ? (
        <p className="px-2 text-xs text-ink-3">Loading…</p>
      ) : tree.length === 0 ? (
        <p className="px-2 pb-1 text-xs text-ink-3">None yet — create one to start grouping.</p>
      ) : (
        <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
          <SortableContext
            items={(collections.data ?? []).map((c) => c.id)}
            strategy={verticalListSortingStrategy}
          >
            <ul className="space-y-px">
              {tree.map((node) => (
                <SortableNode
                  key={node.collection.id}
                  node={node}
                  activeId={activeId}
                  counts={counts}
                  openIds={openIds}
                  onToggleOpen={(id) =>
                    setClosedIds((current) => {
                      const next = new Set(current);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    })
                  }
                  onSelect={onSelect}
                  onRename={(collection) => setDialog({ kind: "rename", collection })}
                  onDelete={(collection) => setDialog({ kind: "delete", collection })}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      <FormDialog
        open={dialog?.kind === "create" || dialog?.kind === "rename"}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={dialog?.kind === "rename" ? "Rename collection" : "New collection"}
        inputLabel="Name"
        initialValue={dialog?.kind === "rename" ? (dialog.collection?.name ?? "") : ""}
        error={formError}
        isPending={isPending}
        onSubmit={handleDialogSubmit}
      />
      <ConfirmDialog
        open={dialog?.kind === "delete"}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={`Delete "${dialog?.collection?.name ?? ""}"?`}
        description="Collections are deleted; resources are kept (they lose this membership)."
        confirmLabel="Delete"
        onConfirm={handleDelete}
        isPending={isPending}
      />
    </div>
  );
}
