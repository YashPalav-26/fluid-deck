/**
 * List row — the same resource as `ResourceCard`, 52px tall. Columns line up
 * across rows (thumb, title, domain, type, actions) so the list scans vertically
 * instead of reading as stacked cards.
 *
 * Phase 2: rows join the same cascade as the grid (one variant, one delay rule)
 * and carry `layout="position"` so filtering slides the survivors instead of
 * redrawing the list from the top.
 */
import { memo } from "react";
import { Trash2, Undo2 } from "lucide-react";
import * as m from "motion/react-m";
import type { Resource } from "@fluid-deck/core";
import { cn } from "@fluid-deck/ui";
import { Badge } from "../../components/ui/Badge.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { cascadeItem } from "../../motion/presets.ts";
import { safeImageUrl } from "./cover.ts";

interface ResourceRowProps {
  resource: Resource;
  /** Position in the window; feeds the cascade delay. */
  index?: number;
  trashed?: boolean;
  selected?: boolean;
  selectionActive?: boolean;
  onSelectChange?: (id: string, next: boolean) => void;
  onTrash?: (id: string) => void;
  onRestore?: (id: string) => void;
  onOpen?: (id: string) => void;
}

export const ResourceRow = memo(function ResourceRow({
  resource,
  index = 0,
  trashed = false,
  selected = false,
  selectionActive = false,
  onSelectChange,
  onTrash,
  onRestore,
  onOpen,
}: ResourceRowProps) {
  const thumbnailUrl = safeImageUrl(resource.thumbnailUrl);
  const faviconUrl = safeImageUrl(resource.faviconUrl);

  return (
    <m.li
      data-testid="resource-card"
      data-selected={selected ? "" : undefined}
      variants={cascadeItem}
      custom={index}
      layout="position"
      className={cn(
        "group flex h-13 items-center gap-3 rounded-control px-2",
        "transition-colors duration-[120ms] ease-deck hover:bg-hover",
        selected && "bg-selected",
      )}
    >
      {onSelectChange ? (
        <label
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center",
            "opacity-0 transition-opacity duration-[120ms] group-hover:opacity-100 group-focus-within:opacity-100 has-[:checked]:opacity-100",
            selectionActive && "opacity-100",
          )}
        >
          <input
            type="checkbox"
            aria-label={`Select ${resource.title}`}
            checked={selected}
            onChange={(event) => onSelectChange(resource.id, event.target.checked)}
            className="h-3.5 w-3.5 accent-[var(--accent)]"
          />
        </label>
      ) : null}

      <span className="h-10 w-16 shrink-0 overflow-hidden rounded-[4px] bg-raised">
        {thumbnailUrl ? (
          <img
            src={thumbnailUrl}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        ) : (
          <span
            data-testid="thumbnail-placeholder"
            aria-hidden="true"
            className="block h-full w-full bg-hover"
          />
        )}
      </span>

      <span className="flex min-w-0 flex-1 items-center gap-2">
        {faviconUrl ? (
          <img
            src={faviconUrl}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-3.5 w-3.5 shrink-0 rounded-[2px]"
            onError={(event) => {
              event.currentTarget.style.display = "none";
            }}
          />
        ) : null}
        <a
          href={resource.url}
          target="_blank"
          rel="noreferrer noopener"
          onClick={() => onOpen?.(resource.id)}
          className="truncate text-sm font-medium text-ink hover:underline"
        >
          {resource.title}
        </a>
      </span>

      <span className="hidden w-40 shrink-0 truncate font-mono text-xs text-ink-3 md:block">
        {resource.domain}
      </span>
      <Badge className="hidden shrink-0 sm:inline-flex">{resource.type}</Badge>

      <span className="flex w-16 shrink-0 justify-end">
        {trashed && onRestore ? (
          <IconButton
            aria-label={`Restore ${resource.title}`}
            onClick={() => onRestore(resource.id)}
          >
            <Undo2 aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
          </IconButton>
        ) : null}
        {!trashed && onTrash ? (
          <IconButton
            aria-label={`Move ${resource.title} to trash`}
            tone="danger"
            className="opacity-0 transition-opacity duration-[120ms] ease-deck group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100"
            onClick={() => onTrash(resource.id)}
          >
            <Trash2 aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
          </IconButton>
        ) : null}
      </span>
    </m.li>
  );
});
