/**
 * Button — one component, four intents, two sizes. Intent carries meaning:
 * `primary` is the single accent-filled action on a surface, `secondary`
 * is the default chrome button, `ghost` is chrome-free, `danger` is
 * destructive. Nothing here invents a colour outside the tokens.
 *
 * Phase 2: the press is a spring, so releasing a button settles instead of
 * snapping. `active:scale` is the CSS fallback on top of it, which also covers a
 * keyboard activation the spring alone does not. Colour changes stay in CSS
 * (120ms), and only the primary action lifts on hover: a page of secondary
 * buttons that all float reads as noise.
 */
import type { ButtonHTMLAttributes } from "react";
import type { HTMLMotionProps } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";
import { SPRING_CONTROL } from "../../motion/presets.ts";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

const BASE =
  "inline-flex items-center justify-center gap-1.5 rounded-control font-medium whitespace-nowrap " +
  "active:scale-[0.985] transition-[color,background-color,border-color] duration-[120ms] ease-deck " +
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

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = "secondary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <m.button
      type={type}
      whileTap={{ scale: 0.95 }}
      whileHover={variant === "primary" ? { y: -1 } : undefined}
      transition={SPRING_CONTROL}
      className={cn(BASE, SIZES[size], VARIANTS[variant], className)}
      // Motion's drag handlers have a different signature than React's; the
      // rest of the button surface is identical.
      {...(props as HTMLMotionProps<"button">)}
    />
  );
}
