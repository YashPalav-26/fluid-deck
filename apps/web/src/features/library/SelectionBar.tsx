/**
 * Selection bar — appears only while something is selected, floats at the
 * bottom of the viewport, and never covers content permanently.
 *
 * Move and tag use the existing relationship repositories (`addResourceToCollection`,
 * `addTagToResource`) through their hooks: bulk here means "repeat the same
 * committed operation", not a second, weaker path.
 */
import { Download, FolderPlus, Tag as TagIcon, Trash2, X } from "lucide-react";
import type { Collection, Tag } from "@fluid-deck/core";
import { Button } from "../../components/ui/Button.tsx";
import { PopoverContent, PopoverRoot, PopoverTrigger } from "../../components/ui/Popover.tsx";

interface SelectionBarProps {
  count: number;
  collections: Collection[];
  tags: Tag[];
  onClear: () => void;
  onExport: () => void;
  onTrash: () => void;
  onMove: (collectionId: string) => void;
  onTag: (tagId: string) => void;
}

function MenuList({ children }: { children: React.ReactNode }) {
  return <div className="max-h-64 overflow-y-auto">{children}</div>;
}

export function SelectionBar({
  count,
  collections,
  tags,
  onClear,
  onExport,
  onTrash,
  onMove,
  onTag,
}: SelectionBarProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3">
      <div
        role="group"
        aria-label="Selected resources"
        className="pointer-events-auto flex items-center gap-1 rounded-full border border-line-strong bg-raised py-1.5 pr-1.5 pl-4 shadow-popover"
      >
        <p role="status" aria-live="polite" className="tnum mr-1 text-sm text-ink">
          {count} resource{count === 1 ? "" : "s"} selected
        </p>

        <PopoverRoot>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" className="rounded-full">
              <FolderPlus aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
              Move
            </Button>
          </PopoverTrigger>
          <PopoverContent align="center" className="w-56">
            {collections.length === 0 ? (
              <p className="text-xs text-ink-3">No collections yet.</p>
            ) : (
              <MenuList>
                {collections.map((collection) => (
                  <button
                    key={collection.id}
                    type="button"
                    onClick={() => onMove(collection.id)}
                    className="flex w-full items-center rounded-control px-2 py-1.5 text-left text-sm text-ink hover:bg-hover"
                  >
                    {collection.name}
                  </button>
                ))}
              </MenuList>
            )}
          </PopoverContent>
        </PopoverRoot>

        <PopoverRoot>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" className="rounded-full">
              <TagIcon aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
              Tag
            </Button>
          </PopoverTrigger>
          <PopoverContent align="center" className="w-56">
            {tags.length === 0 ? (
              <p className="text-xs text-ink-3">No tags yet.</p>
            ) : (
              <MenuList>
                {tags.map((tag) => (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => onTag(tag.id)}
                    className="flex w-full items-center justify-between rounded-control px-2 py-1.5 text-left text-sm text-ink hover:bg-hover"
                  >
                    {tag.name}
                    <span className="tnum text-xs text-ink-3">{tag.usageCount}</span>
                  </button>
                ))}
              </MenuList>
            )}
          </PopoverContent>
        </PopoverRoot>

        <Button variant="ghost" size="sm" className="rounded-full" onClick={onExport}>
          <Download aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
          Export selected…
        </Button>

        <Button
          variant="ghost"
          size="sm"
          className="rounded-full text-ink-2 hover:bg-danger-soft hover:text-danger"
          onClick={onTrash}
        >
          <Trash2 aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
          Trash
        </Button>

        <Button variant="ghost" size="sm" aria-label="Clear selection" onClick={onClear}>
          <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
        </Button>
      </div>
    </div>
  );
}
