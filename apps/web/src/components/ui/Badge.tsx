/** Small monochrome metadata label; never competes with the accent. */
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
        "inline-flex items-center rounded-[4px] px-1.5 py-0.5 text-xs",
        "bg-hover text-ink-2",
        className,
      )}
    >
      {children}
    </span>
  );
}
