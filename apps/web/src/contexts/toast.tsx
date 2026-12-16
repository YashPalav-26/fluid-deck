/** Toast queue and 4s timers; hover/focus pauses timers and restarts them rather than resuming a remaining remainder. */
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
