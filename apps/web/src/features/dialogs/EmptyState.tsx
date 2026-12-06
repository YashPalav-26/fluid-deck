/**
 * UI-009 / Phase 1 — the shared empty state, with one piece of product art:
 * a fanned deck drawn in CSS, lit by a single accent glow. No stock images, and
 * the art is `aria-hidden` because the text already says everything.
 *
 * `compact` drops the art for the sidebar, where a 3-card fan would be noise.
 */
import type { ReactNode } from "react";
import { cn } from "@fluid-deck/ui";

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
  /** The single accent glow in the product is allowed on one empty library. */
  glow?: boolean;
  compact?: boolean;
}

function DeckArt() {
  return (
    <div aria-hidden="true" className="relative mx-auto mb-5 h-16 w-24">
      <span className="absolute top-1 left-1 h-14 w-10 -rotate-[16deg] rounded-[6px] border border-line-strong bg-surface" />
      <span className="absolute top-1 left-[26px] h-14 w-10 -rotate-[6deg] rounded-[6px] border border-line-strong bg-raised" />
      <span className="absolute top-0 left-[50px] h-14 w-10 rotate-[4deg] rounded-[6px] border border-line-strong bg-surface shadow-popover" />
      <span className="absolute top-[30px] left-[36px] h-1 w-12 rounded-full bg-accent/60" />
      <span className="absolute top-[38px] left-[36px] h-1 w-7 rounded-full bg-line-strong" />
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  glow = false,
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      data-testid="empty-state"
      className={cn(
        "relative overflow-hidden rounded-card border border-line text-center",
        compact ? "px-3 py-5" : "border-dashed px-6 py-12",
      )}
    >
      {glow ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 h-56 w-56 -translate-x-1/2 rounded-full"
          style={{
            background: "radial-gradient(circle, oklch(0.8 0.11 172 / 16%) 0%, transparent 70%)",
          }}
        />
      ) : null}
      <div className="relative">
        {compact ? null : <DeckArt />}
        <h2 className={cn("font-medium text-ink", compact ? "text-xs" : "text-base")}>{title}</h2>
        {description ? (
          <p className={cn("mx-auto mt-1 text-ink-2", compact ? "text-xs" : "max-w-sm text-sm")}>
            {description}
          </p>
        ) : null}
        {action ? <div className="mt-4 flex justify-center gap-2">{action}</div> : null}
      </div>
    </div>
  );
}
