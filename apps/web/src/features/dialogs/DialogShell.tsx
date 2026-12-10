/**
 * UI-009 — one accessible dialog shell on Radix primitives.
 * Radix provides the focus trap, focus restore, Esc stack and `aria-modal`.
 *
 * Below 768px the same component becomes a bottom sheet at 92dvh: it is the
 * same dialog, not a second implementation. (No `vaul` dependency is added —
 * the sheet is a layout, not a new interaction model.)
 */
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

interface DialogShellProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /**
   * `full` fills the mobile sheet (forms with a lot of content); `auto` hugs
   * short content such as a confirmation, capped at the sheet height.
   */
  height?: "full" | "auto";
  children: ReactNode;
}

export function DialogShell({
  open,
  onOpenChange,
  title,
  description,
  height = "full",
  children,
}: DialogShellProps) {
  // These dialogs are opened by plain buttons, not by a Radix `Dialog.Trigger`,
  // so Radix has no trigger to restore focus to and the focus would fall back
  // to the document. Remember the last focused element outside the dialog and
  // put the focus back when it closes.
  const restoreFocusTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) return;
    const remember = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && target !== document.body) restoreFocusTo.current = target;
    };
    document.addEventListener("focusin", remember);
    return () => document.removeEventListener("focusin", remember);
  }, [open]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="deck-overlay fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px]" />
        <DialogPrimitive.Content
          aria-label={title}
          onCloseAutoFocus={(event) => {
            const target = restoreFocusTo.current;
            if (target && target.isConnected) {
              event.preventDefault();
              target.focus();
            }
          }}
          className={[
            "deck-dialog",
            "fixed top-1/2 left-1/2 z-50 max-h-[85dvh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2",
            "overflow-auto rounded-dialog border border-line bg-surface p-6 shadow-dialog focus:outline-none",
            "max-w-lg",
            // Sheet: anchored to the bottom edge, full width, rounded top only.
            "max-md:inset-x-0 max-md:top-auto max-md:bottom-0",
            height === "full"
              ? "max-md:max-h-none max-md:h-[92dvh]"
              : "max-md:h-auto max-md:max-h-[92dvh]",
            "max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0",
            "max-md:rounded-t-dialog max-md:rounded-b-none max-md:px-4 max-md:pt-5",
          ].join(" ")}
        >
          <span
            aria-hidden="true"
            className="mx-auto mb-3 hidden h-1 w-10 rounded-full bg-line-strong max-md:block"
          />
          <div className="min-w-0 pr-8">
            <DialogPrimitive.Title className="text-base font-semibold tracking-[-0.01em] text-ink">
              {title}
            </DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="mt-1 text-sm text-ink-2">
                {description}
              </DialogPrimitive.Description>
            ) : null}
          </div>
          <div className="mt-4">{children}</div>
          {/* Rendered last so the dialog's first tabbable element stays the one
              the content focuses (e.g. the import file picker). */}
          <DialogPrimitive.Close asChild>
            <button
              type="button"
              aria-label="Close"
              className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-control text-ink-3 transition-colors duration-[120ms] ease-deck hover:bg-hover hover:text-ink"
            >
              <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
