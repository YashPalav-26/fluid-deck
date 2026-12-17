/** Shared trash actions; each button shows the count of the set it deletes. */
import { useState } from "react";
import { DEFAULT_PURGE_RETENTION_DAYS } from "@fluid-deck/core";
import { Button, type ButtonSize } from "../../components/ui/Button.tsx";
import { useToast } from "../../contexts/toast.tsx";
import { ConfirmDialog } from "../dialogs/ConfirmDialog.tsx";
import {
  useEmptyTrash,
  usePurgeExpiredTrash,
  usePurgeRetentionDays,
  useTrashCounts,
} from "../../hooks/queries.ts";

function plural(count: number): string {
  return count === 1 ? "item" : "items";
}

export function PurgeExpiredButton({
  expiredCount,
  retentionDays,
  size = "sm",
  disabled = false,
}: {
  expiredCount: number;
  retentionDays: number;
  size?: ButtonSize;
  disabled?: boolean;
}) {
  const { pushToast } = useToast();
  const [open, setOpen] = useState(false);
  const purge = usePurgeExpiredTrash();

  return (
    <>
      <Button
        variant="secondary"
        size={size}
        disabled={disabled || expiredCount === 0}
        aria-label={`Purge expired, ${expiredCount} ${plural(expiredCount)}`}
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
        aria-label={`Empty trash, ${totalCount} ${plural(totalCount)}`}
        onClick={() => setOpen(true)}
      >
        Empty trash ({totalCount})
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Empty ${totalCount} trashed ${plural(totalCount)}?`}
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
  const retention = usePurgeRetentionDays();
  // On a failed read, fall back to the default window instead of hiding the actions forever.
  const savedDays =
    retention.data ?? (retention.isError ? DEFAULT_PURGE_RETENTION_DAYS : undefined);
  const counts = useTrashCounts(savedDays, { enabled: savedDays !== undefined });

  if (savedDays === undefined || counts.data === undefined) {
    return <div className="mb-3 h-9" aria-hidden="true" />;
  }

  const { totalTrashCount: totalCount, expiredTrashCount: expiredCount } = counts.data;

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-ink-2">
        {totalCount === 0
          ? "Trash is empty."
          : `${totalCount} ${plural(totalCount)} in trash. Restoring an item puts it back in the library.`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <PurgeExpiredButton expiredCount={expiredCount} retentionDays={savedDays} />
        <EmptyTrashButton totalCount={totalCount} />
      </div>
    </div>
  );
}
