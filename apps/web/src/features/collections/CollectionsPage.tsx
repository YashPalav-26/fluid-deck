/**
 * `?view=collections` — the collection index. Collection cards need a surface
 * of their own: the sidebar tree is for navigation, not for browsing covers or
 * seeing what is inside a collection before opening it.
 *
 * Create/rename/delete go through the same repository calls the sidebar panel
 * uses; nothing here is a second implementation of a collection rule.
 */
import { useState } from "react";
import { Plus } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import type { Collection } from "@fluid-deck/core";
import { db } from "../../persistence/db.ts";
import { queryKeys, useCollectionSummaries } from "../../hooks/queries.ts";
import { useToast } from "../../contexts/toast.tsx";
import {
  createCollection,
  deleteCollection,
  renameCollection,
} from "../../repositories/collections.ts";
import { listCollectionMembers } from "../../repositories/relationships.ts";
import { syncCollectionRename, syncResourcesBatch } from "../../services/search.ts";
import { Button } from "../../components/ui/Button.tsx";
import { Skeleton } from "../../components/ui/Skeleton.tsx";
import { EmptyState } from "../dialogs/EmptyState.tsx";
import { FormDialog } from "../dialogs/FormDialog.tsx";
import { ConfirmDialog } from "../dialogs/ConfirmDialog.tsx";
import { CollectionCard } from "./CollectionCard.tsx";

interface CollectionsPageProps {
  onOpenCollection: (id: string) => void;
}

type DialogState = { kind: "create" | "rename" | "delete"; collection?: Collection } | null;

export function CollectionsPage({ onOpenCollection }: CollectionsPageProps) {
  const summaries = useCollectionSummaries();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.collections });
    void queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
    void queryClient.invalidateQueries({ queryKey: ["resources"] });
  };

  const handleSubmit = async (value: string) => {
    setIsPending(true);
    setFormError(null);
    try {
      if (dialog?.kind === "create") {
        await createCollection(db, { name: value.trim(), parentId: null });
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
        <Button variant="primary" size="sm" onClick={() => setDialog({ kind: "create" })}>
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
            <Button variant="primary" size="sm" onClick={() => setDialog({ kind: "create" })}>
              New collection
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
          {items.map((summary) => (
            <CollectionCard
              key={summary.collection.id}
              summary={summary}
              onOpen={() => onOpenCollection(summary.collection.id)}
              onRename={() => setDialog({ kind: "rename", collection: summary.collection })}
              onDelete={() => setDialog({ kind: "delete", collection: summary.collection })}
            />
          ))}
        </div>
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
        onSubmit={handleSubmit}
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
    </section>
  );
}
