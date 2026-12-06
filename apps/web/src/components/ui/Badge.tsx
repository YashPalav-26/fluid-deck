/**
 * Badge — small metadata label. Monochrome by default: the badge never
 * competes with the accent for the eye.
 */
import type { ReactNode } from "react";
import { cn } from "@fluid-deck/ui";

interface BadgeProps {
  children: ReactNode;
  className?: string;
  tone?: "neutral" | "accent";
}

export function Badge({ children, className, tone = "neutral" }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-[4px] px-1.5 py-0.5 font-mono text-[11px] tracking-wide uppercase",
        tone === "neutral" && "bg-hover text-ink-2",
        tone === "accent" && "bg-accent-soft text-accent",
        className,
      )}
    >
      {children}
    </span>
  );
}
