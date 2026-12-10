/**
 * Selection bar — appears only while something is selected, floats at the
 * bottom of the viewport, and never covers content permanently.
 *
 * Move opens the shared `CollectionPicker`, the same component the cards, the
 * rows and the inbox use, so a bulk move and a single move write through one
 * path. Tag keeps using `addTagToResource` through its hook: bulk here means
 * "repeat the same committed operation", not a second, weaker one.
 *
 * Phase 2: the bar springs up with a slight overshoot and the count rolls. The
 * accessible text stays `"2 resources selected"` in one paragraph — the number
 * is the only animated part, so a screen reader still reads a plain sentence.
 */
import { useState } from "react";
import { Download, FolderPlus, Tag as TagIcon, Trash2, X } from "lucide-react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import type { Tag } from "@fluid-deck/core";
import { Button } from "../../components/ui/Button.tsx";
import { PopoverContent, PopoverRoot, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { SPRING_CONTROL } from "../../motion/presets.ts";
import { CollectionPicker } from "../collections/CollectionPicker.tsx";

interface SelectionBarProps {
  /** Kept mounted so the bar can play its exit, not just appear. */
  open: boolean;
  count: number;
  /** The selected resources; the picker files exactly these. */
  resourceIds: readonly string[];
  tags: Tag[];
  onClear: () => void;
  /** Omitted on surfaces without an export dialog (the inbox). */
  onExport?: () => void;
  onTrash: () => void;
  onTag: (tagId: string) => void;
}

function MenuList({ children }: { children: React.ReactNode }) {
  return <div className="max-h-64 overflow-y-auto">{children}</div>;
}

export function SelectionBar({
  open,
  count,
  resourceIds,
  tags,
  onClear,
  onExport,
  onTrash,
  onTag,
}: SelectionBarProps) {
  const [moveOpen, setMoveOpen] = useState(false);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3">
      <AnimatePresence>
        {open ? (
          <m.div
            role="group"
            aria-label="Selected resources"
            initial={{ opacity: 0, y: 40, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.97 }}
            transition={SPRING_CONTROL}
            className="pointer-events-auto flex items-center gap-1 rounded-full border border-line-strong bg-raised py-1.5 pr-1.5 pl-4 shadow-popover"
          >
            <p
              role="status"
              aria-live="polite"
              className="tnum mr-1 flex items-center text-sm text-ink"
            >
              <span className="relative inline-block overflow-hidden">
                <AnimatePresence mode="popLayout" initial={false}>
                  <m.span
                    key={count}
                    initial={{ y: 10, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: -10, opacity: 0 }}
                    transition={SPRING_CONTROL}
                    className="inline-block"
                  >
                    {count}
                  </m.span>
                </AnimatePresence>
              </span>
              <span> resource{count === 1 ? "" : "s"} selected</span>
            </p>

            <PopoverRoot open={moveOpen} onOpenChange={setMoveOpen}>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" className="rounded-full">
                  <FolderPlus aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
                  <span className="max-sm:sr-only">Move to collection</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="center" className="w-64">
                <CollectionPicker resourceIds={resourceIds} onDone={() => setMoveOpen(false)} />
              </PopoverContent>
            </PopoverRoot>

            <PopoverRoot>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" className="rounded-full">
                  <TagIcon aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
                  <span className="max-sm:sr-only">Tag</span>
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

            {onExport ? (
              <Button variant="ghost" size="sm" className="rounded-full" onClick={onExport}>
                <Download aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
                <span className="max-sm:sr-only">Export selected…</span>
              </Button>
            ) : null}

            <Button
              variant="ghost"
              size="sm"
              className="rounded-full text-ink-2 hover:bg-danger-soft hover:text-danger"
              onClick={onTrash}
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
              <span className="max-sm:sr-only">Trash</span>
            </Button>

            <Button variant="ghost" size="sm" aria-label="Clear selection" onClick={onClear}>
              <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
            </Button>
          </m.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
