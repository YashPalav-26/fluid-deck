/** Resource card: text-only third-party fields, always-present 16:10 media slot with cover fallback, and pointer tilt/spotlight driven by motion values (no React state). */
import { memo, useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { BookOpen, Trash2, Undo2 } from "lucide-react";
import {
  useMotionTemplate,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import * as m from "motion/react-m";
import {
  isDuplicateGitHubText,
  isGitHubRepoLike,
  parseGitHubUrl,
  resolveGitHubDisplayMetadata,
  type Resource,
} from "@fluid-deck/core";
import { cn } from "@fluid-deck/ui";
import { Badge } from "../../components/ui/Badge.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { cascadeItem, quickActionVariants, SPRING_CONTROL } from "../../motion/presets.ts";
import { safeImageUrl } from "./cover.ts";
import { Thumbnail } from "./Thumbnail.tsx";
import { CollectionPopover } from "./CollectionPopover.tsx";
import { CreationParticles } from "../../components/ui/animate/creation-particles.tsx";

const TILT_RANGE = 4;

interface ResourceCardProps {
  resource: Resource;
  index?: number;
  trashed?: boolean;
  selected?: boolean;
  /** True while any card is selected: checkboxes stay put, nothing flickers. */
  selectionActive?: boolean;
  onSelectChange?: (id: string, next: boolean) => void;
  onTrash?: (id: string) => void;
  onRestore?: (id: string) => void;
  onOpen?: (id: string) => void;
  onRead?: (id: string) => void;
  snippet?: string;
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
  index = 0,
  trashed = false,
  selected = false,
  selectionActive = false,
  onSelectChange,
  onTrash,
  onRestore,
  onOpen,
  onRead,
  snippet,
}: ResourceCardProps) {
  const faviconUrl = safeImageUrl(resource.faviconUrl);
  const githubInfo = parseGitHubUrl(resource.url);
  const github = isGitHubRepoLike(githubInfo) ? githubInfo : null;
  const githubDisplay = github
    ? resolveGitHubDisplayMetadata(github, {
        title: resource.title,
        description: resource.description,
      })
    : null;
  const displayTitle = githubDisplay?.title ?? resource.title;
  const candidateDescription = snippet || (githubDisplay?.description ?? resource.description);
  const displayDescription =
    candidateDescription !== "" && !isDuplicateGitHubText(displayTitle, candidateDescription)
      ? candidateDescription
      : "";

  const reducedMotion = useReducedMotion();
  // Raw pointer position (0–1) and the springs that soften it. The spotlight
  // reads the raw value so it tracks the cursor exactly; only the tilt lags.
  const pointerX = useMotionValue(0.5);
  const pointerY = useMotionValue(0.5);
  const rotateX = useSpring(0, SPRING_CONTROL);
  const rotateY = useSpring(0, SPRING_CONTROL);
  const spotlightX = useTransform(pointerX, (value) => `${value * 100}%`);
  const spotlightY = useTransform(pointerY, (value) => `${value * 100}%`);
  const spotlight = useMotionTemplate`radial-gradient(220px circle at ${spotlightX} ${spotlightY}, oklch(0.8 0.11 172 / 16%), transparent 68%)`;
  // React's CSS types take a string, not a motion value, so the gradient is
  // written straight to the node. It still never touches React state.
  const spotlightRef = useRef<HTMLSpanElement>(null);
  const paintSpotlight = (value: string) => {
    spotlightRef.current?.style.setProperty("background-image", value);
  };
  useMotionValueEvent(spotlight, "change", paintSpotlight);
  useEffect(() => paintSpotlight(spotlight.get()), [spotlight]);

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (reducedMotion || event.pointerType === "touch") return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    pointerX.set(x);
    pointerY.set(y);
    rotateY.set((x - 0.5) * TILT_RANGE * 2);
    rotateX.set((0.5 - y) * TILT_RANGE * 2);
  };

  const handlePointerLeave = () => {
    pointerX.set(0.5);
    pointerY.set(0.5);
    rotateX.set(0);
    rotateY.set(0);
  };

  return (
    <m.article
      data-testid="resource-card"
      data-resource-id={resource.id}
      data-selected={selected ? "" : undefined}
      variants={cascadeItem}
      custom={index}
      layout="position"
      whileHover="hover"
      initial="rest"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{ rotateX, rotateY, transformPerspective: 900 }}
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-card border bg-surface",
        "transition-colors duration-[120ms] ease-deck hover:border-line-strong",
        "dark:card-sheen",
        selected ? "border-accent/60" : "border-line",
      )}
    >
      {/* A resource that was just saved bursts once, on the card itself. */}
      <CreationParticles id={resource.id} kind="resource" sideOffset={-24} />
      <div
        data-testid="resource-thumbnail"
        className="relative aspect-[16/10] w-full overflow-hidden bg-raised"
      >
        <Thumbnail
          thumbnail={resource.thumbnail}
          thumbnailUrl={resource.thumbnailUrl}
          url={resource.url}
          domain={resource.domain}
          title={resource.title}
          faviconUrl={resource.faviconUrl}
          github={github}
          coverColor={resource.coverColor}
          imageClassName="transition-transform duration-[180ms] ease-deck group-hover:scale-[1.05]"
        />

        <span
          ref={spotlightRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-[180ms] ease-deck group-hover:opacity-100"
        />

        {onSelectChange ? (
          <label
            className={cn(
              "hit-target absolute top-2 left-2 flex h-6 w-6 items-center justify-center rounded-[4px]",
              "bg-surface/95 shadow-popover transition-opacity duration-[120ms] ease-deck",
              "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 has-[:checked]:opacity-100",
              "max-sm:opacity-100 [@media(hover:none)]:opacity-100",
              selectionActive && "opacity-100",
            )}
          >
            <input
              type="checkbox"
              aria-label={`Select ${displayTitle}`}
              checked={selected}
              onChange={(event) => onSelectChange(resource.id, event.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent)]"
            />
          </label>
        ) : null}

        <m.div
          variants={quickActionVariants}
          className={cn(
            "absolute right-1.5 bottom-1.5 flex items-center gap-0.5 rounded-control",
            "bg-surface/95 px-0.5 shadow-popover transition-opacity duration-[120ms] ease-deck",
            "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
            "max-sm:opacity-100 [@media(hover:none)]:opacity-100",
          )}
        >
          {trashed && onRestore ? (
            <IconButton
              aria-label={`Restore ${displayTitle}`}
              onClick={() => onRestore(resource.id)}
            >
              <Undo2 aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
            </IconButton>
          ) : null}
          {!trashed ? <CollectionPopover resourceId={resource.id} title={displayTitle} /> : null}
          {!trashed && onRead ? (
            <IconButton aria-label={`Read ${displayTitle}`} onClick={() => onRead(resource.id)}>
              <BookOpen aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
            </IconButton>
          ) : null}
          {!trashed && onTrash ? (
            <IconButton
              aria-label={`Move ${displayTitle} to trash`}
              tone="danger"
              onClick={() => onTrash(resource.id)}
            >
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
            </IconButton>
          ) : null}
        </m.div>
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
          {github ? (
            <span className="truncate font-mono text-xs text-ink-3" title={resource.url}>
              {github.fullName}
            </span>
          ) : (
            <span className="truncate font-mono text-xs text-ink-3">{resource.domain}</span>
          )}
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
            {displayTitle}
          </a>
        </h2>

        {displayDescription !== "" ? (
          <p className="hidden text-xs leading-relaxed text-ink-2 lg:line-clamp-2">
            {displayDescription}
          </p>
        ) : null}

        <p className="tnum mt-auto text-xs text-ink-3">{formatDay(resource.createdAt)}</p>
      </div>
    </m.article>
  );
});
