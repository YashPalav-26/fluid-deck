/**
 * Focus restore for a dialog that was opened by a plain button rather than a
 * Radix `Dialog.Trigger`.
 *
 * Radix restores focus to the trigger it knows about; these dialogs are opened
 * from ordinary buttons and shortcuts, so the element to return to is recorded
 * here: while the dialog is closed, every focus change is remembered, and the
 * last one before it opened is where focus goes back.
 */
import { useCallback, useEffect, useRef } from "react";

export function useReturnFocus(open: boolean): (event: Event) => void {
  const restoreTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) return;
    const remember = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && target !== document.body) restoreTo.current = target;
    };
    document.addEventListener("focusin", remember);
    return () => document.removeEventListener("focusin", remember);
  }, [open]);

  return useCallback((event: Event) => {
    const target = restoreTo.current;
    if (target && target.isConnected) {
      event.preventDefault();
      target.focus();
    }
  }, []);
}
