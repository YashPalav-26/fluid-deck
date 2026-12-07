/**
 * Tooltip — for the collapsed rail, where an icon has no room for a label.
 * Radix owns hover/focus intent and the escape handling; this file owns only
 * the surface, which is the same popover surface used everywhere else.
 */
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";

export const TooltipProvider = TooltipPrimitive.Provider;

export function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side="right"
          sideOffset={8}
          className="deck-pop z-50 rounded-control border border-line bg-raised px-2 py-1 text-xs text-ink shadow-popover"
        >
          {label}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
