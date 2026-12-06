/**
 * Brand — the deck mark plus the wordmark. The mark is three offset rounded
 * cards: the product's one piece of ornament, drawn in CSS so it inherits the
 * theme instead of shipping as an image.
 */
import { cn } from "@fluid-deck/ui";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("relative block h-7 w-7 shrink-0", className)}>
      <span className="absolute top-[7px] left-[4px] h-[18px] w-[15px] -rotate-[17deg] rounded-[4px] border border-line bg-hover" />
      <span className="absolute top-[5px] left-[7px] h-[18px] w-[15px] -rotate-[8deg] rounded-[4px] border border-line bg-raised" />
      <span className="absolute top-[3px] left-[10px] h-[18px] w-[15px] rounded-[4px] border border-line-strong bg-surface" />
      <span className="absolute right-[1px] bottom-[1px] h-[6px] w-[6px] rounded-full bg-accent" />
    </span>
  );
}

/**
 * `compact` keeps the accessible name while showing only the mark — the rail
 * still announces "Fluid Deck" and the heading contract survives collapsing.
 */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", compact && "justify-center")}>
      <BrandMark />
      <div className={cn("min-w-0", compact && "sr-only")}>
        <h1 className="truncate text-sm font-semibold tracking-[-0.01em] text-ink">Fluid Deck</h1>
        <p className="truncate font-mono text-[10px] tracking-wide text-ink-3 uppercase">
          local library
        </p>
      </div>
    </div>
  );
}
