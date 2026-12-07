/**
 * Popover — the one floating surface (filters, overflow menus). Radix supplies
 * collision handling, escape and outside-click; the styling is shared by every
 * caller so a new popover cannot invent its own chrome.
 */
import * as PopoverPrimitive from "@radix-ui/react-popover";
import type { ReactNode } from "react";
import { cn } from "@fluid-deck/ui";

export const PopoverRoot = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;

interface PopoverContentProps {
  children: ReactNode;
  align?: "start" | "center" | "end";
  className?: string;
}

export function PopoverContent({ children, align = "start", className }: PopoverContentProps) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={6}
        collisionPadding={12}
        className={cn(
          "deck-pop z-50 w-64 rounded-card border border-line bg-surface p-3 shadow-popover",
          "max-sm:w-[calc(100vw-2rem)]",
          className,
        )}
      >
        {children}
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
}
