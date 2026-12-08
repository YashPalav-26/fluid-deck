/**
 * UI-009 — one thumbnail frame, used by the card, the list row and the inbox.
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
 * A failed source is remembered in a bounded, session-wide cache so a known-bad
 * URL is not requested again on every remount (scroll, filter, navigation).
 */
import { useMemo, useState } from "react";
import { isThumbnailDataUrl } from "@fluid-deck/core";
import { cn } from "@fluid-deck/ui";
import { coverStyle, monogramFor, safeImageUrl } from "./cover.ts";

/** Bounded so a long session cannot accumulate every URL it has seen. */
const failedSources = new Set<string>();
const FAILED_CACHE_LIMIT = 500;

function rememberFailure(source: string): void {
  if (failedSources.size >= FAILED_CACHE_LIMIT) failedSources.clear();
  failedSources.add(source);
}

export type ThumbnailLayout = "fill" | "compact";

interface ThumbnailProps {
  /** Captured page thumbnail (base64 data URL, already budget-checked on write). */
  thumbnail?: string;
  /** Remote `og:image`. */
  thumbnailUrl?: string;
  domain: string;
  /** `fill` covers the parent box (card); `compact` is the 64×40 row thumbnail. */
  layout?: ThumbnailLayout;
  className?: string;
  /** Extra classes for the image itself (the card scales it on hover). */
  imageClassName?: string;
}

export function Thumbnail({
  thumbnail,
  thumbnailUrl,
  domain,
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
        layout === "fill" ? "absolute inset-0" : "h-10 w-16 shrink-0 rounded-[4px]",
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
          className="absolute inset-0 flex items-center justify-center"
        >
          <span
            className={cn(
              "font-mono leading-none font-medium opacity-70",
              layout === "fill" ? "text-2xl" : "text-[10px]",
            )}
          >
            {monogramFor(domain)}
          </span>
        </span>
      )}
    </div>
  );
}
