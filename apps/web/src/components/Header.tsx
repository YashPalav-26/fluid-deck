/**
 * Header — 52px, sticky. Holds the page title, the one search field, and the
 * actions. Below 768px the search collapses to an icon that opens a full-width
 * layer: the field is never squeezed into a 200px gap beside four buttons.
 *
 * The field is rendered once, in one of the two slots, because a hidden copy
 * would duplicate the input's label and id.
 */
import { useEffect, useState } from "react";
import { Menu, PanelLeft, Plus, Search, X } from "lucide-react";
import type { ReactNode } from "react";
import { useShell } from "../contexts/shell.tsx";
import { Button } from "./ui/Button.tsx";
import { IconButton } from "./ui/IconButton.tsx";
import { PopoverContent, PopoverRoot, PopoverTrigger } from "./ui/Popover.tsx";
import { ThemeToggle } from "./ThemeToggle.tsx";
import { Kbd } from "./ui/Kbd.tsx";
import { Blur } from "./ui/animate/blur.tsx";

/**
 * The bar reveals once, on mount: title, then the search field, then the
 * actions, 30ms apart. Milliseconds, as the Animate UI primitive takes them.
 *
 * The blur stays on these three clusters and never on the sticky `<header>`:
 * a `filter` there would unpin it and trap the Add popover and the tooltips in
 * a new stacking context.
 */
const REVEAL = { left: 0, search: 30, actions: 60 } as const;
const REVEAL_MS = 0.28;
const REVEAL_BLUR = 6;

interface HeaderProps {
  title?: ReactNode;
  search?: ReactNode;
  onOpenPalette?: () => void;
  onImport?: () => void;
  /** Manual Add resource dialog. */
  onAddResource?: () => void;
  /** The existing Create Collection dialog. */
  onNewCollection?: () => void;
}

function useWideViewport(): boolean {
  const [wide, setWide] = useState(
    () => typeof window === "undefined" || window.matchMedia("(min-width: 768px)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(min-width: 768px)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return wide;
}

export function Header({
  title,
  search,
  onOpenPalette,
  onImport,
  onAddResource,
  onNewCollection,
}: HeaderProps) {
  const { collapsed, toggleCollapsed, setDrawerOpen, drawerTriggerRef } = useShell();
  const wide = useWideViewport();
  const [searchOpen, setSearchOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur">
      <div className="flex h-13 items-center gap-2 px-3 md:px-4">
        <IconButton
          ref={drawerTriggerRef}
          aria-label="Toggle navigation"
          className="md:hidden"
          onClick={() => setDrawerOpen(true)}
        >
          <Menu aria-hidden="true" className="h-4.5 w-4.5" strokeWidth={1.75} />
        </IconButton>

        <Blur
          inView={false}
          duration={REVEAL_MS}
          initialBlur={REVEAL_BLUR}
          delay={REVEAL.left}
          className="hidden min-w-0 flex-1 md:flex md:items-center md:gap-2"
        >
          <IconButton
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            tone="muted"
            onClick={toggleCollapsed}
          >
            <PanelLeft aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
          </IconButton>
          <div className="min-w-0 truncate">{title}</div>
        </Blur>

        {wide ? (
          <Blur
            inView={false}
            duration={REVEAL_MS}
            initialBlur={REVEAL_BLUR}
            delay={REVEAL.search}
            className="flex min-w-0 flex-1 justify-center px-2"
          >
            <div className="w-full max-w-[560px]">{search}</div>
          </Blur>
        ) : (
          <Blur
            inView={false}
            duration={REVEAL_MS}
            initialBlur={REVEAL_BLUR}
            delay={REVEAL.left}
            className="min-w-0 flex-1 truncate"
          >
            {title}
          </Blur>
        )}

        <Blur
          inView={false}
          duration={REVEAL_MS}
          initialBlur={REVEAL_BLUR}
          delay={REVEAL.actions}
          className="flex shrink-0 items-center gap-1"
        >
          {wide ? null : (
            <IconButton
              aria-label="Open search"
              aria-expanded={searchOpen}
              onClick={() => setSearchOpen((open) => !open)}
            >
              {searchOpen ? (
                <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <Search aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
              )}
            </IconButton>
          )}
          <Button
            variant="ghost"
            aria-label="⌘K — open command palette"
            onClick={onOpenPalette}
            className="hidden h-8 px-1.5 lg:inline-flex"
          >
            <Kbd>⌘K</Kbd>
          </Button>
          <PopoverRoot>
            <PopoverTrigger asChild>
              <Button variant="primary" className="h-8 px-2.5">
                <Plus aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
                Add
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-60">
              <p className="px-1 pb-1.5 text-xs text-ink-3">Bring resources in</p>
              <button
                type="button"
                onClick={onAddResource}
                className="flex w-full items-center rounded-control px-1.5 py-1.5 text-left text-sm text-ink transition-colors duration-[120ms] hover:bg-hover"
              >
                Add resource…
              </button>
              <button
                type="button"
                onClick={onImport}
                className="flex w-full items-center rounded-control px-1.5 py-1.5 text-left text-sm text-ink transition-colors duration-[120ms] hover:bg-hover"
              >
                Import bookmarks…
              </button>
              <button
                type="button"
                onClick={onNewCollection}
                className="flex w-full items-center rounded-control px-1.5 py-1.5 text-left text-sm text-ink transition-colors duration-[120ms] hover:bg-hover"
              >
                New collection…
              </button>
              <p className="mt-1 px-1.5 text-xs text-ink-3">
                Capture pages with the browser extension.
              </p>
            </PopoverContent>
          </PopoverRoot>
          <ThemeToggle />
        </Blur>
      </div>

      {!wide && searchOpen ? (
        <div className="border-t border-line bg-surface px-3 py-2">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">{search}</div>
            <IconButton aria-label="Close search" onClick={() => setSearchOpen(false)}>
              <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
            </IconButton>
          </div>
        </div>
      ) : null}
    </header>
  );
}
