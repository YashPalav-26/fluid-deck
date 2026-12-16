/** Restores focus to the last focused element when a dialog opened from a plain button closes (Radix only knows triggers). */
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
