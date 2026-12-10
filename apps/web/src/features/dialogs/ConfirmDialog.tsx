/**
 * UI-009 — explicit-confirm dialog for destructive actions (U5 purge,
 * delete collection/tag). The confirm step text includes the count so
 * the user knows what will happen before committing.
 */
import { DialogShell } from "./DialogShell.tsx";
import { Button } from "../../components/ui/Button.tsx";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  isPending?: boolean;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  onConfirm,
  isPending = false,
}: ConfirmDialogProps) {
  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      height="auto"
    >
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={isPending}>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={isPending}>
          {confirmLabel}
        </Button>
      </div>
    </DialogShell>
  );
}
