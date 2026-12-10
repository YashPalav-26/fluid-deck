/**
 * NavItem — one sidebar row. Active state is a surface step plus a 2px accent
 * marker at the leading edge; nothing else in the row is coloured.
 * Collapsed, the row becomes an icon and gains a tooltip: the label is never
 * simply dropped — it stays in the accessible name and fades out through a
 * light blur, as Animate UI's sidebar does with its labels.
 *
 * The marker is a shared element (`layoutId`): navigating slides it from the
 * old row to the new one instead of blinking out and in. The spring is Animate
 * UI's sidebar highlight (`{stiffness: 500, damping: 40}`), taken from
 * `@animate-ui/react/primitives/sidebar`. Each Sidebar instance is wrapped in
 * its own `LayoutGroup` by `AppShell`, so the docked rail and the mobile drawer
 * never animate into each other. Reduced motion is handled by the app's
 * `MotionConfig reducedMotion="user"`.
 */
import type { LucideIcon } from "lucide-react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";
import { Tooltip } from "./ui/Tooltip.tsx";

/** Animate UI's sidebar highlight spring. */
export const NAV_HIGHLIGHT_SPRING = { type: "spring", stiffness: 500, damping: 40 } as const;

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
      data-sidebar="menu-button"
      className={cn(
        "group relative flex h-9 w-full items-center gap-2.5 overflow-hidden rounded-control px-2.5 text-sm",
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
          transition={NAV_HIGHLIGHT_SPRING}
          className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-accent"
        />
      ) : null}
      <Icon aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={1.75} />
      {/* Animate UI fades labels out through a 2px blur in the first half of the
          collapse; 140ms is that half. */}
      <span
        className={cn(
          "truncate transition-[opacity,filter] duration-[140ms] ease-out",
          collapsed && "w-0 flex-none overflow-hidden opacity-0 blur-[2px]",
        )}
      >
        {label}
      </span>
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
