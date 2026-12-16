/** Animate UI toast parts and stack motion; reduced motion fades in place. The app's ToastProvider owns the queue and timers. */
import { useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  message: string;
  action?: ToastAction;
}

export const TOAST_ENTER_SPRING = { type: "spring", stiffness: 280, damping: 24 } as const;

export const TOAST_EXIT_TRANSITION = { duration: 0.2, ease: [0.33, 0.17, 0.67, 0.5] } as const;

export const TOAST_STACK_SCALE_STEP = 0.05;
export const TOAST_STACK_MIN_SCALE = 0.9;
export const TOAST_STACK_PEEK = 12;
export const TOAST_STACK_GAP = 12;
export const TOAST_HEIGHT = 44;
export const TOAST_DURATION_MS = 4000;
export const TOAST_SWIPE_THRESHOLD = 80;

interface ToastViewportProps {
  toasts: readonly ToastItem[];
  onDismiss: (id: string) => void;
  onPausedChange?: (paused: boolean) => void;
}

/** Bottom-right stack; the viewport is the live region so re-ordering never re-announces. */
export function ToastViewport({ toasts, onDismiss, onPausedChange }: ToastViewportProps) {
  const [paused, setPaused] = useState(false);

  const setPause = (next: boolean) => {
    setPaused(next);
    onPausedChange?.(next);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-paused={paused ? "true" : undefined}
      onPointerEnter={() => setPause(true)}
      onPointerLeave={() => setPause(false)}
      onFocus={() => setPause(true)}
      onBlur={() => setPause(false)}
      className="pointer-events-none fixed right-4 bottom-4 z-[var(--z-toast)] flex flex-col items-end max-sm:right-4 max-sm:bottom-4 max-sm:left-4 max-sm:items-stretch"
    >
      {/* A fixed width, not `w-full`: the column is aligned to the end, so a
          percentage width would resolve against a shrink-to-fit parent and
          collapse the stack to nothing. */}
      <div
        className="relative w-[min(24rem,calc(100vw-2rem))] max-sm:w-full"
        style={{ height: `${TOAST_HEIGHT}px` }}
        aria-label={toasts.length > 0 ? "Notifications" : undefined}
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast, index) => (
            <ToastRoot
              key={toast.id}
              toast={toast}
              depth={toasts.length - 1 - index}
              expanded={paused}
              onDismiss={onDismiss}
            />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

interface ToastRootProps {
  toast: ToastItem;
  /** 0 is the front toast. */
  depth: number;
  expanded: boolean;
  onDismiss: (id: string) => void;
  children?: ReactNode;
}

export function ToastRoot({ toast, depth, expanded, onDismiss, children }: ToastRootProps) {
  const reduced = useReducedMotion() ?? false;
  const [dragX, setDragX] = useState(0);
  const origin = useRef<number | null>(null);

  const back = Math.min(depth, 3);
  const scale = Math.max(TOAST_STACK_MIN_SCALE, 1 - back * TOAST_STACK_SCALE_STEP);
  const offset = expanded ? -back * (TOAST_HEIGHT + TOAST_STACK_GAP) : -back * TOAST_STACK_PEEK;

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    origin.current = event.clientX - dragX;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (origin.current === null) return;
    setDragX(event.clientX - origin.current);
  };
  const onPointerUp = () => {
    if (origin.current === null) return;
    origin.current = null;
    if (Math.abs(dragX) > TOAST_SWIPE_THRESHOLD) onDismiss(toast.id);
    else setDragX(0);
  };

  return (
    <m.div
      layout={false}
      className={cn(
        "deck-toast pointer-events-auto absolute inset-x-0 bottom-0 overflow-hidden",
        "rounded-card border border-line-strong bg-raised px-3 py-2.5 text-[13px] text-ink shadow-pop",
      )}
      data-behind={back > 0 ? "" : undefined}
      data-toast={toast.id}
      style={{ x: dragX, zIndex: 10 - back }}
      initial={
        reduced
          ? { opacity: 0, filter: "blur(4px)" }
          : { opacity: 0, y: TOAST_HEIGHT, scale: 0.96, filter: "blur(4px)" }
      }
      animate={{ opacity: 1, y: offset, scale, filter: "blur(0px)" }}
      exit={{
        opacity: 0,
        y: TOAST_HEIGHT,
        scale: 0.96,
        filter: "blur(4px)",
        transition: TOAST_EXIT_TRANSITION,
      }}
      transition={TOAST_ENTER_SPRING}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <span className="deck-toast-content flex items-center justify-between gap-3">
        <span className="min-w-0">{children ?? toast.message}</span>
        {toast.action ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              toast.action?.onClick();
            }}
            className="shrink-0 rounded-control border border-line-strong px-2 py-0.5 text-xs font-medium text-ink transition-colors duration-[120ms] ease-deck hover:bg-hover"
          >
            {toast.action.label}
          </button>
        ) : null}
      </span>
      <span aria-hidden="true" className="deck-toast-progress">
        <span className="deck-toast-progress-bar" />
      </span>
    </m.div>
  );
}
