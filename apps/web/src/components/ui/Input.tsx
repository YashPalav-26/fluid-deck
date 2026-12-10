/** Input — the single text/select-free field style used by forms and filters. */
import type { InputHTMLAttributes } from "react";
import { cn } from "@fluid-deck/ui";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-9 w-full rounded-control border border-line-field bg-surface px-2.5 text-sm text-ink",
        "placeholder:text-ink-3",
        "transition-[border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.2,0,0,1)]",
        "hover:border-ink-3",
        "focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-accent/20 focus-visible:outline-none",
        "disabled:cursor-not-allowed disabled:bg-raised disabled:text-ink-3",
        "max-sm:h-11",
        className,
      )}
      {...props}
    />
  );
}
