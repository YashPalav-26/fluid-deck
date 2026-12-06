/**
 * IconButton — square, icon-only control. The accessible name is required by
 * the type, because an icon alone is never a name. 44px on touch pointers.
 */
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@fluid-deck/ui";

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  "aria-label": string;
  children: ReactNode;
  tone?: "default" | "muted" | "danger";
}

export function IconButton({
  children,
  className,
  tone = "default",
  type = "button",
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-control",
        "transition-colors duration-[120ms] ease-deck",
        "max-sm:h-11 max-sm:w-11",
        tone === "default" && "text-ink-2 hover:bg-hover hover:text-ink",
        tone === "muted" && "text-ink-3 hover:bg-hover hover:text-ink",
        tone === "danger" && "text-ink-3 hover:bg-danger-soft hover:text-danger",
        "disabled:pointer-events-none disabled:opacity-45",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
