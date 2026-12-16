/**
 * Animate UI Blur primitive adapted for LazyMotion strict: delays are milliseconds, reduced motion starts at rest, and stagger caps at 160ms.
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
  delay?: number;
  initialBlur?: number;
  blur?: number;
  duration?: number;
  transition?: Transition;
  inView?: boolean;
  inViewOnce?: boolean;
  inViewMargin?: UseInViewOptions["margin"];
  /** Wrapper element. `li` keeps a staggered list valid. */
  as?: BlurAs;
}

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
  holdDelay?: number;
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
