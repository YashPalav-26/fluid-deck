/** Sidebar row on Animate UI's menu button; collapsed rows keep their accessible name and the active marker shares a layoutId. */
import type { LucideIcon } from "lucide-react";
import * as m from "motion/react-m";
import { SidebarMenuButton, SIDEBAR_HIGHLIGHT_SPRING } from "./ui/animate/sidebar.tsx";
import { Tooltip } from "./ui/Tooltip.tsx";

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
