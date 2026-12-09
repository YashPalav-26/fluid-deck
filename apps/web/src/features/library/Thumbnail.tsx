/**
 * UI-009 — one thumbnail frame, used by the card, the list row, the inbox and
 * the collection mosaic.
 *
 * Exactly two states, ever: a real page image, or the deterministic domain cover
 * from `cover.ts`. Nothing in between — no broken-image glyph, no empty grey
 * rectangle, no stretched frame.
 *
 * Precedence is captured → remote → cover:
 * - `thumbnail` is our own 640×400 viewport capture, correct by construction;
 * - `thumbnailUrl` is the page's own `og:image`, which may 403, 404 or be a logo;
 * - the cover is painted underneath in every case, so a slow or failed request
 *   never leaves an empty box.
 *
 * The cover is a typographic lockup — the site's favicon, name, and monospace
 * domain — not a single letter, so a library of unillustrated links still says
 * where each one goes. Tiny frames get the short brand label or nothing at all.
 *
 * A failed source is remembered in a bounded, session-wide cache so a known-bad
 * URL is not requested again on every remount (scroll, filter, navigation).
 */
import { useMemo, useState } from "react";
import { isThumbnailDataUrl } from "@fluid-deck/core";
import { cn } from "@fluid-deck/ui";
import { brandLabelFor, coverStyle, safeImageUrl, siteNameFor } from "./cover.ts";

/** Bounded so a long session cannot accumulate every URL it has seen. */
const failedSources = new Set<string>();
const FAILED_CACHE_LIMIT = 500;

function rememberFailure(source: string): void {
  if (failedSources.size >= FAILED_CACHE_LIMIT) failedSources.clear();
  failedSources.add(source);
}

/**
 * `fill` covers the parent box (card), `compact` is the 64×40 row thumbnail,
 * `tile` is one cell of the 2×2 collection mosaic.
 */
export type ThumbnailLayout = "fill" | "compact" | "tile";

interface ThumbnailProps {
  /** Captured page thumbnail (base64 data URL, already budget-checked on write). */
  thumbnail?: string;
  /** Remote `og:image`. */
  thumbnailUrl?: string;
  domain: string;
  /** Page title; the fallback lockup names the site with it. */
  title?: string;
  /** The site's own icon, drawn on the fallback instead of a coloured square. */
  faviconUrl?: string;
  layout?: ThumbnailLayout;
  className?: string;
  /** Extra classes for the image itself (the card scales it on hover). */
  imageClassName?: string;
}

/** A favicon that fails to load leaves no box behind. */
function hideBrokenFavicon(event: { currentTarget: HTMLImageElement }): void {
  event.currentTarget.style.display = "none";
}

export function Thumbnail({
  thumbnail,
  thumbnailUrl,
  domain,
  title = "",
  faviconUrl,
  layout = "fill",
  className,
  imageClassName,
}: ThumbnailProps) {
  // Never pass an empty or unvalidated source to `src`: an empty one fires
  // `onError` in some browsers and can start a retry loop.
  const captured = useMemo(
    () => (thumbnail !== undefined && isThumbnailDataUrl(thumbnail) ? thumbnail : undefined),
    [thumbnail],
  );
  const remote = useMemo(() => safeImageUrl(thumbnailUrl), [thumbnailUrl]);
  const favicon = useMemo(() => safeImageUrl(faviconUrl), [faviconUrl]);
  const source = captured ?? remote;

  const [failed, setFailed] = useState<string | undefined>(undefined);
  const showImage = source !== undefined && source !== failed && !failedSources.has(source);

  return (
    <div
      data-testid="thumbnail-frame"
      aria-hidden={showImage ? undefined : true}
      style={coverStyle(domain)}
      className={cn(
        // The hairline keeps a dark page from bleeding into a dark card, and
        // reads as a frame on a light surface too.
        "relative overflow-hidden bg-raised ring-1 ring-inset ring-line",
        layout === "fill"
          ? "absolute inset-0"
          : layout === "tile"
            ? "h-full w-full"
            : "h-10 w-16 shrink-0 rounded-[4px]",
        className,
      )}
    >
      {source !== undefined && showImage ? (
        <img
          data-testid="resource-thumbnail-image"
          src={source}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => {
            rememberFailure(source);
            setFailed(source);
          }}
          className={cn(
            // Same crop as the capture: fill the frame, anchored at the top.
            "absolute inset-0 h-full w-full object-cover object-top",
            imageClassName,
          )}
        />
      ) : (
        <span
          data-testid="thumbnail-placeholder"
          aria-hidden="true"
          className={cn(
            "absolute inset-0 flex items-center justify-center",
            layout === "fill" && "flex-col gap-1.5 px-4 text-center",
            layout === "compact" && "px-1",
          )}
        >
          {layout === "tile" ? (
            // A mosaic cell is too small for words: the gradient carries it, and
            // the favicon (when there is one) says which site it is.
            favicon ? (
              <img
                src={favicon}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={hideBrokenFavicon}
                className="h-3 w-3 rounded-[2px] opacity-80"
              />
            ) : null
          ) : layout === "compact" ? (
            <span className="w-full truncate text-center font-mono text-[9px] font-medium tracking-[0.08em] uppercase opacity-70">
              {brandLabelFor(domain)}
            </span>
          ) : (
            <>
              {favicon ? (
                <img
                  src={favicon}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={hideBrokenFavicon}
                  className="h-5 w-5 rounded-[3px] shadow-sm ring-1 ring-white/25"
                />
              ) : null}
              <span className="line-clamp-2 max-w-full font-sans text-sm leading-tight font-semibold tracking-[-0.01em]">
                {siteNameFor(title, domain)}
              </span>
              <span className="max-w-full truncate font-mono text-xs opacity-70">{domain}</span>
            </>
          )}
        </span>
      )}
    </div>
  );
}
