/** Animate UI sidebar primitive: 280ms collapse, shared highlight spring and label blur. No portal'd highlight engine (no sub-menus). */
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";

export const SIDEBAR_WIDTH = 248;
export const SIDEBAR_WIDTH_ICON = 56;

export const SIDEBAR_COLLAPSE = { duration: 0.28, ease: [0.77, 0, 0.175, 1] } as const;

export const SIDEBAR_HIGHLIGHT_SPRING = {
  type: "spring",
  stiffness: 500,
  damping: 40,
} as const;

export const SIDEBAR_LABEL_FADE_MS = 140;

export const SIDEBAR_HIGHLIGHT_FADE_MS = 200;

interface SidebarContextValue {
  collapsed: boolean;
  highlighted: string | null;
  setHighlighted: (id: string | null) => void;
}

const SidebarContext = createContext<SidebarContextValue | null>(null);

export function useSidebar(): SidebarContextValue {
  const value = useContext(SidebarContext);
  if (!value) throw new Error("useSidebar must be used within SidebarProvider");
  return value;
}

/** Controlled sidebar state; publishes the primitive's timing variables. */
export function SidebarProvider({
  collapsed,
  className,
  children,
}: {
  collapsed: boolean;
  className?: string;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const [highlighted, setHighlighted] = useState<string | null>(null);

  const setHighlight = useCallback((id: string | null) => setHighlighted(id), []);
  const value = useMemo(
    () => ({ collapsed, highlighted, setHighlighted: setHighlight }),
    [collapsed, highlighted, setHighlight],
  );

  return (
    <SidebarContext.Provider value={value}>
      <div
        data-sidebar-state={collapsed ? "collapsed" : "expanded"}
        className={cn("group/sidebar", className)}
        style={
          {
            "--animate-ui-sidebar-duration": reduce ? "0ms" : "280ms",
            "--animate-ui-sidebar-easing": "cubic-bezier(0.77, 0, 0.175, 1)",
          } as React.CSSProperties
        }
      >
        {children}
      </div>
    </SidebarContext.Provider>
  );
}

/** Docked rail width is a grid track so collapse never transitions width on a flex sibling. */
export function Sidebar({ className, children }: { className?: string; children: ReactNode }) {
  const { collapsed } = useSidebar();
  return (
    <div
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 grid-rows-[minmax(0,1fr)] bg-surface md:grid",
        "motion-reduce:transition-none",
        className,
      )}
      style={{
        gridTemplateColumns: collapsed ? `${SIDEBAR_WIDTH_ICON}px` : `${SIDEBAR_WIDTH}px`,
        transitionProperty: "grid-template-columns",
        transitionDuration: "var(--animate-ui-sidebar-duration)",
        transitionTimingFunction: "var(--animate-ui-sidebar-easing)",
      }}
    >
      <aside className="h-full min-h-0 overflow-hidden border-r border-line">{children}</aside>
    </div>
  );
}

export function SidebarHeader({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={cn("shrink-0", className)}>{children}</div>;
}

export function SidebarContent({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 py-3", className)}>
      {children}
    </div>
  );
}

export function SidebarFooter({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={cn("shrink-0 px-2 py-2", className)}>{children}</div>;
}

export function SidebarGroup({
  label,
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div role={label ? "group" : undefined} aria-label={label} className={cn(className)}>
      {children}
    </div>
  );
}

export function SidebarMenu({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("space-y-0.5", className)}>{children}</div>;
}

export function SidebarMenuItem({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={cn("relative", className)}>{children}</div>;
}

interface SidebarMenuButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Stable identity for the shared highlight, unique in this sidebar tree. */
  id: string;
  label: string;
  icon?: ReactNode;
  active?: boolean;
  count?: number;
  marker?: ReactNode;
}

export function SidebarMenuButton({
  id,
  label,
  icon,
  active = false,
  count,
  marker,
  className,
  onClick,
  ...props
}: SidebarMenuButtonProps) {
  const { collapsed, highlighted, setHighlighted } = useSidebar();
  const lit = highlighted === id && !active;

  const release = useCallback(() => {
    setHighlighted(highlighted === id ? null : highlighted);
  }, [highlighted, id, setHighlighted]);
  const take = useCallback(() => setHighlighted(id), [id, setHighlighted]);

  return (
    <button
      type="button"
      data-sidebar="menu-button"
      data-active={active ? "" : undefined}
      onClick={onClick}
      onPointerEnter={take}
      onPointerLeave={release}
      onFocus={take}
      onBlur={release}
      className={cn(
        "group/menu-button relative flex h-9 w-full items-center gap-2.5 overflow-hidden rounded-control px-2.5 text-sm",
        "transition-[color,background-color] duration-[120ms] ease-deck active:scale-[0.985]",
        "max-sm:h-11",
        active ? "bg-raised font-medium text-ink" : "text-ink-2 hover:text-ink",
        collapsed && "justify-center px-0",
        className,
      )}
      {...props}
    >
      {lit ? (
        <m.span
          aria-hidden="true"
          layoutId="sidebar-highlight"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{
            layout: SIDEBAR_HIGHLIGHT_SPRING,
            opacity: {
              duration: SIDEBAR_HIGHLIGHT_FADE_MS / 1000,
              ease: [0.25, 0.1, 0.25, 1],
            },
          }}
          className="absolute inset-0 rounded-control bg-hover"
        />
      ) : null}
      {marker}
      <span className="relative flex min-w-0 items-center gap-2.5">
        {icon}
        {/* The ellipsis is held off while the label narrows: a truncated label
            must never flicker through "Col…". */}
        <span
          className={cn(
            "truncate transition-[opacity,filter] ease-out",
            collapsed && "w-0 flex-none overflow-hidden opacity-0 blur-[2px]",
          )}
          style={{ transitionDuration: `${SIDEBAR_LABEL_FADE_MS}ms` }}
        >
          {label}
        </span>
      </span>
      {count !== undefined && count > 0 ? (
        <span
          className={cn(
            "tnum relative ml-auto text-xs text-ink-3",
            collapsed && "absolute -top-0.5 -right-0.5 rounded-full bg-raised px-1 text-[10px]",
          )}
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}
