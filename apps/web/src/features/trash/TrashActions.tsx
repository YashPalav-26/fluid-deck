/**
 * The two trash actions, kept in one place so the Danger zone and the Trash
 * view cannot drift apart.
 *
 * Each button carries the count of the set it actually deletes: "Purge expired"
 * deletes the items past the retention window, "Empty trash" deletes every
 * trashed item whatever its age. The counts are handed in from the caller,
 * which reads them from the same query the delete path uses.
 */
import { useState } from "react";
import { Button, type ButtonSize } from "../../components/ui/Button.tsx";
import { useToast } from "../../contexts/toast.tsx";
import { ConfirmDialog } from "../dialogs/ConfirmDialog.tsx";
import { useEmptyTrash, usePurgeExpiredTrash, useTrashCounts } from "../../hooks/queries.ts";

function plural(count: number): string {
  return count === 1 ? "item" : "items";
}

/** Deletes only the trashed items that are past the retention window. */
export function PurgeExpiredButton({
  expiredCount,
  retentionDays,
  size = "sm",
}: {
  expiredCount: number;
  retentionDays: number;
  size?: ButtonSize;
}) {
  const { pushToast } = useToast();
  const [open, setOpen] = useState(false);
  const purge = usePurgeExpiredTrash();

  return (
    <>
      <Button
        variant="secondary"
        size={size}
        disabled={expiredCount === 0}
        onClick={() => setOpen(true)}
      >
        Purge expired ({expiredCount})
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Purge ${expiredCount} expired ${plural(expiredCount)}?`}
        description={`Permanently deletes ${expiredCount} ${plural(expiredCount)} older than ${retentionDays} days from trash. Items newer than that stay in trash. This cannot be undone.`}
        confirmLabel="Purge expired"
        isPending={purge.isPending}
        onConfirm={() =>
          purge.mutate(
            { retentionDays },
            {
              onSuccess: ({ purged }) => {
                setOpen(false);
                pushToast(`Purged ${purged} expired ${plural(purged)}`);
              },
              onError: () => pushToast("Could not purge expired items"),
            },
          )
        }
      />
    </>
  );
}

/** Deletes every trashed item, whatever its age. */
export function EmptyTrashButton({
  totalCount,
  size = "sm",
}: {
  totalCount: number;
  size?: ButtonSize;
}) {
  const { pushToast } = useToast();
  const [open, setOpen] = useState(false);
  const empty = useEmptyTrash();

  return (
    <>
      <Button
        variant="danger"
        size={size}
        disabled={totalCount === 0}
        onClick={() => setOpen(true)}
      >
        Empty trash ({totalCount})
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Empty trash? ${totalCount} ${plural(totalCount)} will be deleted permanently.`}
        description={`Permanently deletes all ${totalCount} ${plural(totalCount)} in trash, regardless of age. This cannot be undone.`}
        confirmLabel="Empty trash"
        isPending={empty.isPending}
        onConfirm={() =>
          empty.mutate(undefined, {
            onSuccess: ({ emptied }) => {
              setOpen(false);
              // An empty trash is a no-op, not a deletion of zero items.
              pushToast(
                emptied === 0
                  ? "Trash was already empty"
                  : `Emptied ${emptied} ${plural(emptied)} from trash`,
              );
            },
            onError: () => pushToast("Could not empty trash"),
          })
        }
      />
    </>
  );
}

/** The action row of the Trash view. */
export function TrashViewActions() {
  const counts = useTrashCounts();
  const totalCount = counts.data?.totalTrashCount ?? 0;

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-ink-2">
        {totalCount === 0
          ? "Trash is empty."
          : `${totalCount} ${plural(totalCount)} in trash. Restoring an item puts it back in the library.`}
      </p>
      <EmptyTrashButton totalCount={totalCount} />
    </div>
  );
}
