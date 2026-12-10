/**
 * Collection card — a 4:3 mosaic of the newest member thumbnails, over the
 * deterministic gradient tiles used by resource covers. The mosaic is derived
 * at render time from the join table; collections store no cover of their own.
 *
 * Tiles go through the shared `Thumbnail`, so a captured screenshot, a live
 * `og:image` and a dead remote URL behave exactly as they do in the library,
 * including the failed-source cache that keeps a broken URL from being asked
 * for again.
 */
import { MoreHorizontal } from "lucide-react";
import type { CollectionSummary } from "../../services/library.ts";
import { coverStyle, monogramFor } from "../library/cover.ts";
import { Thumbnail } from "../library/Thumbnail.tsx";
import { PopoverContent, PopoverRoot, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { CreationParticles } from "../../components/ui/animate/creation-particles.tsx";

interface CollectionCardProps {
  summary: CollectionSummary;
  onOpen: () => void;
  onRename: () => void;
  onDelete: () => void;
}

export function CollectionCard({ summary, onOpen, onRename, onDelete }: CollectionCardProps) {
  const { collection, count, childCount, covers } = summary;
  const tiles = Array.from({ length: 4 }, (_, index) => covers[index]);

  return (
    <article className="group relative overflow-hidden rounded-card border border-line bg-surface transition-colors duration-[120ms] ease-deck hover:border-line-strong dark:card-sheen">
      <CreationParticles id={collection.id} kind="collection" sideOffset={-24} />
      <div className="grid aspect-[4/3] grid-cols-2 grid-rows-2 gap-px bg-line">
        {tiles.map((cover, index) =>
          cover ? (
            <Thumbnail
              key={index}
              layout="tile"
              thumbnail={cover.thumbnail}
              thumbnailUrl={cover.thumbnailUrl}
              domain={cover.domain}
              title={cover.title}
              faviconUrl={cover.faviconUrl}
            />
          ) : (
            <div
              key={index}
              aria-hidden="true"
              style={coverStyle(`${collection.name}-${index}`)}
              className="flex h-full w-full items-center justify-center"
            >
              {index === 0 ? (
                <span className="font-mono text-xl font-medium opacity-70">
                  {monogramFor(collection.name)}
                </span>
              ) : null}
            </div>
          ),
        )}
      </div>

      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open collection ${collection.name}`}
        className="absolute inset-0 z-0 rounded-card"
      />

      <div className="pointer-events-none relative flex items-start gap-2 p-3">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-medium text-ink">{collection.name}</h3>
          <p className="tnum mt-0.5 text-xs text-ink-3">
            {count} item{count === 1 ? "" : "s"}
            {childCount > 0 ? ` · ${childCount} subcollection${childCount === 1 ? "" : "s"}` : ""}
          </p>
        </div>

        <PopoverRoot>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`Actions for ${collection.name}`}
              className="pointer-events-auto z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink-3 opacity-0 transition-opacity duration-[120ms] group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-hover hover:text-ink"
            >
              <MoreHorizontal aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-44 p-1">
            <button
              type="button"
              onClick={onOpen}
              className="w-full rounded-control px-2 py-1.5 text-left text-sm text-ink hover:bg-hover"
            >
              Open
            </button>
            <button
              type="button"
              onClick={onRename}
              className="w-full rounded-control px-2 py-1.5 text-left text-sm text-ink hover:bg-hover"
            >
              Rename
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="w-full rounded-control px-2 py-1.5 text-left text-sm text-ink-2 hover:bg-danger-soft hover:text-danger"
            >
              Delete
            </button>
          </PopoverContent>
        </PopoverRoot>
      </div>
    </article>
  );
}
