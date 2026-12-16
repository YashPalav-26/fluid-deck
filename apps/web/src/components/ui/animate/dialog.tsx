/** Animate UI Radix dialog adapted for Fluid Deck: inert closing tree, bottom sheet below 768px, reduced motion fades only. */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AnimatePresence, usePresence, useReducedMotion } from "motion/react";
import type { Transition } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";

export const DIALOG_FADE = { duration: 0.4, ease: [0.215, 0.61, 0.355, 1] } as const;

export const DIALOG_SPRING = { type: "spring", stiffness: 150, damping: 25 } as const;

export const DIALOG_EXIT = { duration: 0.2, ease: [0.33, 0.17, 0.67, 0.5] } as const;

export const DIALOG_PERSPECTIVE = 500;
export const DIALOG_TILT = 20;
export const DIALOG_SCALE = 0.8;
export const DIALOG_BLUR = "blur(4px)";

/** Single phone breakpoint shared with DialogShell and AlertDialogShell; matches Tailwind md (768px). */
export const MOBILE_SHEET_QUERY = "(max-width: 767px)";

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

/** Force-removes the portal after the longest exit (400ms) even if motion completion never reports. */
export const DIALOG_EXIT_FALLBACK_MS = 400;

/** Clear Radix's RemoveScroll lock as soon as the dialog closes; it stays mounted through the exit. */
function releaseBodyScrollLock(): void {
  if (typeof document === "undefined") return;
  const body = document.body;
  if (body.style.overflow === "hidden") body.style.removeProperty("overflow");
  if (body.style.paddingRight !== "") body.style.removeProperty("padding-right");
  body.removeAttribute("data-scroll-locked");
}

export type DialogFlipDirection = "top" | "bottom" | "left" | "right";

/** `dialog` tips in or slides on phones; `pop` only scales and blurs for top-anchored surfaces like the command palette. */
export type DialogSurface = "dialog" | "pop";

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

/** The props a closing part adds so nothing can reach it while it leaves. */
function closingState(isPresent: boolean) {
  return isPresent
    ? { "aria-hidden": undefined, inert: undefined }
    : ({ "aria-hidden": "true", inert: true } as const);
}

interface DialogRootProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}

export function DialogRoot({ open, onOpenChange, children }: DialogRootProps) {
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (!open) releaseBodyScrollLock();
  }, [open]);

  // A dialog that is already closing must not ask to close again: during the
  // exit Radix still listens for Escape and outside presses, and a second
  // request would call the owner once per press.
  const handleOpenChange = (next: boolean) => {
    if (!next && !openRef.current) return;
    onOpenChange(next);
  };

  return (
    <OpenContext.Provider value={open}>
      <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
        {children}
      </DialogPrimitive.Root>
    </OpenContext.Provider>
  );
}

/** Portal stays mounted through the exit; the presence gate holds the tree until parts are safe to remove. */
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
        data-dialog-state={isPresent ? "open" : "closing"}
        className={cn("fixed inset-0 z-[var(--z-dialog)] bg-black/45", className)}
        style={isPresent ? undefined : { pointerEvents: "none" }}
        {...closingState(isPresent)}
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
  surface?: DialogSurface;
  transition?: Transition;
  exitTransition?: Transition;
};

export function DialogContent({
  className,
  from = "top",
  surface = "dialog",
  transition,
  exitTransition,
  onEscapeKeyDown,
  children,
  ...props
}: DialogContentProps) {
  const reduce = useReducedMotion();
  const sheet = useMatches(MOBILE_SHEET_QUERY);
  const [isPresent, safeToRemove] = usePresence();
  const enter = transition ?? { ...DIALOG_SPRING, opacity: DIALOG_FADE };
  const leave = exitTransition ?? DIALOG_EXIT;
  const tipped = TILT[from];
  const mode = reduce ? "fade" : surface === "pop" ? "pop" : sheet ? "sheet" : "tip";

  return (
    <DialogPrimitive.Content forceMount asChild onEscapeKeyDown={onEscapeKeyDown} {...props}>
      <m.div
        data-dialog-content=""
        data-dialog-motion={mode}
        data-dialog-from={from}
        data-dialog-state={isPresent ? "open" : "closing"}
        className={cn("focus:outline-none", className)}
        style={{
          transformPerspective: DIALOG_PERSPECTIVE,
          ...(isPresent ? null : { pointerEvents: "none" }),
        }}
        {...closingState(isPresent)}
        initial={
          reduce
            ? { opacity: 0 }
            : surface === "pop"
              ? { opacity: 0, filter: DIALOG_BLUR, scale: 0.96 }
              : sheet
                ? { opacity: 0, y: "100%" }
                : { opacity: 0, filter: DIALOG_BLUR, scale: DIALOG_SCALE, ...tipped }
        }
        animate={
          reduce
            ? { opacity: 1, transition: DIALOG_FADE }
            : surface === "pop"
              ? { opacity: 1, filter: "blur(0px)", scale: 1, transition: enter }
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
            : surface === "pop"
              ? { opacity: 0, filter: DIALOG_BLUR, scale: 0.96, transition: leave }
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
