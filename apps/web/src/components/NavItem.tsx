/**
 * NavItem — one sidebar row. Active state is a surface step plus a 2px accent
 * marker at the leading edge; nothing else in the row is coloured.
 * Collapsed, the row becomes an icon and gains a tooltip: the label is never
 * simply dropped.
 *
 * The marker is a shared element (`layoutId`): navigating slides it from the
 * old row to the new one instead of blinking out and in. Each Sidebar instance
 * is wrapped in its own `LayoutGroup` by `AppShell`, so the docked rail and the
 * mobile drawer never animate into each other.
 */
import type { LucideIcon } from "lucide-react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";
import { SPRING_CONTROL } from "../motion/presets.ts";
import { Tooltip } from "./ui/Tooltip.tsx";

interface NavItemProps {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  count?: number;
  collapsed?: boolean;
  onClick: () => void;
}

export function NavItem({
  label,
  icon: Icon,
  active = false,
  count,
  collapsed = false,
  onClick,
}: NavItemProps) {
  const row = (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? label : undefined}
      className={cn(
        "group relative flex h-9 w-full items-center gap-2.5 rounded-control px-2.5 text-sm",
        "transition-[color,background-color,scale] duration-[120ms] ease-deck",
        "active:scale-[0.985]",
        "max-sm:h-11",
        active ? "bg-raised font-medium text-ink" : "text-ink-2 hover:bg-hover hover:text-ink",
        collapsed && "justify-center px-0",
      )}
    >
      {active ? (
        <m.span
          aria-hidden="true"
          layoutId="nav-active-marker"
          transition={SPRING_CONTROL}
          className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-accent"
        />
      ) : null}
      <Icon aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={1.75} />
      <span className={cn("truncate", collapsed && "sr-only")}>{label}</span>
      {count !== undefined && count > 0 ? (
        <span
          className={cn(
            "tnum ml-auto text-xs text-ink-3",
            collapsed && "absolute -top-0.5 -right-0.5 rounded-full bg-raised px-1 text-[10px]",
          )}
        >
          {count}
        </span>
      ) : null}
    </button>
  );

  return collapsed ? <Tooltip label={label}>{row}</Tooltip> : row;
}
