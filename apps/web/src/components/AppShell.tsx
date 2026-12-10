/**
 * UI-001 app shell: sidebar + 52px header + main.
 *
 * Desktop sidebar is 248px and collapses to a 56px rail (persisted); below
 * 768px it becomes a Radix-based drawer, which buys the focus trap, escape and
 * focus restore that a hand-rolled overlay would have to reimplement. Content
 * is capped at 1440px for the library and 720px for reading-width surfaces.
 */
import * as DialogPrimitive from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { LayoutGroup } from "motion/react";
import { cn } from "@fluid-deck/ui";
import { useShell } from "../contexts/shell.tsx";
import { Header } from "./Header.tsx";
import { TooltipProvider } from "./ui/Tooltip.tsx";
import { SmoothCursor } from "./ui/smooth-cursor.tsx";
import { ParticleBurst } from "./ParticleBurst.tsx";

interface AppShellProps {
  sidebar: ReactNode;
  children: ReactNode;
  title?: ReactNode;
  onOpenPalette?: () => void;
  onImport?: () => void;
  onAddResource?: () => void;
  onNewCollection?: () => void;
  /** UI-004: persistent header search. */
  headerSearch?: ReactNode;
  /**
   * `prose` caps the content column at 720px and centres it (settings).
   * `inbox` keeps a narrower column than the library but leaves it on the
   * workspace's left axis instead of floating it 236px in.
   */
  width?: "wide" | "prose" | "inbox";
}

export function AppShell({
  sidebar,
  children,
  title,
  onOpenPalette,
  onImport,
  onAddResource,
  onNewCollection,
  headerSearch,
  width = "wide",
}: AppShellProps) {
  const { collapsed, drawerOpen, setDrawerOpen, drawerTriggerRef } = useShell();

  return (
    <TooltipProvider delayDuration={400}>
      {/* Mounts only for a fine pointer without reduced motion, and never
          takes a click: see `SmoothCursor`. */}
      <SmoothCursor />
      {/* One burst surface for the whole app; screens call `fireBurst()`. */}
      <ParticleBurst />
      <div className="flex min-h-dvh bg-canvas text-ink">
        <div
          className={cn(
            "sticky top-0 hidden h-dvh shrink-0 bg-surface md:grid",
            "grid-rows-[minmax(0,1fr)]",
            // Animating the track instead of the box: the rail's width is the
            // grid column, so collapsing it no longer transitions `width`.
            // The timing is Animate UI's sidebar collapse (0.28s on
            // cubic-bezier(0.77, 0, 0.175, 1)) and it stops under reduced motion.
            "transition-[grid-template-columns] duration-[280ms] ease-[cubic-bezier(0.77,0,0.175,1)] motion-reduce:transition-none",
            collapsed ? "grid-cols-[56px]" : "grid-cols-[248px]",
          )}
        >
          {/* One layout namespace per sidebar: the rail stays mounted behind the
              drawer, so an unscoped `layoutId` would try to morph a hidden
              marker into the drawer's. */}
          <aside className="h-full min-h-0 overflow-hidden border-r border-line">
            <LayoutGroup id="nav-rail">{sidebar}</LayoutGroup>
          </aside>
        </div>

        <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="deck-overlay fixed inset-0 z-40 bg-black/45 md:hidden" />
            <DialogPrimitive.Content
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                // The drawer is opened from a plain button, not a Radix
                // Trigger, so restore focus to it explicitly.
                const trigger = drawerTriggerRef.current;
                if (trigger && trigger.isConnected) {
                  event.preventDefault();
                  trigger.focus();
                }
              }}
              className="deck-drawer fixed inset-y-0 left-0 z-50 flex w-[288px] max-w-[85vw] flex-col border-r border-line bg-canvas shadow-dialog focus:outline-none md:hidden"
            >
              <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
              <LayoutGroup id="nav-drawer">{sidebar}</LayoutGroup>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>

        <div className="flex min-w-0 flex-1 flex-col">
          <Header
            title={title}
            search={headerSearch}
            onOpenPalette={onOpenPalette}
            onImport={onImport}
            onAddResource={onAddResource}
            onNewCollection={onNewCollection}
          />
          <main
            className={cn(
              // 3D tilt and spring overshoot must never widen the page.
              "min-w-0 flex-1 overflow-x-clip px-4 py-5 md:px-6 md:py-6",
              width === "wide"
                ? "mx-auto w-full max-w-[1440px]"
                : width === "prose"
                  ? "mx-auto w-full max-w-[720px]"
                  : "w-full max-w-[960px]",
            )}
          >
            {children}
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
