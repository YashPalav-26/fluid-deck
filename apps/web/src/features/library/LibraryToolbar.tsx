/**
 * View switch — grid or list. A segmented control, because it is one choice
 * between two states and a dropdown would hide the alternative.
 *
 * The pressed background is a shared element, so the highlight travels between
 * the two buttons instead of switching off and on. `aria-pressed` stays the
 * source of truth for assistive tech.
 */
import { LayoutGrid, Rows3 } from "lucide-react";
import { LayoutGroup } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";
import type { ViewMode } from "../../contexts/shell.tsx";
import { SPRING_CONTROL } from "../../motion/presets.ts";

interface LibraryToolbarProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
}

export function LibraryToolbar({ viewMode, onViewModeChange }: LibraryToolbarProps) {
  const options: { mode: ViewMode; label: string; icon: typeof LayoutGrid }[] = [
    { mode: "grid", label: "Grid view", icon: LayoutGrid },
    { mode: "list", label: "List view", icon: Rows3 },
  ];

  return (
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
              "transition-colors duration-[120ms] ease-deck",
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
  );
}
