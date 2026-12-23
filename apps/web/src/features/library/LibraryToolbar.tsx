/** Grid/list switch; the pressed background is a shared element and aria-pressed stays the source of truth. */
import { BookmarkPlus, LayoutGrid, Rows3 } from "lucide-react";
import { LayoutGroup } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";
import type { ViewMode } from "../../contexts/shell.tsx";
import { SPRING_CONTROL } from "../../motion/presets.ts";

interface LibraryToolbarProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  onSaveView?: () => void;
  canSaveView?: boolean;
}

export function LibraryToolbar({
  viewMode,
  onViewModeChange,
  onSaveView,
  canSaveView = false,
}: LibraryToolbarProps) {
  const options: { mode: ViewMode; label: string; icon: typeof LayoutGrid }[] = [
    { mode: "grid", label: "Grid view", icon: LayoutGrid },
    { mode: "list", label: "List view", icon: Rows3 },
  ];

  return (
    <span className="inline-flex items-center gap-1.5">
      <div
        role="group"
        aria-label="Layout"
        className="inline-flex items-center gap-0.5 rounded-control border border-line-strong p-0.5"
      >
        <LayoutGroup id="view-mode">
          {options.map(({ mode, label, icon: Icon }) => (
            <button
              key={mode}
              type="button"
              aria-label={label}
              aria-pressed={viewMode === mode}
              onClick={() => onViewModeChange(mode)}
              className={cn(
                "relative inline-flex h-7 w-7 items-center justify-center rounded-[4px]",
                // Vertical-only 44px target: the two 28px buttons sit flush, so a
                // wider one would let a click near the Grid edge press List.
                "before:absolute before:inset-x-0 before:-inset-y-2 before:content-['']",
                "transition-[color,background-color,scale] duration-[120ms] ease-deck",
                "active:scale-[0.985]",
                viewMode === mode ? "text-ink" : "text-ink-3 hover:bg-hover hover:text-ink",
              )}
            >
              {viewMode === mode ? (
                <m.span
                  aria-hidden="true"
                  layoutId="view-mode-indicator"
                  transition={SPRING_CONTROL}
                  className="absolute inset-0 rounded-[4px] bg-raised"
                />
              ) : null}
              <Icon aria-hidden="true" className="relative h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          ))}
        </LayoutGroup>
      </div>
      {canSaveView && onSaveView ? (
        <button
          type="button"
          onClick={onSaveView}
          className="inline-flex h-8 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-2.5 text-xs text-ink-2 transition-colors duration-[120ms] ease-deck hover:bg-hover hover:text-ink"
        >
          <BookmarkPlus aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
          Save view
        </button>
      ) : null}
    </span>
  );
}
