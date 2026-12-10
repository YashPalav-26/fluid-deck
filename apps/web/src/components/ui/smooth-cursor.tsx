/**
 * SmoothCursor — Magic UI's spring-physics pointer follower.
 *
 * Source: https://magicui.design/r/smooth-cursor.json (registry file
 * `registry/magicui/smooth-cursor.tsx`). Kept from the source: the spring
 * configs (`{damping: 45, stiffness: 400, mass: 1, restDelta: 0.001}`, rotation
 * 60/300, scale 500/35), the 150ms scale dip after a fast move, the
 * `requestAnimationFrame` throttle, the visibility fade (0.15s), the fixed
 * `-50%` centre, `pointer-events: none` and `z-index: 100`.
 *
 * It mounts only where it cannot hurt: `(any-hover: hover) and
 * (any-pointer: fine)` must match, and reduced motion returns `null` before
 * any spring is created.
 *
 * Deviation from the source: the source hides the OS pointer
 * (`document.body.style.cursor = "none"`) and draws a black arrow. This app
 * keeps its native pointer and its own look, so the follower is a Verdigris
 * dot drawn over it with tokens instead. The motion is unchanged.
 */
import { useEffect, useRef, useState } from "react";
import { useReducedMotion, useSpring } from "motion/react";
import * as m from "motion/react-m";

interface Position {
  x: number;
  y: number;
}

const DESKTOP_POINTER_QUERY = "(any-hover: hover) and (any-pointer: fine)";

function isTrackablePointer(pointerType: string) {
  return pointerType !== "touch";
}

export interface SmoothCursorProps {
  cursor?: React.ReactNode;
  springConfig?: {
    damping: number;
    stiffness: number;
    mass: number;
    restDelta: number;
  };
}

const DefaultCursorDot = () => (
  <span
    aria-hidden="true"
    className="block h-3 w-3 rounded-full border border-accent/70 bg-accent/20"
  />
);

export function SmoothCursor({
  cursor = <DefaultCursorDot />,
  springConfig = { damping: 45, stiffness: 400, mass: 1, restDelta: 0.001 },
}: SmoothCursorProps) {
  const reduce = useReducedMotion();
  const lastMousePos = useRef<Position>({ x: 0, y: 0 });
  const velocity = useRef<Position>({ x: 0, y: 0 });
  const lastUpdateTime = useRef(Date.now());
  const [isEnabled, setIsEnabled] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  const cursorX = useSpring(0, springConfig);
  const cursorY = useSpring(0, springConfig);
  const scale = useSpring(1, { ...springConfig, stiffness: 500, damping: 35 });

  useEffect(() => {
    const mediaQuery = window.matchMedia(DESKTOP_POINTER_QUERY);
    const updateEnabled = () => {
      const nextIsEnabled = mediaQuery.matches;
      setIsEnabled(nextIsEnabled);
      if (!nextIsEnabled) setIsVisible(false);
    };
    updateEnabled();
    mediaQuery.addEventListener("change", updateEnabled);
    return () => mediaQuery.removeEventListener("change", updateEnabled);
  }, []);

  useEffect(() => {
    if (!isEnabled) return;

    let timeout: ReturnType<typeof setTimeout> | null = null;

    const updateVelocity = (currentPos: Position) => {
      const currentTime = Date.now();
      const deltaTime = currentTime - lastUpdateTime.current;
      if (deltaTime > 0) {
        velocity.current = {
          x: (currentPos.x - lastMousePos.current.x) / deltaTime,
          y: (currentPos.y - lastMousePos.current.y) / deltaTime,
        };
      }
      lastUpdateTime.current = currentTime;
      lastMousePos.current = currentPos;
    };

    const smoothPointerMove = (event: PointerEvent) => {
      if (!isTrackablePointer(event.pointerType)) return;
      setIsVisible(true);

      const currentPos = { x: event.clientX, y: event.clientY };
      updateVelocity(currentPos);

      const speed = Math.sqrt(velocity.current.x ** 2 + velocity.current.y ** 2);
      cursorX.set(currentPos.x);
      cursorY.set(currentPos.y);

      if (speed > 0.1) {
        scale.set(0.95);
        if (timeout !== null) clearTimeout(timeout);
        timeout = setTimeout(() => scale.set(1), 150);
      }
    };

    let rafId = 0;
    const throttledPointerMove = (event: PointerEvent) => {
      if (!isTrackablePointer(event.pointerType)) return;
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        smoothPointerMove(event);
        rafId = 0;
      });
    };

    window.addEventListener("pointermove", throttledPointerMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", throttledPointerMove);
      if (rafId) cancelAnimationFrame(rafId);
      if (timeout !== null) clearTimeout(timeout);
    };
  }, [cursorX, cursorY, scale, isEnabled]);

  if (reduce || !isEnabled) return null;

  return (
    <m.div
      aria-hidden="true"
      data-testid="smooth-cursor"
      style={{
        position: "fixed",
        left: cursorX,
        top: cursorY,
        translateX: "-50%",
        translateY: "-50%",
        scale,
        zIndex: 100,
        pointerEvents: "none",
        willChange: "transform",
      }}
      initial={false}
      animate={{ opacity: isVisible ? 1 : 0 }}
      transition={{ duration: 0.15 }}
    >
      {cursor}
    </m.div>
  );
}
