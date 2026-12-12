/**
 * UI-005 / K1 — command palette. `cmdk` filters its item list (it is not a
 * search index; keyword retrieval is M7 / SEARCH-002). Every action mutates
 * Dexie and then invalidates TanStack queries post-commit, or navigates by
 * setting URL view state.
 *
 * The surface is the app's Animate UI dialog primitive (`surface="pop"`): it
 * enters from 0.96 and a 4px blur and leaves the same way, behind an
 * `AnimatePresence` gate, under a `prefers-reduced-motion` check. `cmdk` keeps
 * its own keyboard model (roving selection, type to filter), which is the
 * reason not to rebuild it on a menu primitive; it is now the content of the
 * dialog instead of its own `Command.Dialog`.
 */
import { Command } from "cmdk";
import {
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from "../../components/ui/animate/dialog.tsx";
import { useCollectionItems, useTagItems } from "./palette-items.ts";

export interface PaletteActions {
  goAll: () => void;
  goTrash: () => void;
  goInbox: () => void;
  goSettings: () => void;
  selectCollection: (id: string) => void;
  selectTag: (normalizedName: string) => void;
  newCollection: () => void;
  newTag: () => void;
  toggleTheme: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: PaletteActions;
}

const itemClass =
  "flex cursor-pointer items-center rounded-control px-2 py-1.5 text-sm text-ink " +
  "data-[selected=true]:bg-raised data-[selected=true]:text-ink";

const groupClass =
  "[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 " +
  "[&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium " +
  "[&_[cmdk-group-heading]]:tracking-[0.08em] [&_[cmdk-group-heading]]:text-ink-3 " +
  "[&_[cmdk-group-heading]]:uppercase";

export function CommandPalette({ open, onOpenChange, actions }: CommandPaletteProps) {
  const collections = useCollectionItems();
  const tags = useTagItems();

  const run = (fn: () => void) => () => {
    fn();
    onOpenChange(false);
  };

  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay className="z-[var(--z-palette)]" />
        <DialogContent
          surface="pop"
          className="deck-palette fixed max-sm:top-4 sm:top-[20%] left-1/2 z-[var(--z-palette)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 overflow-hidden rounded-dialog border border-line bg-surface shadow-dialog"
        >
          <DialogTitle className="sr-only">Command palette</DialogTitle>
          <Command label="Command palette">
            <Command.Input
              autoFocus
              placeholder="Type a command or navigate…"
              className="w-full border-b border-line bg-transparent px-4 py-3 text-sm text-ink outline-none placeholder:text-ink-3"
              aria-label="Command palette"
            />
            <Command.List
              className="max-h-72 overflow-auto overscroll-contain p-2"
              aria-label="Commands"
            >
              <Command.Empty className="px-2 py-3 text-sm text-ink-3">
                No matching commands.
              </Command.Empty>

              <Command.Group heading="Navigate" className={groupClass}>
                <Command.Item
                  value="Go to all resources"
                  onSelect={run(actions.goAll)}
                  className={itemClass}
                >
                  Go to all resources
                </Command.Item>
                <Command.Item
                  value="Go to trash"
                  onSelect={run(actions.goTrash)}
                  className={itemClass}
                >
                  Go to trash
                </Command.Item>
                <Command.Item
                  value="Open capture inbox"
                  onSelect={run(actions.goInbox)}
                  className={itemClass}
                >
                  Open capture inbox
                </Command.Item>
                <Command.Item
                  value="Open settings"
                  onSelect={run(actions.goSettings)}
                  className={itemClass}
                >
                  Open settings
                </Command.Item>
              </Command.Group>

              <Command.Group heading="Create" className={groupClass}>
                <Command.Item
                  value="New collection"
                  onSelect={run(actions.newCollection)}
                  className={itemClass}
                >
                  New collection
                </Command.Item>
                <Command.Item value="New tag" onSelect={run(actions.newTag)} className={itemClass}>
                  New tag
                </Command.Item>
                <Command.Item
                  value="Toggle theme"
                  onSelect={run(actions.toggleTheme)}
                  className={itemClass}
                >
                  Toggle theme
                </Command.Item>
              </Command.Group>

              {collections.length > 0 ? (
                <Command.Group heading="Collections" className={groupClass}>
                  {collections.map((collection) => (
                    <Command.Item
                      key={collection.id}
                      value={`collection ${collection.name}`}
                      onSelect={run(() => actions.selectCollection(collection.id))}
                      className={itemClass}
                    >
                      {collection.name}
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}

              {tags.length > 0 ? (
                <Command.Group heading="Tags" className={groupClass}>
                  {tags.map((tag) => (
                    <Command.Item
                      key={tag.normalizedName}
                      value={`tag ${tag.name}`}
                      onSelect={run(() => actions.selectTag(tag.normalizedName))}
                      className={itemClass}
                    >
                      {tag.name}
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}
            </Command.List>
          </Command>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  );
}
