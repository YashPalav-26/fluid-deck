/**
 * List row — the same resource as `ResourceCard`, 52px tall. Columns line up
 * across rows (thumb, title, domain, type, actions) so the list scans vertically
 * instead of reading as stacked cards.
 *
 * Phase 2: rows join the same cascade as the grid (one variant, one delay rule)
 * and carry `layout="position"` so filtering slides the survivors instead of
 * redrawing the list from the top. The row's contents also reveal through
 * Animate UI's `Blur`; the `li` itself stays the motion element, so a row never
 * becomes a `li` inside a `li`.
 */
import { memo } from "react";
import { BookOpen, Trash2, Undo2 } from "lucide-react";
import * as m from "motion/react-m";
import type { Resource } from "@fluid-deck/core";
import { cn } from "@fluid-deck/ui";
import { Badge } from "../../components/ui/Badge.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { cascadeItem } from "../../motion/presets.ts";
import { Blur, blurStaggerDelay } from "../../components/ui/animate/blur.tsx";
import { safeImageUrl } from "./cover.ts";
import { Thumbnail } from "./Thumbnail.tsx";
import { CollectionPopover } from "./CollectionPopover.tsx";
import { CreationParticles } from "../../components/ui/animate/creation-particles.tsx";

interface ResourceRowProps {
  resource: Resource;
  /** Position in the window; feeds the cascade and the blur delay. */
  index?: number;
  /** Off for a live search result set, which remounts on every keystroke. */
  reveal?: boolean;
  trashed?: boolean;
  selected?: boolean;
  selectionActive?: boolean;
  onSelectChange?: (id: string, next: boolean) => void;
  onTrash?: (id: string) => void;
  onRestore?: (id: string) => void;
  onOpen?: (id: string) => void;
  onRead?: (id: string) => void;
  snippet?: string;
}

export const ResourceRow = memo(function ResourceRow({
  resource,
  index = 0,
  reveal = true,
  trashed = false,
  selected = false,
  selectionActive = false,
  onSelectChange,
  onTrash,
  onRestore,
  onOpen,
  onRead,
  snippet,
}: ResourceRowProps) {
  const faviconUrl = safeImageUrl(resource.faviconUrl);

  return (
    <m.li
      data-testid="resource-card"
      data-resource-id={resource.id}
      data-selected={selected ? "" : undefined}
      variants={cascadeItem}
      custom={index}
      layout="position"
      className={cn(
        "group relative flex h-13 items-center gap-3 rounded-control px-2",
        "transition-colors duration-[120ms] ease-deck hover:bg-hover",
        selected && "bg-selected",
      )}
    >
      <CreationParticles id={resource.id} kind="resource" side="left" sideOffset={-24} />
      <Blur
        inView={reveal}
        initialBlur={7}
        delay={blurStaggerDelay(index)}
        className="flex h-full w-full items-center gap-3"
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

        <Thumbnail
          layout="compact"
          thumbnail={resource.thumbnail}
          thumbnailUrl={resource.thumbnailUrl}
          domain={resource.domain}
          title={resource.title}
          faviconUrl={resource.faviconUrl}
        />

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
            title={snippet ?? undefined}
            className="truncate text-sm font-medium text-ink hover:underline"
          >
            {resource.title}
          </a>
        </span>

        <span className="hidden w-40 shrink-0 truncate font-mono text-xs text-ink-3 md:block">
          {resource.domain}
        </span>
        <Badge className="hidden shrink-0 sm:inline-flex">{resource.type}</Badge>

        <span className="flex w-24 shrink-0 justify-end gap-0.5">
          {!trashed ? <CollectionPopover resourceId={resource.id} title={resource.title} /> : null}
          {!trashed && onRead ? (
            <IconButton aria-label={`Read ${resource.title}`} onClick={() => onRead(resource.id)}>
              <BookOpen aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
            </IconButton>
          ) : null}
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
      </Blur>
    </m.li>
  );
});
