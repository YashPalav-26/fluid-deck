/**
 * Sidebar navigation. Order is deliberate: the library itself first, then what
 * needs filing (inbox, collections, tags), then the two destinations that are
 * not part of the library at all, pinned to the bottom.
 *
 * The parts are Animate UI's sidebar (`ui/animate/sidebar.tsx`): header,
 * scrolling content, groups, menu items and footer. The drawer closes itself
 * after a navigation; the docked rail never does.
 */
import { Archive, Inbox, Layers, Settings, Trash2 } from "lucide-react";
import type { RouteState } from "../hooks/useViewState.ts";
import { CollectionsPanel } from "../features/collections/CollectionsPanel.tsx";
import { TagsPanel } from "../features/tags/TagsPanel.tsx";
import { useInboxCount, useTrashCounts } from "../hooks/queries.ts";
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

/**
 * The rail reveals once, on mount: brand, then the three fixed rows, then the
 * two panels, then the footer, 25ms apart and sharp by 300ms. Milliseconds,
 * as the Animate UI primitive takes them.
 *
 * The blur never lands on the sticky `<aside>` itself (`ui/animate/sidebar.tsx`),
 * only on these inner blocks: a `filter` there would take the sticky rail out of
 * its containing block and trap the rows' popovers in a new stacking context.
 */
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
}

export function Sidebar({
  route,
  updateView,
  goAll,
  goTrash,
  goInbox,
  goSettings,
  goCollections,
}: SidebarProps) {
  const { collapsed, setDrawerOpen } = useShell();
  const inboxCount = useInboxCount();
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
