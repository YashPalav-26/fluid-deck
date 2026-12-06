/**
 * Button — one component, four intents, two sizes. Intent carries meaning:
 * `primary` is the single accent-filled action on a surface, `secondary`
 * is the default chrome button, `ghost` is chrome-free, `danger` is
 * destructive. Nothing here invents a colour outside the tokens.
 */
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@fluid-deck/ui";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

const BASE =
  "inline-flex items-center justify-center gap-1.5 rounded-control font-medium whitespace-nowrap " +
  "transition-colors duration-[120ms] ease-deck disabled:pointer-events-none disabled:opacity-45";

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
    <button
      type={type}
      className={cn(BASE, SIZES[size], VARIANTS[variant], className)}
      {...props}
    />
  );
}
