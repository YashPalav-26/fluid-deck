/**
 * UI-009 — one accessible dialog shell on Animate UI's Radix dialog motion.
 *
 * The motion is the primitive's (`components/ui/animate/dialog.tsx`): the
 * overlay deepens its background and grows its blur while the content tips
 * forward from `perspective(500px) rotateX(-20deg) scale(0.8)`, blurred by
 * 4px, and comes upright on a spring; the exit is the quicker 0.2s push. Radix
 * still provides the focus trap, focus restore, Esc stack and `aria-modal`.
 *
 * Below 768px the same component becomes a bottom sheet at 92svh: it is the
 * same dialog, not a second implementation. The sheet height is `svh`, not
 * `dvh`, so the opening phone keyboard cannot grow the sheet under the field
 * the user is typing in, and the scroll box contains its own overscroll so a
 * flick at the end of a form does not move the page behind it.
 *
 * `aria-label` stays on the content: it names the dialog for the e2e suite
 * (`e2e/accessibility.spec.ts` asserts the attribute) as well as the title.
 *
 * A modal dialog also owns the dropdowns inside it. It provides
 * `DialogPopupContainerContext` — a host element covering its own content that
 * scrolls with it — so `AnimatedSelect` and `Combobox` lists render inside the
 * dialog instead of beside it. There, a list inherits the dialog's pointer
 * events, stays inside its focus trap, and a press on it is not an outside
 * press. The outside-press guards below are the second half of that: a floating
 * surface that does portal to `<body>` is still the dialog's own control.
 */
import { useRef } from "react";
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
import { DialogPopupContainerContext } from "../../components/ui/animate/combobox.tsx";
import { useReturnFocus } from "./useReturnFocus.ts";

/** Anything a dropdown or popover renders for a field inside this dialog. */
function isFloatingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    Boolean(target.closest("[data-select-popup], [data-base-ui-portal], .deck-pop"))
  );
}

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
  /** `reader` widens the dialog for long-form reading; forms keep `max-w-lg`. */
  size?: "default" | "reader";
  children: ReactNode;
}

export function DialogShell({
  open,
  onOpenChange,
  title,
  description,
  height = "full",
  size = "default",
  children,
}: DialogShellProps) {
  // Opened by plain buttons, not by a Radix `Dialog.Trigger`, so Radix has no
  // trigger to restore focus to; the hook remembers the opener instead.
  const onCloseAutoFocus = useReturnFocus(open);
  // Where this dialog's dropdown lists render; set once the content mounts.
  const popupHost = useRef<HTMLDivElement | null>(null);

  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay />
        <DialogContent
          aria-label={title}
          onCloseAutoFocus={onCloseAutoFocus}
          // A press or a focus that lands in a dropdown of a field in this
          // dialog is not the user leaving the dialog.
          onPointerDownOutside={(event) => {
            if (isFloatingTarget(event.detail.originalEvent.target)) event.preventDefault();
          }}
          onFocusOutside={(event) => {
            if (isFloatingTarget(event.detail.originalEvent.target)) event.preventDefault();
          }}
          // Escape closes the open dropdown first. The list's own handler closes
          // it; the dialog must not read the same press as "close me".
          onEscapeKeyDown={(event) => {
            if (popupHost.current?.querySelector("[data-select-popup]")) event.preventDefault();
          }}
          className={cn(
            "deck-dialog",
            "fixed top-1/2 left-1/2 z-[var(--z-dialog)] max-h-[85dvh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2",
            "overflow-auto overscroll-contain rounded-dialog border border-line bg-surface p-6 shadow-dialog focus:outline-none",
            size === "reader" ? "max-w-3xl" : "max-w-lg",
            // Sheet: anchored to the bottom edge, full width, rounded top only.
            "max-md:inset-x-0 max-md:top-auto max-md:bottom-0",
            height === "full"
              ? "max-md:max-h-none max-md:h-[92svh]"
              : "max-md:h-auto max-md:max-h-[92svh]",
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
          <DialogPopupContainerContext.Provider value={popupHost}>
            <div className="mt-4">{children}</div>
            {/* The dropdown host: it covers the content's padding box, scrolls
                with it, and never takes a press itself. It is not hidden from
                the accessibility tree — the lists that render in it must not
                be either. */}
            <div ref={popupHost} className="pointer-events-none absolute inset-0" />
          </DialogPopupContainerContext.Provider>
          {/* Rendered last so the dialog's first tabbable element stays the one
              the content focuses (e.g. the import file picker). */}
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
