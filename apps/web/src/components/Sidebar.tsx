/** Sidebar navigation: library first, then filing surfaces, then non-library destinations pinned at the bottom. */
import { Archive, Inbox, Layers, Settings, Trash2 } from "lucide-react";
import type { ViewState } from "@fluid-deck/core";
import type { RouteState } from "../hooks/useViewState.ts";
import { CollectionsPanel } from "../features/collections/CollectionsPanel.tsx";
import { TagsPanel } from "../features/tags/TagsPanel.tsx";
import { SavedViewsPanel } from "../features/saved-views/SavedViewsPanel.tsx";
import { useInboxCount, useSavedSearches, useTrashCounts } from "../hooks/queries.ts";
import { useShell } from "../contexts/shell.tsx";
import { Brand } from "./Brand.tsx";
import { NavItem } from "./NavItem.tsx";
import { Blur } from "./ui/animate/blur.tsx";
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
} from "./ui/animate/sidebar.tsx";

/** Reveals inner blocks 25ms apart; never blur the sticky aside itself or it unpins and traps popovers. */
const REVEAL = { brand: 0, nav: 25, panels: 50, footer: 75 } as const;
const REVEAL_MS = 0.28;
const REVEAL_BLUR = 8;

interface SidebarProps {
  route: RouteState;
  updateView: (patch: Partial<RouteState["view"]>, options?: { trash?: boolean }) => void;
  goAll: () => void;
  goTrash: () => void;
  goInbox: () => void;
  goSettings: () => void;
  goCollections: () => void;
  onApplySavedView?: (view: ViewState) => void;
}

export function Sidebar({
  route,
  updateView,
  goAll,
  goTrash,
  goInbox,
  goSettings,
  goCollections,
  onApplySavedView,
}: SidebarProps) {
  const { collapsed, setDrawerOpen } = useShell();
  const inboxCount = useInboxCount();
  const savedViews = useSavedSearches();
  // The badge is the size of the trash, so it has to follow every delete.
  const trashCounts = useTrashCounts();
  const { view, trash, page } = route;

  const closeAfter = () => {
    // Only the overlay drawer closes on navigation; the docked rail stays.
    if (window.matchMedia?.("(max-width: 767px)").matches) {
      setDrawerOpen(false);
    }
  };

  const atLibraryRoot = !trash && page === null && !view.collection && view.tags.length === 0;

  return (
    <nav aria-label="Library" className="flex h-full min-h-0 flex-col">
      <SidebarHeader className={collapsed ? "px-2 pt-3" : "px-3 pt-3"}>
        <Blur inView={false} duration={REVEAL_MS} initialBlur={REVEAL_BLUR} delay={REVEAL.brand}>
          <Brand compact={collapsed} />
        </Blur>
      </SidebarHeader>

      <SidebarContent>
        <Blur inView={false} duration={REVEAL_MS} initialBlur={REVEAL_BLUR} delay={REVEAL.nav}>
          <SidebarMenu>
            <NavItem
              label="All resources"
              icon={Archive}
              active={atLibraryRoot}
              collapsed={collapsed}
              onClick={() => {
                goAll();
                closeAfter();
              }}
            />
            <NavItem
              label="Capture inbox"
              icon={Inbox}
              active={page === "inbox"}
              count={inboxCount.data}
              collapsed={collapsed}
              onClick={() => {
                goInbox();
                closeAfter();
              }}
            />
            <NavItem
              label="Collections"
              icon={Layers}
              active={page === "collections"}
              collapsed={collapsed}
              onClick={() => {
                goCollections();
                closeAfter();
              }}
            />
          </SidebarMenu>
        </Blur>

        {/* The tree and the tag cloud only exist in the expanded sidebar: a 56px
            rail has no room for names, and hiding them beats truncating them. */}
        {/* The blur sits inside the group, not on it: the group's own `hidden`
            (collapsed rail) and `min-h-0` (scroll chain) must stay untouched. */}
        <SidebarGroup label="Collections" className={collapsed ? "hidden" : "min-h-0"}>
          <Blur inView={false} duration={REVEAL_MS} initialBlur={REVEAL_BLUR} delay={REVEAL.panels}>
            <CollectionsPanel
              activeId={view.collection ?? null}
              onSelect={(id) => {
                updateView({ collection: id ?? undefined }, { trash: false });
                closeAfter();
              }}
            />
          </Blur>
        </SidebarGroup>

        <SidebarGroup label="Tags" className={collapsed ? "hidden" : "min-h-0"}>
          <Blur inView={false} duration={REVEAL_MS} initialBlur={REVEAL_BLUR} delay={REVEAL.panels}>
            <TagsPanel
              activeNames={view.tags}
              onToggle={(normalizedName) => {
                updateView(
                  {
                    tags: view.tags.includes(normalizedName)
                      ? view.tags.filter((name) => name !== normalizedName)
                      : [...view.tags, normalizedName],
                  },
                  { trash: false },
                );
                closeAfter();
              }}
            />
          </Blur>
        </SidebarGroup>

        {(savedViews.data?.length ?? 0) > 0 ? (
          <SidebarGroup label="Saved views" className={collapsed ? "hidden" : "min-h-0"}>
            <Blur
              inView={false}
              duration={REVEAL_MS}
              initialBlur={REVEAL_BLUR}
              delay={REVEAL.panels}
            >
              <SavedViewsPanel
                activeView={!trash && page === null ? view : null}
                onApply={(next) => {
                  if (onApplySavedView) onApplySavedView(next);
                  else updateView(next, { trash: false });
                  closeAfter();
                }}
              />
            </Blur>
          </SidebarGroup>
        ) : null}
      </SidebarContent>

      <SidebarFooter className="border-t border-line">
        <Blur inView={false} duration={REVEAL_MS} initialBlur={REVEAL_BLUR} delay={REVEAL.footer}>
          <SidebarMenu>
            <NavItem
              label="Trash"
              icon={Trash2}
              active={trash}
              count={trashCounts.data?.totalTrashCount}
              collapsed={collapsed}
              onClick={() => {
                goTrash();
                closeAfter();
              }}
            />
            <NavItem
              label="Settings"
              icon={Settings}
              active={page === "settings"}
              collapsed={collapsed}
              onClick={() => {
                goSettings();
                closeAfter();
              }}
            />
          </SidebarMenu>
          <p className={collapsed ? "sr-only" : "px-2.5 pt-1 text-xs text-ink-3"}>
            Stored in this browser
          </p>
        </Blur>
      </SidebarFooter>
    </nav>
  );
}
