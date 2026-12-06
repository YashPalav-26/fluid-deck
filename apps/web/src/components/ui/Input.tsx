/** Input — the single text/select-free field style used by forms and filters. */
import type { InputHTMLAttributes } from "react";
import { cn } from "@fluid-deck/ui";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-9 w-full rounded-control border border-line-strong bg-surface px-2.5 text-sm text-ink",
        "placeholder:text-ink-3",
        "transition-colors duration-[120ms] ease-deck hover:border-line-strong",
        "disabled:cursor-not-allowed disabled:bg-raised disabled:text-ink-3",
        "max-sm:h-11",
        className,
      )}
      {...props}
    />
  );
}
