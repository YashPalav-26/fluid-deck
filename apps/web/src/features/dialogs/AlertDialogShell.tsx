/**
 * AlertDialogShell — the destructive-confirmation shell, on the same Animate UI
 * dialog primitive as every other modal.
 *
 * It is a dialog with `role="alertdialog"`: the overlay fades and blurs, the
 * panel tips forward from `perspective(500px) rotateX(-20deg) scale(0.8)` and
 * comes upright on the same spring, and the exit is the primitive's 0.2s push.
 * Below 768px it is the app's bottom sheet, exactly like `DialogShell`, so a
 * projection can never push the phone page sideways.
 *
 * Two things are its own, because it confirms a destructive action:
 * - an outside click does not dismiss it. Dismissing by accident is not a
 *   confirmation, and returning is cheap; Escape and the Cancel button are the
 *   ways out that a keyboard user already has;
 * - it is announced as an alert dialog, so a screen reader says which action is
 *   being confirmed before it says anything else.
 *
 * Reduced motion: opacity only — no tilt, no scale, no blur.
 * This file shares `MOBILE_SHEET_QUERY` and `useReturnFocus` with `DialogShell`;
 * there is no second copy of either.
 */
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@fluid-deck/ui";
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from "../../components/ui/animate/dialog.tsx";
import { useReturnFocus } from "./useReturnFocus.ts";

interface AlertDialogShellProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}

export function AlertDialogShell({
  open,
  onOpenChange,
  title,
  description,
  children,
}: AlertDialogShellProps) {
  const onCloseAutoFocus = useReturnFocus(open);

  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay />
        <DialogContent
          role="alertdialog"
          aria-label={title}
          data-testid="alert-dialog-panel"
          onCloseAutoFocus={onCloseAutoFocus}
          onInteractOutside={(event) => event.preventDefault()}
          className={cn(
            "deck-alert-content",
            "fixed top-1/2 left-1/2 z-[var(--z-dialog)] max-h-[85dvh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2",
            "overflow-auto overscroll-contain rounded-dialog border border-line bg-surface p-6 shadow-dialog focus:outline-none",
            // The phone geometry is the shared bottom sheet.
            "max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:h-auto max-md:max-h-[92svh]",
            "max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0",
            "max-md:rounded-t-dialog max-md:rounded-b-none max-md:px-4 max-md:pt-5",
          )}
        >
          <span
            aria-hidden="true"
            className="mx-auto mb-3 hidden h-1 w-10 rounded-full bg-line-strong max-md:block"
          />
          <div className="min-w-0 pr-8">
            <DialogTitle className="text-base font-semibold tracking-[-0.01em] text-ink">
              {title}
            </DialogTitle>
            {description ? (
              <DialogDescription className="mt-1 text-sm text-ink-2">
                {description}
              </DialogDescription>
            ) : null}
          </div>
          <div className="mt-4">{children}</div>
          <DialogClose asChild>
            <button
              type="button"
              aria-label="Close"
              className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-control text-ink-3 transition-colors duration-[120ms] ease-deck hover:bg-hover hover:text-ink"
            >
              <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </DialogClose>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  );
}
