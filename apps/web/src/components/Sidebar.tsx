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
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
} from "./ui/animate/sidebar.tsx";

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
        <Brand compact={collapsed} />
      </SidebarHeader>

      <SidebarContent>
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

        {/* The tree and the tag cloud only exist in the expanded sidebar: a 56px
            rail has no room for names, and hiding them beats truncating them. */}
        <SidebarGroup label="Collections" className={collapsed ? "hidden" : "min-h-0"}>
          <CollectionsPanel
            activeId={view.collection ?? null}
            onSelect={(id) => {
              updateView({ collection: id ?? undefined }, { trash: false });
              closeAfter();
            }}
          />
        </SidebarGroup>

        <SidebarGroup label="Tags" className={collapsed ? "hidden" : "min-h-0"}>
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
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="border-t border-line">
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
      </SidebarFooter>
    </nav>
  );
}
