/**
 * One motion vocabulary.
 *
 * Springs, stagger and the variant labels live here rather than inside
 * components: a fresh variants object per render makes motion restart an
 * animation that was already running, and a shared constant keeps two surfaces
 * from drifting into two different feels.
 *
 * Two springs, two jobs:
 * - `SPRING_CONTROL` is the crisp one for things a pointer touches (presses,
 *   pills, chips, the selection bar).
 * - `SPRING_SPATIAL` is softer, for large travel (the fanned deck, drawers).
 */
import type { Transition, Variants } from "motion/react";

export const SPRING_CONTROL: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 28,
  mass: 0.8,
};

export const SPRING_SPATIAL: Transition = {
  type: "spring",
  stiffness: 260,
  damping: 22,
};

/** 25ms between neighbours; a long list never waits for its tail. */
export const STAGGER_STEP = 0.025;

/** After this many items the cascade stops adding delay. */
export const MAX_STAGGER_INDEX = 12;

/**
 * The container only carries the labels: each item derives its own delay from
 * `custom={index}`, so a 50-item window costs exactly as much as a 12-item one.
 */
export const cascadeContainer: Variants = {
  hidden: {},
  show: {},
};

export const cascadeItem: Variants = {
  hidden: { opacity: 0, y: 8 },
  show: (index: number) => ({
    opacity: 1,
    y: 0,
    transition: {
      ...SPRING_CONTROL,
      delay: Math.min(index, MAX_STAGGER_INDEX) * STAGGER_STEP,
    },
  }),
};

/** Hover reveal for the card's quick actions: the offset only, never opacity. */
export const quickActionVariants: Variants = {
  rest: { y: 4 },
  hover: { y: 0, transition: SPRING_CONTROL },
};
