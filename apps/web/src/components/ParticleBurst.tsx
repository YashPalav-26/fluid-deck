/**
 * Completion burst — the one place the particles are allowed to fire.
 *
 * Rule: particles celebrate a completed write (save, collection create, bulk
 * move), never a hover and never a keystroke. Screens call `fireBurst()` after
 * the write resolves; this component listens.
 *
 * It mounts nothing under reduced motion: `fireBurst()` has no listener to
 * call, so no particle element is ever created.
 */
import { useEffect, useState } from "react";
import { useReducedMotion } from "motion/react";
import { Particles, ParticlesEffect } from "./ui/particles.tsx";

const listeners = new Set<() => void>();

/** Announce a completed write. A no-op when nothing is listening. */
export function fireBurst(): void {
  for (const listener of listeners) listener();
}

export function ParticleBurst() {
  const reduce = useReducedMotion();
  const [burst, setBurst] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const bump = () => setBurst((current) => current + 1);
    listeners.add(bump);
    return () => {
      listeners.delete(bump);
    };
  }, [reduce]);

  if (reduce || burst === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex justify-center"
    >
      {/* `key` remounts the burst so every write replays it. */}
      <Particles key={burst} animate>
        <ParticlesEffect
          className="h-1.5 w-1.5 rounded-full bg-accent"
          count={6}
          radius={30}
          spread={360}
          duration={0.8}
          holdDelay={0.05}
        />
      </Particles>
    </div>
  );
}
