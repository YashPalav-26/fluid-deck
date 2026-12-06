/**
 * View switch — grid or list. A segmented control, because it is one choice
 * between two states and a dropdown would hide the alternative.
 */
import { LayoutGrid, Rows3 } from "lucide-react";
import { cn } from "@fluid-deck/ui";
import type { ViewMode } from "../../contexts/shell.tsx";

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
      {options.map(({ mode, label, icon: Icon }) => (
        <button
          key={mode}
          type="button"
          aria-label={label}
          aria-pressed={viewMode === mode}
          onClick={() => onViewModeChange(mode)}
          className={cn(
            "inline-flex h-7 w-7 items-center justify-center rounded-[4px]",
            "transition-colors duration-[120ms] ease-deck",
            viewMode === mode ? "bg-raised text-ink" : "text-ink-3 hover:bg-hover hover:text-ink",
          )}
        >
          <Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      ))}
    </div>
  );
}
