/**
 * FluidDeckLogo — the deck mark as vector geometry: a verdigris card behind, a
 * light card in front whose lower-left corner is cut by a sweep that stays
 * tangent to both edges.
 *
 * One path set, any size. The rear card takes the accent token and the front
 * card takes `currentColor`, so the mark is the same on the dark and the light
 * theme and the notch shows the accent through it. Nothing here is a colour
 * value, and nothing is a raster.
 *
 * Accessibility: pass `label` when the mark stands alone (it becomes an image
 * with that name); leave it off when it sits next to the visible wordmark and
 * the mark is decoration.
 */
import { cn } from "@fluid-deck/ui";

/** The leading card: 13×13 at (8,3), r3 corners, liquid bite at the lower left. */
const FRONT_CARD =
  "M11 3H18A3 3 0 0 1 21 6V13A3 3 0 0 1 18 16H14.5C12 16 8 13.5 8 10.5V6A3 3 0 0 1 11 3Z";

export function FluidDeckLogo({ className, label }: { className?: string; label?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("block h-7 w-7 shrink-0", className)}
      role={label === undefined ? undefined : "img"}
      aria-label={label}
      aria-hidden={label === undefined ? "true" : undefined}
      focusable="false"
    >
      <rect x="3" y="8" width="13" height="13" rx="3" fill="var(--color-accent)" />
      <path d={FRONT_CARD} fill="currentColor" />
    </svg>
  );
}
