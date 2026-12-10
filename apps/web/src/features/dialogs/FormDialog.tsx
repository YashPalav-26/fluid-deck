/**
 * UI-009 — small name/label form dialog (new collection, rename collection,
 * new tag, rename/merge tag). Validates with the repo layer; the dialog
 * surfaces Zod errors textually, never silently.
 */
import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { DialogShell } from "./DialogShell.tsx";
import { Input } from "../../components/ui/Input.tsx";
import { Button } from "../../components/ui/Button.tsx";

interface FormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  initialValue?: string;
  inputLabel: string;
  error?: string | null;
  isPending?: boolean;
  onSubmit: (value: string) => void;
}

export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  initialValue = "",
  inputLabel,
  error,
  isPending = false,
  onSubmit,
}: FormDialogProps) {
  const [value, setValue] = useState(initialValue);
  const inputId = useId();

  // The dialog keeps its state while closed, so adopt the new initial value on
  // each open instead of showing what the previous dialog left behind.
  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(value);
  };

  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title={title} description={description}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <label htmlFor={inputId} className="block">
          <span className="text-xs font-medium text-ink-3">{inputLabel}</span>
          <Input
            id={inputId}
            type="text"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            required
            autoFocus
            className="mt-1"
          />
        </label>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={isPending}>
            Save
          </Button>
        </div>
      </form>
    </DialogShell>
  );
}
