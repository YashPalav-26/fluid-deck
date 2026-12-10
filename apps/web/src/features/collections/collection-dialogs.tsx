/**
 * Create / rename / delete for a collection, in one place.
 *
 * The sidebar tree and the collections page offered the same three dialogs with
 * the same repository calls and the same invalidation; this module owns that
 * once, so a change to collection rules cannot land in only one of them.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isDepthWarning, type Collection } from "@fluid-deck/core";
import { db } from "../../persistence/db.ts";
import { queryKeys } from "../../hooks/queries.ts";
import { useToast } from "../../contexts/toast.tsx";
import { listCollectionMembers } from "../../repositories/relationships.ts";
import { syncCollectionRename, syncResourcesBatch } from "../../services/search.ts";
import {
  createCollection,
  deleteCollection,
  getCollectionDepth,
  renameCollection,
} from "../../repositories/collections.ts";
import { celebrateCreation } from "../../motion/creation-celebration.ts";
import { FormDialog } from "../dialogs/FormDialog.tsx";
import { ConfirmDialog } from "../dialogs/ConfirmDialog.tsx";

type CollectionDialogState =
  | { kind: "create"; parentId: string | null }
  | { kind: "rename"; collection: Collection }
  | { kind: "delete"; collection: Collection };

export interface CollectionDialogsController {
  state: CollectionDialogState | null;
  error: string | null;
  pending: boolean;
  submit: (value: string) => Promise<void>;
  confirmDelete: () => Promise<void>;
  openCreate: (parentId?: string | null) => void;
  openRename: (collection: Collection) => void;
  openDelete: (collection: Collection) => void;
  close: () => void;
}

export function useCollectionDialogs(): CollectionDialogsController {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [state, setState] = useState<CollectionDialogState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.collections });
    void queryClient.invalidateQueries({ queryKey: queryKeys.collectionSummaries });
    void queryClient.invalidateQueries({ queryKey: ["resources"] });
  };

  const submit = async (value: string) => {
    if (!state || state.kind === "delete") return;
    setPending(true);
    setError(null);
    // Only a create announces an id; a rename celebrates nothing.
    let createdId: string | null = null;
    try {
      if (state.kind === "create") {
        const parentId = state.parentId;
        if (parentId) {
          const depth = await getCollectionDepth(db, parentId);
          if (isDepthWarning(depth + 1)) {
            // U2: warn, never block.
            setError(
              `Depth warning: this collection will be at level ${depth + 1} (warn at 4). You can still create it.`,
            );
          }
        }
        const { collection } = await createCollection(db, { name: value.trim(), parentId });
        // The new row celebrates itself once the tree re-reads it.
        createdId = collection.id;
      } else {
        await renameCollection(db, state.collection.id, value.trim());
        void syncCollectionRename(db, state.collection.id);
      }
      invalidate();
      setState(null);
      pushToast("Saved");
      // A new collection is a completion worth celebrating; a rename is not.
      if (createdId) celebrateCreation(createdId, "collection");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save");
    } finally {
      setPending(false);
    }
  };

  const confirmDelete = async () => {
    if (state?.kind !== "delete") return;
    setPending(true);
    try {
      const members = await listCollectionMembers(db, state.collection.id);
      await deleteCollection(db, state.collection.id);
      void syncResourcesBatch(
        db,
        members.map((resource) => resource.id),
      );
      invalidate();
      setState(null);
      pushToast("Collection deleted");
    } catch {
      setError("Could not delete collection");
    } finally {
      setPending(false);
    }
  };

  const open = (next: CollectionDialogState) => {
    setError(null);
    setState(next);
  };

  return {
    state,
    error,
    pending,
    submit,
    confirmDelete,
    openCreate: (parentId = null) => open({ kind: "create", parentId }),
    openRename: (collection) => open({ kind: "rename", collection }),
    openDelete: (collection) => open({ kind: "delete", collection }),
    close: () => setState(null),
  };
}

export function CollectionDialogs({ controller }: { controller: CollectionDialogsController }) {
  const { state, error, pending, submit, confirmDelete, close } = controller;
  const collection = state && state.kind !== "create" ? state.collection : undefined;

  return (
    <>
      <FormDialog
        open={state?.kind === "create" || state?.kind === "rename"}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={state?.kind === "rename" ? "Rename collection" : "New collection"}
        inputLabel="Name"
        initialValue={state?.kind === "rename" ? (collection?.name ?? "") : ""}
        error={error}
        isPending={pending}
        onSubmit={(value) => void submit(value)}
      />
      <ConfirmDialog
        open={state?.kind === "delete"}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={`Delete "${collection?.name ?? ""}"?`}
        description="Collections are deleted; resources are kept (they lose this membership)."
        confirmLabel="Delete"
        onConfirm={() => void confirmDelete()}
        isPending={pending}
      />
    </>
  );
}
