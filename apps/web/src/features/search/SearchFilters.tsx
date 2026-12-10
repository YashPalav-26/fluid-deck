/**
 * UI-004 - facet + sort controls.
 *
 * The controls still write ViewState through `onChange`, so the URL stays the
 * single source of truth and the services do all filtering. What changed in
 * Phase 1 is the surface: one `Filters` trigger opens a grouped panel instead of
 * six selects stretched across the content, and whatever is applied is echoed
 * back as removable chips underneath.
 *
 * The panel is a small controlled disclosure rather than a positioned popover:
 * it renders inside the "Search filters" region (so it stays inside that
 * landmark), and it needs exactly three behaviours — click to toggle, Escape to
 * close, click-away to close — none of which require a positioning library.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Collection, Tag, ViewState } from "@fluid-deck/core";
import { RESOURCE_SOURCES, RESOURCE_TYPES, VIEW_SORT_OPTIONS } from "@fluid-deck/core";
import { SlidersHorizontal } from "lucide-react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";
import { collectionOptions } from "../collections/tree.ts";
import type { FacetCounts } from "../../services/search.ts";
import { Chip } from "../../components/ui/Chip.tsx";
import { SPRING_CONTROL } from "../../motion/presets.ts";

/**
 * Chips are keyed by facet, so applying one pops it in while the rest reflow;
 * removing one leaves the row in place (`popLayout`) instead of snapping.
 */
const CHIP_MOTION = {
  layout: true,
  initial: { opacity: 0, scale: 0.8 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.8 },
  transition: SPRING_CONTROL,
} as const;

const SORT_LABELS: Record<(typeof VIEW_SORT_OPTIONS)[number], string> = {
  newest: "Newest first",
  oldest: "Oldest first",
  "title-asc": "Title A–Z",
  "title-desc": "Title Z–A",
  "most-tagged": "Most tagged",
  "recently-opened": "Recently opened",
  relevance: "Relevance",
};

interface SearchFiltersProps {
  view: ViewState;
  onChange: (patch: Partial<ViewState>) => void;
  onClear: () => void;
  collections: Collection[];
  tags: Tag[];
  domains: string[];
  counts?: FacetCounts;
  /** Rendered at the end of the toolbar row (the grid/list switch). */
  trailing?: ReactNode;
}

const selectClass =
  "h-8 w-full rounded-control border border-line-field bg-surface px-2 text-sm text-ink " +
  "transition-[border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.2,0,0,1)] " +
  "hover:border-ink-3 focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-accent/20 focus-visible:outline-none";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-ink-3">
      {label}
      {children}
    </label>
  );
}

