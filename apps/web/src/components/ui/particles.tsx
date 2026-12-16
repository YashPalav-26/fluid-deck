/** Animate UI burst primitive; decorative and renders nothing under reduced motion. */
import { createContext, useContext, useRef } from "react";
import type { ReactNode } from "react";
import { AnimatePresence, useInView, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";

type Side = "top" | "bottom" | "left" | "right";
type Align = "start" | "center" | "end";

interface ParticlesContextValue {
  animate: boolean;
  isInView: boolean;
}

const ParticlesContext = createContext<ParticlesContextValue | null>(null);

function useParticles(): ParticlesContextValue {
  const value = useContext(ParticlesContext);
  if (!value) throw new Error("ParticlesEffect must be used within Particles");
  return value;
}

export interface ParticlesProps {
  animate?: boolean;
  inView?: boolean;
  inViewMargin?: string;
  className?: string;
  children: ReactNode;
}

export function Particles({
  animate = true,
  inView = false,
  inViewMargin = "0px",
  className,
  children,
}: ParticlesProps) {
  const ref = useRef<HTMLDivElement>(null);
  const inViewResult = useInView(ref, { once: true, margin: inViewMargin as "0px" });
  const isInView = !inView || inViewResult;

  return (
    <ParticlesContext.Provider value={{ animate, isInView }}>
      <m.div ref={ref} style={{ position: "relative" }} className={className}>
        {children}
      </m.div>
    </ParticlesContext.Provider>
  );
}

export interface ParticlesEffectProps {
  side?: Side;
  align?: Align;
  count?: number;
  radius?: number;
  spread?: number;
  duration?: number;
  holdDelay?: number;
  sideOffset?: number;
  alignOffset?: number;
  delay?: number;
  className?: string;
}

export function ParticlesEffect({
  side = "top",
  align = "center",
  count = 6,
  radius = 30,
  spread = 360,
  duration = 0.8,
  holdDelay = 0.05,
  sideOffset = 0,
  alignOffset = 0,
  delay = 0,
  className,
}: ParticlesEffectProps) {
  const { animate, isInView } = useParticles();
  const reduce = useReducedMotion();

  const isVertical = side === "top" || side === "bottom";
  const alignPct = align === "start" ? "0%" : align === "end" ? "100%" : "50%";

  const top = isVertical
    ? side === "top"
      ? `calc(0% - ${sideOffset}px)`
      : `calc(100% + ${sideOffset}px)`
    : `calc(${alignPct} + ${alignOffset}px)`;

  const left = isVertical
    ? `calc(${alignPct} + ${alignOffset}px)`
    : side === "left"
      ? `calc(0% - ${sideOffset}px)`
      : `calc(100% + ${sideOffset}px)`;

  const containerStyle = {
    position: "absolute" as const,
    top,
    left,
    transform: "translate(-50%, -50%)",
  };

  const fullCircle = spread % 360 === 0 && spread !== 0;
  const angleStep =
    (spread * (Math.PI / 180)) / (fullCircle ? Math.max(1, count) : Math.max(1, count - 1));

  return (
    <AnimatePresence>
      {animate &&
        isInView &&
        !reduce &&
        [...Array(count)].map((_, index) => {
          const angle = index * angleStep;
          const x = Math.round(Math.cos(angle) * radius * 100) / 100;
          const y = Math.round(Math.sin(angle) * radius * 100) / 100;

          return (
            <m.div
              key={index}
              data-particle=""
              className={className}
              style={{ ...containerStyle }}
              initial={{ scale: 0, opacity: 0 }}
              animate={{
                x: `${x}px`,
                y: `${y}px`,
                scale: [0, 1, 0],
                opacity: [0, 1, 0],
              }}
              transition={{ duration, delay: delay + index * holdDelay, ease: "easeOut" }}
            />
          );
        })}
    </AnimatePresence>
  );
}
