/**
 * NavItem — one sidebar row. Active state is a surface step plus a 2px accent
 * marker at the leading edge; nothing else in the row is coloured.
 * Collapsed, the row becomes an icon and gains a tooltip: the label is never
 * simply dropped.
 */
import type { LucideIcon } from "lucide-react";
import { cn } from "@fluid-deck/ui";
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
        "transition-colors duration-[120ms] ease-deck",
        "max-sm:h-11",
        active ? "bg-raised font-medium text-ink" : "text-ink-2 hover:bg-hover hover:text-ink",
        collapsed && "justify-center px-0",
      )}
    >
      {active ? (
        <span
          aria-hidden="true"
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
