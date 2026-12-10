/**
 * AlertDialogShell — the destructive-confirmation shell, on Animate UI's alert
 * dialog motion.
 *
 * Source: `@animate-ui/react/primitives/radix-ui/alert-dialog`
 * (`packages/react/src/primitives/radix-ui/alert-dialog/alert-dialog.tsx`) and
 * https://animate-ui.com/docs/primitives/radix-ui/alert-dialog. Kept from the
 * source: the overlay fades its background and grows its backdrop blur over
 * 400ms on `cubic-bezier(0.215, 0.61, 0.355, 1)`; the content tips forward
 * from `perspective(500px) rotateX(-20deg) scale(0.8)`, transparent and
 * blurred by 4px, and comes upright on a spring `{stiffness: 150, damping: 25}`
 * while its fade finishes on the same 400ms curve; the exit is the quicker
 * 0.2s `cubic-bezier(0.33, 0.17, 0.67, 0.5)`.
 *
 * Radix still owns the hard parts: the focus trap, Escape, the `aria-modal`
 * dialog and returning focus to the element that opened it. `role` is passed
 * through so this is an `alertdialog`, which is what a destructive
 * confirmation is.
 *
 * Reduced motion: opacity only — no tilt, no scale, no blur.
 */
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useEffect, useRef, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { X } from "lucide-react";

interface AlertDialogShellProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}

const OVERLAY_TRANSITION = { duration: 0.4, ease: [0.215, 0.61, 0.355, 1] } as const;

export function AlertDialogShell({
  open,
  onOpenChange,
  title,
  description,
  children,
}: AlertDialogShellProps) {
  const reduce = useReducedMotion();
  // Opened by plain buttons, not by a Radix Trigger, so the element to
  // restore focus to is remembered here.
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
        <DialogPrimitive.Overlay asChild>
          <m.div
            className="deck-alert-overlay fixed inset-0 z-50 bg-black/45"
            initial={
              reduce
                ? { opacity: 0 }
                : { opacity: 0, backgroundColor: "oklch(0 0 0 / 0%)", backdropFilter: "blur(0px)" }
            }
            animate={
              reduce
                ? { opacity: 1 }
                : {
                    opacity: 1,
                    backgroundColor: "oklch(0 0 0 / 45%)",
                    backdropFilter: "blur(1px)",
                  }
            }
            transition={OVERLAY_TRANSITION}
          />
        </DialogPrimitive.Overlay>
        <DialogPrimitive.Content
          role="alertdialog"
          aria-label={title}
          onCloseAutoFocus={(event) => {
            const target = restoreFocusTo.current;
            if (target && target.isConnected) {
              event.preventDefault();
              target.focus();
            }
          }}
          className={[
            "deck-alert-content",
            "fixed top-1/2 left-1/2 z-50 w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2",
            "focus:outline-none",
            // The phone geometry is the shared bottom sheet.
            "max-md:inset-x-0 max-md:top-auto max-md:bottom-0",
            "max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0",
          ].join(" ")}
        >
          <m.div
            data-testid="alert-dialog-panel"
            initial={
              reduce
                ? { opacity: 0 }
                : { opacity: 0, filter: "blur(4px)", rotateX: -20, scale: 0.8 }
            }
            animate={
              reduce ? { opacity: 1 } : { opacity: 1, filter: "blur(0px)", rotateX: 0, scale: 1 }
            }
            transition={
              reduce
                ? OVERLAY_TRANSITION
                : {
                    type: "spring",
                    stiffness: 150,
                    damping: 25,
                    opacity: OVERLAY_TRANSITION,
                  }
            }
            style={{ transformPerspective: 500 }}
            className={[
              "max-h-[85dvh] overflow-auto rounded-dialog border border-line bg-surface p-6 shadow-dialog",
              "max-md:h-auto max-md:max-h-[92dvh] max-md:rounded-t-dialog max-md:rounded-b-none",
              "max-md:px-4 max-md:pt-5",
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
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-control text-ink-3 transition-colors duration-[120ms] ease-deck hover:bg-hover hover:text-ink"
              >
                <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </DialogPrimitive.Close>
          </m.div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
