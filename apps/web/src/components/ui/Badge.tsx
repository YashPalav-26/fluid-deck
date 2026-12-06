/**
 * Badge — small metadata label. Monochrome by default: the badge never
 * competes with the accent for the eye.
 */
import type { ReactNode } from "react";
import { cn } from "@fluid-deck/ui";

interface BadgeProps {
  children: ReactNode;
  className?: string;
}

export function Badge({ children, className }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-[4px] px-1.5 py-0.5 font-mono text-[11px] tracking-wide uppercase",
        "bg-hover text-ink-2",
        className,
      )}
    >
      {children}
    </span>
  );
}
