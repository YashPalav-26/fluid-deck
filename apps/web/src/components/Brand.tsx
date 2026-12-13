/**
 * Brand — the deck mark plus the wordmark.
 *
 * The mark is `FluidDeckLogo`, one SVG geometry shared with the favicon, the
 * extension toolbar icons and the popup header. It keeps the 28px box the old
 * CSS fan occupied, so the rail's header row does not move by a pixel.
 *
 * `compact` keeps the accessible name while showing only the mark — the rail
 * still announces the product name "Fluid Deck" and the heading contract survives collapsing.
 */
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
