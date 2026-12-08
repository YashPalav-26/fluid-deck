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
  /** `prose` caps the content column at 720px (settings, forms, inbox). */
  width?: "wide" | "prose";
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
  const { collapsed, drawerOpen, setDrawerOpen } = useShell();

  return (
    <TooltipProvider delayDuration={400}>
      <div className="flex min-h-dvh bg-canvas text-ink">
        <aside
          className={cn(
            "sticky top-0 hidden h-dvh shrink-0 border-r border-line bg-surface md:block",
            "transition-[width] duration-[240ms] ease-deck",
            collapsed ? "w-14" : "w-62",
          )}
        >
          {/* One layout namespace per sidebar: the rail stays mounted behind the
              drawer, so an unscoped `layoutId` would try to morph a hidden
              marker into the drawer's. */}
          <LayoutGroup id="nav-rail">{sidebar}</LayoutGroup>
        </aside>

        <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="deck-overlay fixed inset-0 z-40 bg-black/45 md:hidden" />
            <DialogPrimitive.Content
              aria-describedby={undefined}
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
              width === "wide" ? "mx-auto w-full max-w-[1440px]" : "mx-auto w-full max-w-[720px]",
            )}
          >
            {children}
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
