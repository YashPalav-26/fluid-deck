/**
 * UI-002 - one resource card.
 *
 * Text-only rendering for all third-party fields (Security §4); the only
 * external link is the resource URL itself, http(s)-only by repository
 * validation.
 *
 * EXT-003: the media slot always exists (16:10), so a missing, unsafe, or
 * failed thumbnail swaps to the deterministic cover instead of collapsing the
 * card or showing a broken-image glyph.
 */
import { memo, useState } from "react";
import { Trash2, Undo2 } from "lucide-react";
import { httpUrlSchema, type Resource } from "@fluid-deck/core";
import { cn } from "@fluid-deck/ui";
import { Badge } from "../../components/ui/Badge.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { coverStyle, monogramFor, safeImageUrl } from "./cover.ts";

interface ResourceCardProps {
  resource: Resource;
  trashed?: boolean;
  selected?: boolean;
  /** True while any card is selected: checkboxes stay put, nothing flickers. */
  selectionActive?: boolean;
  onSelectChange?: (id: string, next: boolean) => void;
  onTrash?: (id: string) => void;
  onRestore?: (id: string) => void;
  onOpen?: (id: string) => void;
}

/** Runtime guard: only absolute http(s) thumbnails reach the DOM. */
function safeThumbnailUrl(raw: string): string | undefined {
  return raw && httpUrlSchema.safeParse(raw).success ? raw : undefined;
}

function formatDay(createdAt: number): string {
  if (!createdAt) return "";
  return new Date(createdAt).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export const ResourceCard = memo(function ResourceCard({
  resource,
  trashed = false,
  selected = false,
  selectionActive = false,
  onSelectChange,
  onTrash,
  onRestore,
  onOpen,
}: ResourceCardProps) {
  const thumbnailUrl = safeThumbnailUrl(resource.thumbnailUrl);
  const faviconUrl = safeImageUrl(resource.faviconUrl);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = thumbnailUrl !== undefined && failedUrl !== thumbnailUrl;

  return (
    <article
      data-testid="resource-card"
      data-selected={selected ? "" : undefined}
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-card border bg-surface",
        "transition-colors duration-[120ms] ease-deck hover:border-line-strong",
        "dark:card-sheen",
        selected ? "border-accent/60" : "border-line",
      )}
    >
      <div
        data-testid="resource-thumbnail"
        className="relative aspect-[16/10] w-full overflow-hidden bg-raised"
      >
        {showImage ? (
          <img
            data-testid="resource-thumbnail-image"
            src={thumbnailUrl}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-[120ms] ease-deck group-hover:scale-[1.03]"
            onError={() => setFailedUrl(thumbnailUrl)}
          />
        ) : (
          <div
            data-testid="thumbnail-placeholder"
            aria-hidden="true"
            style={coverStyle(resource.domain)}
            className="flex h-full w-full items-center justify-center"
          >
            <span className="font-mono text-2xl leading-none font-medium opacity-70">
              {monogramFor(resource.domain)}
            </span>
          </div>
        )}

        {onSelectChange ? (
          <label
            className={cn(
              "absolute top-2 left-2 flex h-6 w-6 items-center justify-center rounded-[4px]",
              "bg-surface/95 shadow-popover transition-opacity duration-[120ms] ease-deck",
              "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 has-[:checked]:opacity-100",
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

        <div
          className={cn(
            "absolute right-1.5 bottom-1.5 flex items-center gap-0.5 rounded-control",
            "bg-surface/95 px-0.5 shadow-popover transition-opacity duration-[120ms] ease-deck",
            "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
          )}
        >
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
              onClick={() => onTrash(resource.id)}
            >
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
            </IconButton>
          ) : null}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <div className="flex items-center gap-1.5">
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
          ) : (
            <span
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 rounded-[2px] bg-raised ring-1 ring-line"
            />
          )}
          <span className="truncate font-mono text-xs text-ink-3">{resource.domain}</span>
          <Badge className="ml-auto shrink-0">{resource.type}</Badge>
        </div>

        <h2 className="line-clamp-2 text-sm leading-snug font-medium text-ink">
          <a
            href={resource.url}
            target="_blank"
            rel="noreferrer noopener"
            className="hover:underline"
            onClick={() => onOpen?.(resource.id)}
          >
            {resource.title}
          </a>
        </h2>

        {resource.description ? (
          <p className="hidden text-xs leading-relaxed text-ink-2 lg:line-clamp-2">
            {resource.description}
          </p>
        ) : null}

        <p className="tnum mt-auto text-xs text-ink-3">{formatDay(resource.createdAt)}</p>
      </div>
    </article>
  );
});
