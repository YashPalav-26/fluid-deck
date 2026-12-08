/**
 * UI-009 / Phase 1 — the shared empty state, with one piece of product art:
 * a fanned deck drawn in CSS, lit by a single accent glow. No stock images, and
 * the art is `aria-hidden` because the text already says everything.
 *
 * Phase 2: the deck reacts. Moving across the art fans the three cards apart
 * with a soft spring; the cards drift a few pixels at rest so the surface never
 * looks frozen. Pointer tracking stays on motion values (no React state), and
 * `MotionConfig reducedMotion="user"` plus the `motion-safe` float class mean a
 * reduced-motion visitor gets the still composition.
 */
import { useCallback } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import * as m from "motion/react-m";
import { SPRING_SPATIAL } from "../../motion/presets.ts";

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
  /** The single accent glow in the product is allowed on one empty library. */
  glow?: boolean;
}

function DeckArt() {
  const reducedMotion = useReducedMotion();
  const pointer = useMotionValue(0);
  const fan = useSpring(pointer, SPRING_SPATIAL);

  // -1 at the left edge, +1 at the right: each card spreads and tilts from it.
  const leftCardX = useTransform(fan, (value) => value * -12);
  const leftCardRotate = useTransform(fan, (value) => -17 + value * -5);
  const middleCardRotate = useTransform(fan, (value) => -8 + value * 2);
  const rightCardX = useTransform(fan, (value) => value * 12);
  const rightCardRotate = useTransform(fan, (value) => value * 6);

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (reducedMotion || event.pointerType === "touch") return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width === 0) return;
      pointer.set(((event.clientX - rect.left) / rect.width - 0.5) * 2);
    },
    [pointer, reducedMotion],
  );

  const handlePointerLeave = useCallback(() => pointer.set(0), [pointer]);

  return (
    <div
      aria-hidden="true"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="relative mx-auto mb-5 h-16 w-24 motion-safe:animate-[deck-float_6s_ease-in-out_infinite]"
    >
      <m.span
        style={{ x: leftCardX, rotate: leftCardRotate }}
        className="absolute top-1 left-1 h-14 w-10 rounded-[6px] border border-line-strong bg-surface"
      />
      <m.span
        style={{ rotate: middleCardRotate }}
        className="absolute top-1 left-[26px] h-14 w-10 rounded-[6px] border border-line-strong bg-raised"
      />
      <m.span
        style={{ x: rightCardX, rotate: rightCardRotate }}
        className="absolute top-0 left-[50px] h-14 w-10 rounded-[6px] border border-line-strong bg-surface shadow-popover"
      />
      <span className="absolute top-[30px] left-[36px] h-1 w-12 rounded-full bg-accent/60" />
      <span className="absolute top-[38px] left-[36px] h-1 w-7 rounded-full bg-line-strong" />
    </div>
  );
}

export function EmptyState({ title, description, action, glow = false }: EmptyStateProps) {
  return (
    <div
      data-testid="empty-state"
      className="relative overflow-hidden rounded-card border border-dashed border-line px-6 py-12 text-center"
    >
      {glow ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 h-56 w-56 -translate-x-1/2 rounded-full"
          style={{
            background: "radial-gradient(circle, oklch(0.8 0.11 172 / 16%) 0%, transparent 70%)",
          }}
        />
      ) : null}
      <div className="relative">
        <DeckArt />
        <h2 className="text-base font-medium text-ink">{title}</h2>
        {description ? (
          <p className="mx-auto mt-1 max-w-sm text-sm text-ink-2">{description}</p>
        ) : null}
        {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
      </div>
    </div>
  );
}
