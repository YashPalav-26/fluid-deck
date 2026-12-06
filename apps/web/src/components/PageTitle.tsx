/**
 * PageTitle — the header's title line. A collection or tag filter turns the
 * title into a breadcrumb back to the library, so the current scope is always
 * readable without opening a menu.
 */
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

interface PageTitleProps {
  label: string;
  parents?: { label: string; onClick: () => void }[];
  meta?: ReactNode;
}

export function PageTitle({ label, parents = [], meta }: PageTitleProps) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {parents.map((parent) => (
        <span key={parent.label} className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={parent.onClick}
            className="truncate text-sm text-ink-3 transition-colors duration-[120ms] hover:text-ink"
          >
            {parent.label}
          </button>
          <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-ink-3" />
        </span>
      ))}
      {/* Not a heading on purpose: each surface owns its own h2, and a second
          "Settings"/"Capture inbox" heading here would split the document
          outline and duplicate the accessible name. */}
      <p className="truncate text-sm font-medium tracking-[-0.01em] text-ink">{label}</p>
      {meta ? <span className="tnum shrink-0 text-xs text-ink-3">{meta}</span> : null}
    </div>
  );
}
