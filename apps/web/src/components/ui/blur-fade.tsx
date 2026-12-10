/**
 * BlurFade — Magic UI's entrance: a short rise out of a blur, on an ease-out.
 *
 * Source: https://magicui.design/r/blur-fade.json (registry file
 * `registry/magicui/blur-fade.tsx`). The mechanics are the published ones and
 * are not retuned: duration 0.4s, `easeOut`, `offset` 6px on the requested
 * axis, `blur` 6px, a fixed 0.04s lead-in added to `delay`, `inView` resolving
 * once at `-50px`.
 *
 * Two adaptations, both forced by this app:
 * - the source renders `motion.div`; this app runs `LazyMotion strict`, which
 *   forbids the full `motion` component, so the `m` primitives do the same job;
 * - `as` renders the wrapper as an `li`, so a list stays a valid list.
 *
 * Reduced motion: the wrapper renders at rest (opacity 1, no offset, no blur)
 * and no animation runs. The element is never left invisible.
 */
import { useMemo, useRef } from "react";
import type { ReactNode } from "react";
import {
  AnimatePresence,
  useInView,
  useReducedMotion,
  type MotionProps,
  type UseInViewOptions,
  type Variants,
} from "motion/react";
import * as m from "motion/react-m";

type MarginType = UseInViewOptions["margin"];

export interface BlurFadeProps extends MotionProps {
  children: ReactNode;
  className?: string;
  variant?: {
    hidden: { y: number };
    visible: { y: number };
  };
  duration?: number;
  delay?: number;
  offset?: number;
  direction?: "up" | "down" | "left" | "right";
  inView?: boolean;
  inViewMargin?: MarginType;
  blur?: string;
  /** Wrapper element. `li` keeps a staggered list valid. */
  as?: "div" | "li";
}

const getFilter = (v: Variants[string]) => (typeof v === "function" ? undefined : v.filter);

export function BlurFade({
  children,
  className,
  variant,
  duration = 0.4,
  delay = 0,
  offset = 6,
  direction = "down",
  inView = false,
  inViewMargin = "-50px",
  blur = "6px",
  as = "div",
  ...props
}: BlurFadeProps) {
  // One ref per wrapper element; `useInView` needs the one actually rendered.
  const blockRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLLIElement | null>(null);
  const reduce = useReducedMotion();
  const inViewResult = useInView(as === "li" ? listRef : blockRef, {
    once: true,
    margin: inViewMargin,
  });
  const isInView = !inView || inViewResult;

  // Memoised on purpose: a fresh variants object on every render makes Motion
  // restart the entrance, so a list that re-renders mid-fade would fade again.
  const defaultVariants = useMemo<Variants>(
    () => ({
      hidden: {
        [direction === "left" || direction === "right" ? "x" : "y"]:
          direction === "right" || direction === "down" ? -offset : offset,
        opacity: 0,
        filter: `blur(${blur})`,
      },
      visible: {
        [direction === "left" || direction === "right" ? "x" : "y"]: 0,
        opacity: 1,
        filter: "blur(0px)",
      },
    }),
    [direction, offset, blur],
  );
  const combinedVariants = variant ?? defaultVariants;

  const hiddenFilter = getFilter(combinedVariants.hidden);
  const visibleFilter = getFilter(combinedVariants.visible);
  const shouldTransitionFilter =
    hiddenFilter != null && visibleFilter != null && hiddenFilter !== visibleFilter;

  // The OS preference wins: no transform, no blur, nothing to wait for.
  if (reduce) {
    return as === "li" ? (
      <li className={className}>{children}</li>
    ) : (
      <div className={className}>{children}</div>
    );
  }

  const animation = {
    initial: "hidden" as const,
    animate: isInView ? ("visible" as const) : ("hidden" as const),
    exit: "hidden" as const,
    variants: combinedVariants,
    transition: {
      delay: 0.04 + delay,
      duration,
      ease: "easeOut" as const,
      ...(shouldTransitionFilter ? { filter: { duration } } : {}),
    },
    className,
    ...props,
  };

  return (
    <AnimatePresence>
      {as === "li" ? (
        <m.li ref={listRef} {...animation}>
          {children}
        </m.li>
      ) : (
        <m.div ref={blockRef} {...animation}>
          {children}
        </m.div>
      )}
    </AnimatePresence>
  );
}
