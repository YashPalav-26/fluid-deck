/**
 * Animate UI's Radix dialog primitive, ported for Fluid Deck.
 *
 * Source: `@animate-ui/react/primitives/radix-ui/dialog` —
 * `dialog.tsx`, `create-radix-modal.tsx` and `internal/modal-motion.ts` — and
 * https://animate-ui.com/docs/primitives/radix-ui/dialog.
 *
 * Kept from the source:
 * - the overlay fades its background from nothing to what its classes set while
 *   its backdrop filter grows from `blur(0px)` to `blur(1px)`, so the page
 *   behind blurs progressively instead of cross-fading; 400ms on
 *   `cubic-bezier(0.215, 0.61, 0.355, 1)` both ways;
 * - the content tips forward around its centre from
 *   `perspective(500px) rotateX(-20deg) scale(0.8)`, transparent and blurred by
 *   4px, and comes upright and sharp on a spring `{stiffness: 150, damping: 25}`
 *   while its fade finishes on the same 400ms curve;
 * - dismissed, it goes back the way it came, at once, on the quicker 0.2s
 *   `cubic-bezier(0.33, 0.17, 0.67, 0.5)`;
 * - `from` picks the edge it tips from: `top` (default, `rotateX(-20deg)`),
 *   `bottom` (`rotateX(20deg)`), `left` (`rotateY(20deg)`) or `right`
 *   (`rotateY(-20deg)`);
 * - below 768px the dialog is this app's bottom sheet, so it slides in from the
 *   bottom edge instead, as Animate UI does for a sheet. A tipped box projected
 *   through 500px is a few pixels wider than its layout box, and a sheet that
 *   is the full phone width must not push the page sideways;
 * - Radix keeps the Overlay and the Content mounted while they exit: the whole
 *   portal stays in the tree through the presence gate and leaves when the
 *   animation reports it is done. Clicks go through as soon as the dialog
 *   closes, and focus returns to the opener once the exit is over;
 * - under reduced motion the content fades and un-blurs in place: no tilt, no
 *   scale, no slide.
 *
 * Radix still owns the hard parts — focus trap, Escape, `aria-modal`, focus
 * restore, scroll lock — and every part takes exactly the Radix props.
 * `.deck-dialog` stays on the content so the stylesheet and the e2e suite keep
 * their hook, but the entrance and the exit are Motion's now, not keyframes.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AnimatePresence, usePresence, useReducedMotion } from "motion/react";
import type { Transition } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";

/** The overlay fade, and the content's own fade: one soft ease-out. */
export const DIALOG_FADE = { duration: 0.4, ease: [0.215, 0.61, 0.355, 1] } as const;

/** The content's settle: a spring, not a curve. */
export const DIALOG_SPRING = { type: "spring", stiffness: 150, damping: 25 } as const;

/** The dismissal: quicker, and speeding away. */
export const DIALOG_EXIT = { duration: 0.2, ease: [0.33, 0.17, 0.67, 0.5] } as const;

/** `perspective(500px)`, `rotateX(-20deg)`, `scale(0.8)`, `blur(4px)`. */
export const DIALOG_PERSPECTIVE = 500;
export const DIALOG_TILT = 20;
export const DIALOG_SCALE = 0.8;
export const DIALOG_BLUR = "blur(4px)";

/**
 * Below 768px the same dialog is the app's bottom sheet (`DialogShell`), and
 * Animate UI slides a sheet in from its edge instead of tipping it in: no tilt,
 * no scale, so its projected box never grows past the phone's width.
 */
export const SHEET_QUERY = "(max-width: 767px)";

function useMatches(query: string): boolean {
  const read = () =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(query).matches
      : false;
  const [matches, setMatches] = useState(read);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const list = window.matchMedia(query);
    const onChange = () => setMatches(list.matches);
    onChange();
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}

/**
 * The longest exit is the overlay's 400ms. If nothing reports completion —
 * reduced data, a background tab, an interrupted exit — the portal is removed
 * anyway so a closed dialog never keeps the page locked or hidden.
 */
export const DIALOG_EXIT_FALLBACK_MS = 400;

export type DialogFlipDirection = "top" | "bottom" | "left" | "right";

const TILT: Record<DialogFlipDirection, { rotateX: number } | { rotateY: number }> = {
  top: { rotateX: -DIALOG_TILT },
  bottom: { rotateX: DIALOG_TILT },
  left: { rotateY: DIALOG_TILT },
  right: { rotateY: -DIALOG_TILT },
};

const OpenContext = createContext<boolean | null>(null);

function useDialogOpen(): boolean {
  const open = useContext(OpenContext);
  if (open === null) throw new Error("Dialog parts must be used within DialogRoot");
  return open;
}

interface DialogRootProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}

/** `Dialog.Root` plus the open state the animated parts read. */
export function DialogRoot({ open, onOpenChange, children }: DialogRootProps) {
  return (
    <OpenContext.Provider value={open}>
      <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
        {children}
      </DialogPrimitive.Root>
    </OpenContext.Provider>
  );
}

