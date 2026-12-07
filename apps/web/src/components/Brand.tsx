/**
 * Brand — the deck mark plus the wordmark. The mark is three offset rounded
 * cards: the product's one piece of ornament, drawn in CSS so it inherits the
 * theme instead of shipping as an image.
 *
 * Phase 2: hovering the mark fans the three cards a couple of degrees apart —
 * the same gesture as the empty-state deck, one scale smaller. The rotations
 * live in motion variants rather than classes so the CSS specificity question
 * (class rotate vs inline transform) never comes up.
 */
import { cn } from "@fluid-deck/ui";
import * as m from "motion/react-m";
import { SPRING_SPATIAL } from "../motion/presets.ts";

const backCard = {
  rest: { rotate: -17, x: 0 },
  hover: { rotate: -23, x: -2, transition: SPRING_SPATIAL },
};

const middleCard = {
  rest: { rotate: -8, x: 0 },
  hover: { rotate: -10, x: -1, transition: SPRING_SPATIAL },
};

const frontCard = {
  rest: { rotate: 0, y: 0 },
  hover: { rotate: 3, y: -1, transition: SPRING_SPATIAL },
};

export function BrandMark({ className }: { className?: string }) {
  return (
    <m.span
      aria-hidden="true"
      initial="rest"
      whileHover="hover"
      className={cn("relative block h-7 w-7 shrink-0", className)}
    >
      <m.span
        variants={backCard}
        className="absolute top-[7px] left-[4px] h-[18px] w-[15px] rounded-[4px] border border-line bg-hover"
      />
      <m.span
        variants={middleCard}
        className="absolute top-[5px] left-[7px] h-[18px] w-[15px] rounded-[4px] border border-line bg-raised"
      />
      <m.span
        variants={frontCard}
        className="absolute top-[3px] left-[10px] h-[18px] w-[15px] rounded-[4px] border border-line-strong bg-surface"
      />
      <span className="absolute right-[1px] bottom-[1px] h-[6px] w-[6px] rounded-full bg-accent" />
    </m.span>
  );
}

/**
 * `compact` keeps the accessible name while showing only the mark — the rail
 * still announces the product name "Fluid Deck" and the heading contract survives collapsing.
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
