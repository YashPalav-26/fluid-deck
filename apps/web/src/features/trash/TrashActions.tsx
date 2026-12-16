/** Shared trash actions; each button shows the count of the set it deletes. */
import { useState } from "react";
import { DEFAULT_PURGE_RETENTION_DAYS } from "@fluid-deck/core";
import { Button, type ButtonSize } from "../../components/ui/Button.tsx";
import { useToast } from "../../contexts/toast.tsx";
import { ConfirmDialog } from "../dialogs/ConfirmDialog.tsx";
import {
  useEmptyTrash,
  usePurgeExpiredTrash,
  useRetentionDays,
  useTrashCounts,
} from "../../hooks/queries.ts";

function plural(count: number): string {
  return count === 1 ? "item" : "items";
}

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
        Purge expired
        {expiredCount > 0 ? (
          <span className="tnum rounded-full bg-line px-1.5 text-[11px] leading-4 text-ink-2">
            {expiredCount}
          </span>
        ) : null}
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

export function TrashViewActions() {
  const retentionDays = useRetentionDays().data ?? DEFAULT_PURGE_RETENTION_DAYS;
  const counts = useTrashCounts(retentionDays);
  const totalCount = counts.data?.totalTrashCount ?? 0;
  const expiredCount = counts.data?.expiredTrashCount ?? 0;

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-ink-2">
        {totalCount === 0
          ? "Trash is empty."
          : `${totalCount} ${plural(totalCount)} in trash. Restoring an item puts it back in the library.`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <PurgeExpiredButton expiredCount={expiredCount} retentionDays={retentionDays} />
        <EmptyTrashButton totalCount={totalCount} />
      </div>
    </div>
  );
}