/**
 * The portal stays mounted through the exit. Its direct child is the presence
 * gate, so AnimatePresence can hold the tree until the parts report they are
 * gone; the parts get their `safeToRemove` from the presence context.
 */
export function DialogPortal({ children }: { children: ReactNode }) {
  const open = useDialogOpen();
  return (
    <AnimatePresence>
      {open ? <DialogPresence key="dialog">{children}</DialogPresence> : null}
    </AnimatePresence>
  );
}

function DialogPresence({ children }: { children: ReactNode }) {
  const [isPresent, safeToRemove] = usePresence();

  useEffect(() => {
    if (isPresent) return;
    const id = setTimeout(() => safeToRemove?.(), DIALOG_EXIT_FALLBACK_MS);
    return () => clearTimeout(id);
  }, [isPresent, safeToRemove]);

  return <DialogPrimitive.Portal forceMount>{children}</DialogPrimitive.Portal>;
}

type DialogOverlayProps = DialogPrimitive.DialogOverlayProps & {
  transition?: Transition;
  exitTransition?: Transition;
};

export function DialogOverlay({
  className,
  transition,
  exitTransition,
  ...props
}: DialogOverlayProps) {
  const reduce = useReducedMotion();
  const [isPresent, safeToRemove] = usePresence();
  const enter = transition ?? DIALOG_FADE;
  const leave = exitTransition ?? enter;

  return (
    <DialogPrimitive.Overlay forceMount asChild {...props}>
      <m.div
        data-dialog-overlay=""
        data-dialog-motion={reduce ? "fade" : "tip"}
        className={cn("fixed inset-0 z-50 bg-black/45", className)}
        style={isPresent ? undefined : { pointerEvents: "none" }}
        initial={
          reduce
            ? { opacity: 0 }
            : { opacity: 0, backgroundColor: "oklch(0 0 0 / 0%)", backdropFilter: "blur(0px)" }
        }
        animate={
          reduce
            ? { opacity: 1, transition: enter }
            : {
                opacity: 1,
                backgroundColor: "oklch(0 0 0 / 45%)",
                backdropFilter: "blur(1px)",
                transition: enter,
              }
        }
        exit={
          reduce
            ? { opacity: 0, transition: leave }
            : {
                opacity: 0,
                backgroundColor: "oklch(0 0 0 / 0%)",
                backdropFilter: "blur(0px)",
                transition: leave,
              }
        }
        onAnimationComplete={() => {
          if (!isPresent) safeToRemove?.();
        }}
      />
    </DialogPrimitive.Overlay>
  );
}

type DialogContentProps = DialogPrimitive.DialogContentProps & {
  from?: DialogFlipDirection;
  transition?: Transition;
  exitTransition?: Transition;
};

export function DialogContent({
  className,
  from = "top",
  transition,
  exitTransition,
  children,
  ...props
}: DialogContentProps) {
  const reduce = useReducedMotion();
  const sheet = useMatches(SHEET_QUERY);
  const [isPresent, safeToRemove] = usePresence();
  const enter = transition ?? { ...DIALOG_SPRING, opacity: DIALOG_FADE };
  const leave = exitTransition ?? DIALOG_EXIT;
  const tipped = TILT[from];
  const mode = reduce ? "fade" : sheet ? "sheet" : "tip";

  return (
    <DialogPrimitive.Content forceMount asChild {...props}>
      <m.div
        data-dialog-content=""
        data-dialog-motion={mode}
        className={cn("focus:outline-none", className)}
        style={{
          transformPerspective: DIALOG_PERSPECTIVE,
          ...(isPresent ? null : { pointerEvents: "none" }),
        }}
        initial={
          reduce
            ? { opacity: 0 }
            : sheet
              ? { opacity: 0, y: "100%" }
              : { opacity: 0, filter: DIALOG_BLUR, scale: DIALOG_SCALE, ...tipped }
        }
        animate={
          reduce
            ? { opacity: 1, transition: DIALOG_FADE }
            : sheet
              ? { opacity: 1, y: "0%", transition: DIALOG_FADE }
              : {
                  opacity: 1,
                  filter: "blur(0px)",
                  scale: 1,
                  rotateX: 0,
                  rotateY: 0,
                  transition: enter,
                }
        }
        exit={
          reduce
            ? { opacity: 0, transition: DIALOG_FADE }
            : sheet
              ? { opacity: 0, y: "100%", transition: DIALOG_FADE }
              : {
                  opacity: 0,
                  filter: DIALOG_BLUR,
                  scale: DIALOG_SCALE,
                  ...tipped,
                  transition: leave,
                }
        }
        onAnimationComplete={() => {
          if (!isPresent) safeToRemove?.();
        }}
      >
        {children}
      </m.div>
    </DialogPrimitive.Content>
  );
}

export const DialogTitle = DialogPrimitive.Title;
export const DialogDescription = DialogPrimitive.Description;
export const DialogClose = DialogPrimitive.Close;
