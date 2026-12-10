/**
 * NavItem — one sidebar row, rendered by Animate UI's `SidebarMenuButton`.
 * Active state is a surface step plus a 2px accent marker at the leading edge;
 * nothing else in the row is coloured. Hovering or focusing a row hands the
 * sidebar's single highlight surface to it, which glides across on the
 * primitive's spring.
 *
 * Collapsed, the row becomes an icon and gains a tooltip: the label is never
 * simply dropped — it stays in the accessible name and fades out through a
 * light blur, as Animate UI's sidebar does with its labels.
 *
 * The marker is a shared element (`layoutId`): navigating slides it from the
 * old row to the new one instead of blinking out and in. Each Sidebar instance
 * is wrapped in its own `LayoutGroup` by `AppShell`, so the docked rail and the
 * mobile drawer never animate into each other. Reduced motion is handled by the
 * app's `MotionConfig reducedMotion="user"`.
 */
import type { LucideIcon } from "lucide-react";
import * as m from "motion/react-m";
import { SidebarMenuButton, SIDEBAR_HIGHLIGHT_SPRING } from "./ui/animate/sidebar.tsx";
import { Tooltip } from "./ui/Tooltip.tsx";

/** Animate UI's sidebar highlight spring. */
export const NAV_HIGHLIGHT_SPRING = SIDEBAR_HIGHLIGHT_SPRING;

interface NavItemProps {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  count?: number;
  collapsed?: boolean;
  onClick: () => void;
}

/** One stable identity per row, shared by the rail and the drawer trees. */
function navId(label: string): string {
  return `nav-${label.toLocaleLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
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
    <SidebarMenuButton
      id={navId(label)}
      label={label}
      active={active}
      count={count}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? label : undefined}
      icon={<Icon aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={1.75} />}
      marker={
        active ? (
          <m.span
            aria-hidden="true"
            layoutId="nav-active-marker"
            transition={NAV_HIGHLIGHT_SPRING}
            className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-accent"
          />
        ) : null
      }
    />
  );

  return collapsed ? <Tooltip label={label}>{row}</Tooltip> : row;
}
