/**
 * Animate UI's particles, anchored on the item a create just produced.
 *
 * The burst is the same one as the primitive in `../particles.tsx` — six
 * Verdigris dots, spread round `spread` degrees at `radius` 30px, each growing
 * then shrinking while it fades, 0.8s on `easeOut`, 0.05s apart — but it is
 * positioned on the new card or row itself instead of on a toast or the middle
 * of the screen. Decorations only: the wrapper takes no pointer events and is
 * hidden from assistive tech.
 *
 * Nothing mounts unless this exact item is the one being celebrated, and
 * nothing at all under reduced motion.
 */
import { useReducedMotion } from "motion/react";
import { cn } from "@fluid-deck/ui";
import { useRecentCreation, type CreationKind } from "../../../motion/creation-celebration.ts";
import { Particles, ParticlesEffect } from "../particles.tsx";

interface CreationParticlesProps {
  id: string;
  kind: CreationKind;
  /** Which edge of the item the dots start from. */
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  sideOffset?: number;
  className?: string;
}

export function CreationParticles({
  id,
  kind,
  side = "top",
  align = "center",
  sideOffset = 0,
  className,
}: CreationParticlesProps) {
  const reduce = useReducedMotion();
  const recent = useRecentCreation();

  if (reduce || recent === null || recent.id !== id || recent.kind !== kind) return null;

  return (
    <div
      aria-hidden="true"
      data-creation-particles={kind}
      className={cn("pointer-events-none absolute inset-0 z-20", className)}
    >
      <Particles animate className="h-full w-full">
        <ParticlesEffect
          className="h-1.5 w-1.5 rounded-full bg-accent"
          count={6}
          radius={30}
          spread={360}
          duration={0.8}
          holdDelay={0.05}
          side={side}
          align={align}
          sideOffset={sideOffset}
        />
      </Particles>
    </div>
  );
}
