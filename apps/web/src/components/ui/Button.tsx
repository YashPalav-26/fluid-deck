/**
 * Button — one component, four intents, two sizes. Intent carries meaning:
 * `primary` is the single accent-filled action on a surface, `secondary`
 * is the default chrome button, `ghost` is chrome-free, `danger` is
 * destructive. Nothing here invents a colour outside the tokens.
 *
 * The press is Animate UI's ripple button. Source:
 * `@animate-ui/react/primitives/buttons/ripple`
 * (`packages/react/src/primitives/buttons/ripple/index.tsx`) and
 * https://animate-ui.com/docs/primitives/buttons/ripple. Kept: each click
 * spawns a 20px dot at the pointer that grows to `scale` 10 while fading from
 * 0.5 to 0 over 600ms on `easeOut`, then is removed; rapid clicks each get
 * their own dot; the press scales to `tapScale` 0.95 on a spring
 * `{stiffness: 550, damping: 30, restSpeed: 10}`.
 *
 * The public props are unchanged (`variant`, `size`, `ref`, every native
 * button prop). The ripple colour is a token: the accent wash on the outlined
 * intents, the canvas tint on the filled ones.
 *
 * Reduced motion: no dot growth and no press scale — the dot fades in place,
 * so the press still answers without moving.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ButtonHTMLAttributes, MouseEvent as ReactMouseEvent, Ref } from "react";
import type { HTMLMotionProps } from "motion/react";
import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

const BASE =
  "relative inline-flex items-center justify-center gap-1.5 overflow-hidden rounded-control font-medium whitespace-nowrap " +
  "transition-[color,background-color,border-color] duration-[120ms] ease-deck " +
  "disabled:pointer-events-none disabled:opacity-45";

const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-2.5 text-2xs",
  md: "h-9 px-3 text-sm",
};

const VARIANTS: Record<ButtonVariant, string> = {
  // Text colour is the theme's canvas: near-white on the dark accent, near-black
  // on the light one — readable in both themes from a single declaration.
  primary: "bg-accent text-canvas hover:bg-accent-hover",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-hover",
  ghost: "text-ink-2 hover:bg-hover hover:text-ink",
  danger: "bg-danger text-canvas hover:opacity-90",
};

/** The ripple reads as a light wash on filled intents, accent on the rest. */
const RIPPLE_COLOR: Record<ButtonVariant, string> = {
  primary: "color-mix(in oklch, var(--canvas) 45%, transparent)",
  danger: "color-mix(in oklch, var(--canvas) 45%, transparent)",
  secondary: "var(--accent-soft)",
  ghost: "var(--accent-soft)",
};

const RIPPLE_TRANSITION = { duration: 0.6, ease: "easeOut" } as const;
const TAP_SCALE = 0.95;
const SCALE_SPRING = { type: "spring", stiffness: 550, damping: 30, restSpeed: 10 } as const;
const RIPPLE_LIFETIME_MS = 600;

interface Ripple {
  id: number;
  x: number;
  y: number;
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Forwarded to the button so callers and Radix triggers can hold it. */
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = "secondary",
  size = "md",
  className,
  type = "button",
  onClick,
  ref,
  children,
  style,
  ...props
}: ButtonProps) {
  const reduce = useReducedMotion();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  const createRipple = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    const rect = button.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = (event.clientX - rect.left) * (button.offsetWidth / rect.width);
    const y = (event.clientY - rect.top) * (button.offsetHeight / rect.height);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    const ripple: Ripple = { id: nextId.current++, x, y };
    setRipples((current) => [...current, ripple]);
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setRipples((current) => current.filter((item) => item.id !== ripple.id));
    }, RIPPLE_LIFETIME_MS);
    timers.current.add(timer);
  }, []);

  const handleClick = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>) => {
      createRipple(event);
      onClick?.(event);
    },
    [createRipple, onClick],
  );

  return (
    <m.button
      ref={(node) => {
        buttonRef.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      }}
      type={type}
      onClick={handleClick}
      initial={reduce ? undefined : { scale: 1 }}
      whileTap={reduce ? undefined : { scale: TAP_SCALE }}
      whileHover={variant === "primary" ? { y: -1 } : undefined}
      transition={SCALE_SPRING}
      className={cn(BASE, SIZES[size], VARIANTS[variant], className)}
      // Motion's drag handlers have a different signature than React's; the
      // rest of the button surface is identical.
      {...(props as HTMLMotionProps<"button">)}
      style={{
        ...style,
        ["--ripple-button-ripple-color" as string]: RIPPLE_COLOR[variant],
      }}
    >
      {ripples.map((ripple) => (
        <m.span
          key={ripple.id}
          aria-hidden="true"
          initial={{ scale: reduce ? 10 : 0, opacity: 0.5 }}
          animate={{ scale: 10, opacity: 0 }}
          transition={RIPPLE_TRANSITION}
          style={{
            position: "absolute",
            borderRadius: "50%",
            pointerEvents: "none",
            width: "20px",
            height: "20px",
            backgroundColor: "var(--ripple-button-ripple-color)",
            top: ripple.y - 10,
            left: ripple.x - 10,
          }}
        />
      ))}
      {children}
    </m.button>
  );
}
