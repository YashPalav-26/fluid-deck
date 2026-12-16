/** Deck mark plus wordmark; shares the mark geometry with the favicon and extension icons. */
import { cn } from "@fluid-deck/ui";
import { FluidDeckLogo } from "./BrandLogo.tsx";

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", compact && "justify-center")}>
      <FluidDeckLogo className="text-ink" />
      <div className={cn("min-w-0", compact && "sr-only")}>
        <h1 className="truncate text-sm font-semibold tracking-[-0.01em] text-ink">Fluid Deck</h1>
        <p className="truncate text-xs text-ink-3">Local library</p>
      </div>
    </div>
  );
}
