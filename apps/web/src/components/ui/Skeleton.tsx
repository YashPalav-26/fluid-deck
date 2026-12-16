/** Loading geometry matching the real card so the grid does not jump. */
import { cn } from "@fluid-deck/ui";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("animate-pulse rounded-control bg-raised", className)} />
  );
}