export function SearchFilters({
  view,
  onChange,
  onClear,
  collections,
  tags,
  domains,
  counts,
  trailing,
}: SearchFiltersProps) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const activeCount =
    (view.type !== undefined ? 1 : 0) +
    (view.source !== undefined ? 1 : 0) +
    (view.domain !== undefined ? 1 : 0) +
    (view.date !== undefined ? 1 : 0) +
    (view.collection !== undefined ? 1 : 0) +
    view.tags.length +
    (view.unorganized ? 1 : 0);

  const toggleTag = (normalizedName: string) => {
    const next = view.tags.includes(normalizedName)
      ? view.tags.filter((name) => name !== normalizedName)
      : [...view.tags, normalizedName];
    onChange({ tags: next });
  };

  const customDate = view.date?.startsWith("custom:") === true;
  const collectionName = collections.find((item) => item.id === view.collection)?.name;

  return (
    <section aria-label="Search filters" className="mb-3 flex flex-wrap items-center gap-2">
      <div className="relative">
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={open}
          aria-controls="search-filter-panel"
          onClick={() => setOpen((current) => !current)}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-sm",
            "transition-colors duration-[120ms] ease-deck",
            open || activeCount > 0
              ? "border-line-strong bg-raised text-ink"
              : "border-line-strong bg-surface text-ink-2 hover:bg-hover hover:text-ink",
          )}
        >
          <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
          Filters
          {activeCount > 0 ? (
            <span className="tnum rounded-full bg-accent px-1.5 text-[10px] leading-4 text-canvas">
              {activeCount}
            </span>
          ) : null}
        </button>

        <AnimatePresence>
          {open ? (
            <m.div
              id="search-filter-panel"
              ref={panelRef}
              initial={{ opacity: 0, scale: 0.96, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={SPRING_CONTROL}
              className="absolute top-full left-0 z-40 mt-1.5 max-h-[70vh] w-[19rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-card border border-line bg-surface p-3 shadow-popover"
            >
              <div className="grid grid-cols-2 gap-3">
                <Field label="Type">
                  <select
                    aria-label="Type"
                    className={selectClass}
                    value={view.type ?? ""}
                    onChange={(event) =>
                      onChange({ type: (event.target.value || undefined) as ViewState["type"] })
                    }
                  >
                    <option value="">Any type</option>
                    {RESOURCE_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                        {counts ? ` (${counts.type[type] ?? 0})` : ""}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Source">
                  <select
                    aria-label="Source"
                    className={selectClass}
                    value={view.source ?? ""}
                    onChange={(event) =>
                      onChange({ source: (event.target.value || undefined) as ViewState["source"] })
                    }
                  >
                    <option value="">Any source</option>
                    {RESOURCE_SOURCES.map((source) => (
                      <option key={source} value={source}>
                        {source}
                        {counts ? ` (${counts.source[source] ?? 0})` : ""}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Date">
                  <select
                    aria-label="Date"
                    className={selectClass}
                    value={customDate ? "custom" : (view.date ?? "")}
                    onChange={(event) =>
                      onChange({ date: (event.target.value || undefined) as ViewState["date"] })
                    }
                  >
                    <option value="">Any date</option>
                    <option value="week">Past week</option>
                    <option value="month">Past month</option>
                    <option value="year">Past year</option>
                    {customDate ? (
                      <option value="custom" disabled>
                        Custom range
                      </option>
                    ) : null}
                  </select>
                </Field>

                <Field label="Domain">
                  <select
                    aria-label="Domain"
                    className={selectClass}
                    value={view.domain ?? ""}
                    onChange={(event) => onChange({ domain: event.target.value || undefined })}
                  >
                    <option value="">Any domain</option>
                    {domains.map((domain) => (
                      <option key={domain} value={domain}>
                        {domain}
                        {counts ? ` (${counts.domain[domain] ?? 0})` : ""}
                      </option>
                    ))}
                  </select>
                </Field>

                <div className="col-span-2">
                  <Field label="Collection">
                    <select
                      aria-label="Collection"
                      className={selectClass}
                      value={view.collection ?? ""}
                      onChange={(event) =>
                        onChange({ collection: event.target.value || undefined })
                      }
                    >
                      <option value="">Any collection</option>
                      {collectionOptions(collections).map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              </div>

              <fieldset className="mt-4">
                <legend className="mb-1.5 text-xs font-medium text-ink-3">
                  Tags{view.tags.length > 0 ? ` (${view.tags.length} selected)` : ""}
                </legend>
                <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                  {tags.length === 0 ? (
                    <p className="text-xs text-ink-3">No tags yet.</p>
                  ) : (
                    tags.map((tag) => {
                      const active = view.tags.includes(tag.normalizedName);
                      return (
                        <label
                          key={tag.id}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-1 text-xs",
                            "transition-colors duration-[120ms]",
                            active
                              ? "border-accent/50 bg-accent-soft text-ink"
                              : "border-line-strong text-ink-2 hover:bg-hover",
                          )}
                        >
                          <input
                            type="checkbox"
                            className="h-3 w-3 accent-[var(--accent)]"
                            checked={active}
                            onChange={() => toggleTag(tag.normalizedName)}
                          />
                          {tag.name}
                          <span className="tnum text-ink-3">
                            {counts ? (counts.tag[tag.id] ?? 0) : tag.usageCount}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </fieldset>
            </m.div>
          ) : null}
        </AnimatePresence>
      </div>

      <label
        className={cn(
          "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-control border px-2.5 text-xs",
          "transition-colors duration-[120ms] ease-deck",
          view.unorganized
            ? "border-accent/50 bg-accent-soft text-ink"
            : "border-line-strong text-ink-2 hover:bg-hover",
        )}
      >
        <input
          type="checkbox"
          className="h-3 w-3 accent-[var(--accent)]"
          checked={view.unorganized}
          onChange={(event) => onChange({ unorganized: event.target.checked })}
        />
        Unorganized
        {counts ? <span className="tnum text-ink-3">({counts.unorganized})</span> : null}
      </label>

      <button
        type="button"
        className="relative text-xs text-ink-3 underline decoration-line-strong underline-offset-2 transition-colors duration-[120ms] after:absolute after:inset-x-[-6px] after:inset-y-[-14px] after:content-[''] hover:text-ink disabled:pointer-events-none disabled:no-underline disabled:opacity-45"
        disabled={activeCount === 0}
        onClick={onClear}
      >
        Clear filters
      </button>

      <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-ink-3">
        Sort
        <select
          aria-label="Sort"
          className={cn(selectClass, "w-auto")}
          value={view.sort}
          onChange={(event) => onChange({ sort: event.target.value as ViewState["sort"] })}
        >
          {VIEW_SORT_OPTIONS.filter((option) => option !== "relevance" || view.q.trim() !== "").map(
            (option) => (
              <option key={option} value={option}>
                {SORT_LABELS[option]}
              </option>
            ),
          )}
        </select>
      </label>

      {trailing}

      <AnimatePresence initial={false}>
        {activeCount > 0 ? (
          <m.div
            key="chips"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={SPRING_CONTROL}
            className="flex w-full flex-wrap items-center gap-1.5"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              {view.type ? (
                <m.span key="type" className="inline-flex" {...CHIP_MOTION}>
                  <Chip
                    label="Type"
                    value={view.type}
                    onRemove={() => onChange({ type: undefined })}
                  />
                </m.span>
              ) : null}
              {view.source ? (
                <m.span key="source" className="inline-flex" {...CHIP_MOTION}>
                  <Chip
                    label="Source"
                    value={view.source}
                    onRemove={() => onChange({ source: undefined })}
                  />
                </m.span>
              ) : null}
              {view.date ? (
                <m.span key="date" className="inline-flex" {...CHIP_MOTION}>
                  <Chip
                    label="Date"
                    value={view.date}
                    onRemove={() => onChange({ date: undefined })}
                  />
                </m.span>
              ) : null}
              {view.domain ? (
                <m.span key="domain" className="inline-flex" {...CHIP_MOTION}>
                  <Chip
                    label="Domain"
                    value={view.domain}
                    onRemove={() => onChange({ domain: undefined })}
                  />
                </m.span>
              ) : null}
              {view.collection ? (
                <m.span key="collection" className="inline-flex" {...CHIP_MOTION}>
                  <Chip
                    label="Collection"
                    value={collectionName ?? view.collection}
                    onRemove={() => onChange({ collection: undefined })}
                  />
                </m.span>
              ) : null}
              {view.tags.map((name) => (
                <m.span key={`tag-${name}`} className="inline-flex" {...CHIP_MOTION}>
                  <Chip
                    label="Tag"
                    value={name}
                    onRemove={() => onChange({ tags: view.tags.filter((tag) => tag !== name) })}
                  />
                </m.span>
              ))}
              {view.unorganized ? (
                <m.span key="unorganized" className="inline-flex" {...CHIP_MOTION}>
                  <Chip label="Unorganized" onRemove={() => onChange({ unorganized: false })} />
                </m.span>
              ) : null}
            </AnimatePresence>
          </m.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}
