/**
 * One motion root for the whole app.
 *
 * `LazyMotion` + `strict` keeps the feature bundle out of the entry chunk and
 * forbids the full `motion` component, so every animated surface below uses the
 * lightweight `m` primitives. `MotionConfig` supplies the product's single
 * transition (180ms, cubic-bezier(0.2, 0, 0, 1)) and defers to the OS
 * reduced-motion setting instead of animating transforms when it is on.
 */
import { LazyMotion, MotionConfig } from "motion/react";
import type { ReactNode } from "react";

const loadFeatures = () => import("./features.ts").then((module) => module.default);

export function MotionRoot({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user" transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}
