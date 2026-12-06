/**
 * Skeleton — loading geometry that matches the real card, so the grid does not
 * jump when data arrives. Never a spinner in the middle of the content area.
 */
import { cn } from "@fluid-deck/ui";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("animate-pulse rounded-control bg-raised", className)} />
  );
}
