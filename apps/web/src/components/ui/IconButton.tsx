/**
 * IconButton — square, icon-only control. The accessible name is required by
 * the type, because an icon alone is never a name. 44px on touch pointers.
 *
 * Phase 2: a spring press, so a dense toolbar of icon buttons still feels
 * physical. Motion forwards the ref, which Radix's `asChild` triggers need.
 */
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import type { HTMLMotionProps } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";
import { SPRING_CONTROL } from "../../motion/presets.ts";

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  "aria-label": string;
  children: ReactNode;
  tone?: "default" | "muted" | "danger";
  /** Forwarded to the button so callers can restore focus to it. */
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({
  children,
  className,
  tone = "default",
  type = "button",
  ref,
  ...props
}: IconButtonProps) {
  return (
    <m.button
      ref={ref}
      type={type}
      whileTap={{ scale: 0.95 }}
      transition={SPRING_CONTROL}
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-control",
        "transition-[color,background-color] duration-[120ms] ease-deck",
        "max-sm:h-11 max-sm:w-11",
        tone === "default" && "text-ink-2 hover:bg-hover hover:text-ink",
        tone === "muted" && "text-ink-3 hover:bg-hover hover:text-ink",
        tone === "danger" && "text-ink-3 hover:bg-danger-soft hover:text-danger",
        "disabled:pointer-events-none disabled:opacity-45",
        className,
      )}
      {...(props as HTMLMotionProps<"button">)}
    >
      {children}
    </m.button>
  );
}
