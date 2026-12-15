/**
 * UI-009 — toast context (Phase 2.5 §4): transient feedback only.
 *
 * The rendering is Animate UI's toast (`components/ui/animate/toast.tsx`):
 * the queue and the timers live here, the motion lives there. The `useToast()`
 * API (`pushToast` / `dismissToast` / `toasts`) is unchanged, so no consumer
 * changes, and every toast keeps the `.deck-toast` class the stylesheet styles.
 * Toasts never carry user content and never substitute for a Dexie commit
 * message.
 *
 * Auto-dismiss is 4s. Hovering or focusing the stack pauses the timers, and
 * leaving restarts them — a pause is a pause, not a resumed remainder, so a
 * long look never eats the toast's last second.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ToastViewport,
  TOAST_DURATION_MS,
  type ToastAction,
  type ToastItem,
} from "../components/ui/animate/toast.tsx";

export type Toast = ToastItem;

interface ToastContextValue {
  toasts: Toast[];
  pushToast: (message: string, options?: { action?: ToastAction }) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

/** The stack never grows past three: older feedback is the least useful. */
const MAX_VISIBLE = 3;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [paused, setPaused] = useState(false);
  const counter = useRef(0);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback((message: string, options?: { action?: ToastAction }) => {
    counter.current += 1;
    const id = `toast-${counter.current}`;
    setToasts((current) =>
      [...current, { id, message, ...(options?.action ? { action: options.action } : {}) }].slice(
        -MAX_VISIBLE,
      ),
    );
  }, []);

  // One timer per visible toast, cleared and restarted whenever the stack or
  // the pause changes. Restarting on an add is what keeps the front toast from
  // disappearing under the newest one's arrival.
  useEffect(() => {
    if (paused || toasts.length === 0) return;
    const timers = toasts.map((toast) =>
      setTimeout(() => dismissToast(toast.id), TOAST_DURATION_MS),
    );
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, [dismissToast, paused, toasts]);

  return (
    <ToastContext.Provider value={{ toasts, pushToast, dismissToast }}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} onPausedChange={setPaused} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const value = useContext(ToastContext);
  if (!value) throw new Error("useToast must be used within ToastProvider");
  return value;
}
