/**
 * Sidebar navigation. Order is deliberate: the library itself first, then what
 * needs filing (inbox, collections, tags), then the two destinations that are
 * not part of the library at all, pinned to the bottom.
 *
 * The drawer closes itself after a navigation; the desktop rail never does.
 */
import { Archive, Inbox, Layers, Settings, Trash2 } from "lucide-react";
import type { RouteState } from "../hooks/useViewState.ts";
import { CollectionsPanel } from "../features/collections/CollectionsPanel.tsx";
import { TagsPanel } from "../features/tags/TagsPanel.tsx";
import { useInboxCount, useTrashCounts } from "../hooks/queries.ts";
import { useShell } from "../contexts/shell.tsx";
import { Brand } from "./Brand.tsx";
import { NavItem } from "./NavItem.tsx";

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
    <nav
      aria-label="Library"
      className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto px-2 py-3"
    >
      <div className={collapsed ? "px-0 pt-1" : "px-1 pt-1"}>
        <Brand compact={collapsed} />
      </div>

      <div className="space-y-0.5">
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
      </div>

      {/* The tree and the tag cloud only exist in the expanded sidebar: a 56px
          rail has no room for names, and hiding them beats truncating them. */}
      <section aria-label="Collections" className={collapsed ? "hidden" : "min-h-0"}>
        <CollectionsPanel
          activeId={view.collection ?? null}
          onSelect={(id) => {
            updateView({ collection: id ?? undefined }, { trash: false });
            closeAfter();
          }}
        />
      </section>

      <section aria-label="Tags" className={collapsed ? "hidden" : "min-h-0"}>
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
      </section>

      <div className="mt-auto space-y-0.5 border-t border-line pt-2">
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
        <p className={collapsed ? "sr-only" : "px-2.5 pt-1 text-xs text-ink-3"}>
          Stored in this browser
        </p>
      </div>
    </nav>
  );
}
