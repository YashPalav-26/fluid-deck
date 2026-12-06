/** Kbd — a keyboard hint. Mono, small, and never mistaken for a button. */
import type { ReactNode } from "react";
import { cn } from "@fluid-deck/ui";

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] border border-line",
        "bg-raised px-1 font-mono text-[11px] leading-none text-ink-3",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
