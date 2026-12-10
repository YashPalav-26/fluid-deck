/**
 * UI-004 - header search input (Frontend architecture §1: debounced 150ms).
 * The input owns only the draft text; the query itself lives in the URL, so
 * back/forward and refresh stay authoritative.
 *
 * Two rules keep those sources from fighting:
 * - the pending debounce is cancelled whenever the URL value changes, so an
 *   external navigation (trash, back/forward, palette) can never be undone by
 *   a queued keystroke;
 * - clearing bypasses the debounce so the grid returns immediately.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { Search, X } from "lucide-react";
import { Kbd } from "../../components/ui/Kbd.tsx";

const DEBOUNCE_MS = 150;

interface SearchInputProps {
  value: string;
  onChange: (q: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  disabled?: boolean;
  disabledHint?: string;
}

export function SearchInput({
  value,
  onChange,
  inputRef,
  disabled = false,
  disabledHint,
}: SearchInputProps) {
  const [draft, setDraft] = useState(value);
  const onChangeRef = useRef(onChange);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const cancelPending = useCallback(() => {
    if (timerRef.current === null) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  // The URL wins over the draft: adopt its value and drop anything queued.
  useEffect(() => {
    cancelPending();
    setDraft(value);
  }, [value, cancelPending]);

  // Never fire a queued keystroke after unmount.
  useEffect(() => cancelPending, [cancelPending]);

  const schedule = useCallback((next: string) => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      onChangeRef.current(next);
    }, DEBOUNCE_MS);
  }, []);

  const emitNow = useCallback(
    (next: string) => {
      cancelPending();
      setDraft(next);
      onChangeRef.current(next);
    },
    [cancelPending],
  );

  return (
    <div role="search" className="min-w-0">
      <label htmlFor="shell-search" className="sr-only">
        Search resources
      </label>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-ink-3"
        />
        <input
          id="shell-search"
          ref={inputRef}
          type="search"
          value={draft}
          disabled={disabled}
          placeholder={disabled ? "Search unavailable" : "Search resources…"}
          aria-describedby={disabled && disabledHint ? "shell-search-hint" : undefined}
          onChange={(event) => {
            const next = event.target.value;
            setDraft(next);
            schedule(next);
          }}
          onBlur={() => {
            // Commit a pending draft before a facet/sort control takes over,
            // otherwise that control's URL write would drop the typed query.
            if (draft !== value) emitNow(draft);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && draft !== "") {
              event.preventDefault();
              emitNow("");
            } else if (event.key === "Enter" && draft !== value) {
              event.preventDefault();
              emitNow(draft);
            }
          }}
          className="h-9 w-full rounded-control border border-line-field bg-surface pr-16 pl-8 text-sm text-ink placeholder:text-ink-3 transition-[border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.2,0,0,1)] hover:border-ink-3 focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-accent/20 focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-raised disabled:text-ink-3 max-sm:h-11"
        />
        {draft === "" && !disabled ? (
          <span className="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 items-center gap-1 sm:flex">
            <Kbd>/</Kbd>
          </span>
        ) : null}
        {draft !== "" && !disabled ? (
          <button
            type="button"
            aria-label="Clear search"
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-ink-3 transition-colors duration-[120ms] hover:text-ink"
            onClick={() => emitNow("")}
          >
            <X aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      {/* Described, not printed: the header is a fixed 52px and the hint would
          push it taller than the rest of the chrome. */}
      {disabled && disabledHint ? (
        <p id="shell-search-hint" className="sr-only">
          {disabledHint}
        </p>
      ) : null}
    </div>
  );
}
