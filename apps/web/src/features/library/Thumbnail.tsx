/** One thumbnail frame with two states: a page image or the deterministic cover. Precedence is captured, remote og:image, cover; failed sources are cached for the session. */
import { useMemo, useState } from "react";
import {
  isGitHubRepoLike,
  isThumbnailDataUrl,
  parseGitHubUrl,
  type GitHubUrlInfo,
} from "@fluid-deck/core";
import { cn } from "@fluid-deck/ui";
import { brandLabelFor, coverStyle, safeImageUrl, siteNameFor } from "./cover.ts";

/** Bounded so a long session cannot accumulate every URL it has seen. */
const failedSources = new Set<string>();
const FAILED_CACHE_LIMIT = 500;

function rememberFailure(source: string): void {
  if (failedSources.size >= FAILED_CACHE_LIMIT) failedSources.clear();
  failedSources.add(source);
}

/** `fill` covers the card, `compact` is the 64×40 row thumbnail, `tile` is one collection mosaic cell. */
export type ThumbnailLayout = "fill" | "compact" | "tile";

interface ThumbnailProps {
  thumbnail?: string;
  thumbnailUrl?: string;
  url?: string;
  domain: string;
  title?: string;
  faviconUrl?: string;
  /** GitHub repo identity forces the styled fallback over stored images. */
  github?: GitHubUrlInfo | null;
  /** Stored cover swatch; invalid or missing values hash at render time. */
  coverColor?: string;
  layout?: ThumbnailLayout;
  className?: string;
  imageClassName?: string;
}

/** A favicon that fails to load leaves no box behind. */
function hideBrokenFavicon(event: { currentTarget: HTMLImageElement }): void {
  event.currentTarget.style.display = "none";
}

export function Thumbnail({
  thumbnail,
  thumbnailUrl,
  url,
  domain,
  title = "",
  faviconUrl,
  github,
  coverColor,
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
  const githubInfo = github ?? (url ? parseGitHubUrl(url) : null);
  const githubRepo = isGitHubRepoLike(githubInfo) ? githubInfo : null;
  // Old records may carry og:image or a screenshot; GitHub cards always use the fallback.
  const source = githubRepo ? undefined : (captured ?? remote);

  const [failed, setFailed] = useState<string | undefined>(undefined);
  const showImage = source !== undefined && source !== failed && !failedSources.has(source);

  return (
    <div
      data-testid="thumbnail-frame"
      aria-hidden={showImage ? undefined : true}
      style={coverStyle({ url, domain, github: githubRepo, coverColor })}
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
            <span
              style={{ color: "var(--cover-subline)" }}
              className="w-full truncate text-center font-mono text-[9px] font-medium tracking-[0.08em] uppercase"
            >
              {githubRepo ? githubRepo.repo : brandLabelFor(domain)}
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
              {githubRepo ? (
                <>
                  <span className="line-clamp-2 max-w-full font-sans text-sm leading-tight font-semibold tracking-[-0.01em]">
                    {githubRepo.repo}
                  </span>
                  <span
                    style={{ color: "var(--cover-subline)" }}
                    className="max-w-full truncate font-mono text-xs"
                  >
                    {githubRepo.fullName}
                  </span>
                </>
              ) : (
                <>
                  <span className="line-clamp-2 max-w-full font-sans text-sm leading-tight font-semibold tracking-[-0.01em]">
                    {siteNameFor(title, domain)}
                  </span>
                  <span
                    style={{ color: "var(--cover-subline)" }}
                    className="max-w-full truncate font-mono text-xs"
                  >
                    {domain}
                  </span>
                </>
              )}
            </>
          )}
        </span>
      )}
    </div>
  );
}
