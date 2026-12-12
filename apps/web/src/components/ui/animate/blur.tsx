/**
 * Animate UI's Blur primitive, ported for Fluid Deck.
 *
 * Source: registry item `primitives-effects-blur`
 * (https://animate-ui.com/docs/primitives/animate-ui/blur), files
 * `registry/primitives/effects/blur/index.tsx` and
 * `registry/hooks/use-is-in-view/index.tsx`.
 *
 * Kept from the source:
 * - the element's `filter` goes from `blur(${initialBlur}px)` to
 *   `blur(${blur}px)` on `{ type: 'spring', stiffness: 200, damping: 20 }`,
 *   about 250ms from a 10px blur to sharp;
 * - `delay` is in **milliseconds** and is added to the transition's own delay
 *   (`delay / 1000`), so callers think in ms and Motion gets seconds;
 * - `inView` gates the start on the element entering the viewport,
 *   `inViewOnce` defaults to true (animate the first time only), and
 *   `inViewMargin` sets where that counts from;
 * - `Blur` renders a motion element with the caller's props spread last, so a
 *   caller can still supply its own className and attributes;
 * - `Blurs` wraps each child in a `Blur` and adds `holdDelay` per index
 *   (100ms between neighbours in the docs' example).
 *
 * Adapted for this app:
 * - `m.div` / `m.li` instead of `motion.div`: the app runs `LazyMotion strict`,
 *   which forbids the full component and keeps the feature bundle out of the
 *   entry chunk;
 * - no `asChild` / `Slot`: `as="li"` renders a real `li`, so a list keeps its
 *   `ul > li` shape without cloning a child element;
 * - `duration` (seconds) is a shortcut for a tween, for a caller that wants a
 *   fixed time instead of the spring; `transition` still wins over both;
 * - reduced motion renders at rest: `initial={false}` jumps straight to the
 *   final filter, so nothing blurs, nothing waits, and the content is readable
 *   immediately (Animate UI still blurs here; the OS preference is stricter in
 *   this app than in the docs);
 * - `Blurs` caps its stagger at `holdDelayCap` (160ms) so the last card of a
 *   long batch never waits behind the first ones;
 * - `blurStaggerDelay(index)` is the product's 20ms step / 160ms cap, shared by
 *   every surface so grids, rows and sections arrive on the same rhythm;
 * - `data-blur-state`, `data-blur-motion` and `data-blur-delay` describe what
 *   the wrapper is doing, which is what the tests and a debugging session read.
 */
import { useRef, type ReactElement, type ReactNode, type RefObject } from "react";
import {
  useInView,
  useReducedMotion,
  type MotionProps,
  type Transition,
  type UseInViewOptions,
} from "motion/react";
import * as m from "motion/react-m";

/** 20ms between neighbours: a batch is in view in under a fifth of a second. */
export const BLUR_STAGGER_STEP_MS = 20;

/** No item waits longer than this, however long the batch is. */
export const BLUR_STAGGER_CAP_MS = 160;

/** The product's stagger, in milliseconds. */
export function blurStaggerDelay(index: number): number {
  return Math.min(index * BLUR_STAGGER_STEP_MS, BLUR_STAGGER_CAP_MS);
}

/** Animate UI's in-view gate: off means "the element is already in view". */
export interface UseIsInViewOptions {
  inView?: boolean;
  inViewOnce?: boolean;
  inViewMargin?: UseInViewOptions["margin"];
}

/** A ref nothing attaches to: Motion builds no observer for it. */
const UNOBSERVED: RefObject<HTMLElement | null> = { current: null };

function useIsInView(ref: RefObject<HTMLElement | null>, options: UseIsInViewOptions) {
  const { inView, inViewOnce = false, inViewMargin = "0px" } = options;
  const inViewResult = useInView(ref, { once: inViewOnce, margin: inViewMargin });
  return !inView || inViewResult;
}

export type BlurAs = "div" | "li";

export interface BlurProps extends Omit<
  MotionProps,
  "initial" | "animate" | "exit" | "variants" | "transition"
> {
  children?: ReactNode;
  className?: string;
  /** Milliseconds to wait, added to the transition's own delay. */
  delay?: number;
  /** Blur the element starts from, in pixels. */
  initialBlur?: number;
  /** Blur the element ends at, in pixels. */
  blur?: number;
  /** Fixed time in seconds instead of the default spring. */
  duration?: number;
  transition?: Transition;
  inView?: boolean;
  inViewOnce?: boolean;
  inViewMargin?: UseInViewOptions["margin"];
  /** Wrapper element. `li` keeps a staggered list valid. */
  as?: BlurAs;
}

/** The `m` components are one shape here; only the tag differs. */
function elementFor(as: BlurAs) {
  return (as === "li" ? m.li : m.div) as typeof m.div;
}

export function Blur({
  children,
  className,
  delay = 0,
  initialBlur = 10,
  blur = 0,
  duration,
  transition,
  inView = false,
  inViewOnce = true,
  inViewMargin,
  as = "div",
  ...props
}: BlurProps) {
  // One ref shape for both tags: `elementFor` narrows the component, the DOM
  // node behind it is the same element either way.
  const ref = useRef<HTMLDivElement | null>(null);
  const reduce = useReducedMotion();
  // No IntersectionObserver (a very old engine, a test DOM) means nothing can
  // scroll into view: show the content now instead of leaving it blurred.
  const observable = typeof IntersectionObserver !== "undefined";
  const visible = useIsInView(observable ? ref : UNOBSERVED, {
    inView,
    inViewOnce,
    inViewMargin,
  });
  const Component = elementFor(as);

  const enter: Transition = {
    ...(duration === undefined
      ? { type: "spring", stiffness: 200, damping: 20 }
      : { duration, ease: "easeOut" as const }),
    ...transition,
  };
  const timing: Transition = { ...enter, delay: (enter.delay ?? 0) + delay / 1000 };

  const shared = {
    ref,
    className,
    "data-blur-state": visible ? "visible" : "hidden",
    "data-blur-motion": reduce ? "none" : "blur",
    "data-blur-delay": delay,
    ...props,
  } as const;

  // No animation at all: jump to the final filter, so the content is crisp and
  // readable on the first paint.
  if (reduce) {
    return (
      <Component {...shared} initial={false} animate={false}>
        {children}
      </Component>
    );
  }

  return (
    <Component
      {...shared}
      initial="hidden"
      animate={visible ? "visible" : "hidden"}
      exit="hidden"
      variants={{
        hidden: { filter: `blur(${initialBlur}px)` },
        visible: { filter: `blur(${blur}px)` },
      }}
      transition={timing}
    >
      {children}
    </Component>
  );
}

export interface BlursProps extends Omit<BlurProps, "children"> {
  children: ReactElement | ReactElement[];
  /** Milliseconds added between neighbours. */
  holdDelay?: number;
  /** The longest wait any child takes, in milliseconds. */
  holdDelayCap?: number;
}

export function Blurs({
  children,
  delay = 0,
  holdDelay = 0,
  holdDelayCap = BLUR_STAGGER_CAP_MS,
  ...props
}: BlursProps) {
  const array = children instanceof Array ? children : [children];

  return (
    <>
      {array.map((child, index) => (
        <Blur
          key={child.key ?? index}
          delay={delay + Math.min(index * holdDelay, holdDelayCap)}
          {...props}
        >
          {child}
        </Blur>
      ))}
    </>
  );
}
