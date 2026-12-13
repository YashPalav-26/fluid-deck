/**
 * AnimatedSelect — the one dropdown in the app.
 *
 * It is the same primitive as Animate UI's Base UI combobox
 * (`components/ui/animate/combobox.tsx`, https://animate-ui.com/docs/primitives/base-ui/combobox):
 * the popup fades and scales in from 0.9 over 0.22s, the rows come in
 * `33ms × √(10 / n)` apart with an 8px slide and a 4px blur, one highlight pill
 * glides between rows on a spring ({stiffness: 500, damping: 40}), and the
 * chosen row's check draws itself. The trigger is a button, not a text field,
 * because a select shows a choice rather than asking for a query.
 *
 * Search turns on by itself past eight options, so a long `Domain` list can be
 * typed down; a short `Sort` list stays a plain list.
 *
 * A visually hidden native `<select>` mirrors the value. It is the labelled
 * control (`getByLabel("Sort")`, `selectOption`, `toHaveValue`) and it keeps
 * the browser and the automation contracts working; the visible control is the
 * button. Reduced motion is handled by the primitive.
 */
import { useEffect, useRef } from "react";
import type { KeyboardEvent, RefObject } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@fluid-deck/ui";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  useCombobox,
} from "./animate/combobox.tsx";
import { Input } from "./Input.tsx";

export interface SelectOption {
  value: string;
  label: string;
  /** Indent for a collection tree flattened into one list. */
  depth?: number;
  disabled?: boolean;
  /** A row that survives any query ("None", "New collection…"). */
  alwaysVisible?: boolean;
}

interface AnimatedSelectProps {
  /** Names the hidden native select and the trigger. */
  label: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  /** Defaults on past eight options. */
  searchable?: boolean;
  disabled?: boolean;
  /** Extra classes for the trigger (height, width). */
  className?: string;
}

/** Move over the mounted rows and pick the lit one — shared by the field and the search box. */
function useRowNavigation() {
  const { items, activeId, setActiveId, highlightedId, setHighlightedId, select } = useCombobox();

  return {
    move(direction: 1 | -1) {
      if (items.length === 0) return;
      const index = items.findIndex((item) => item.id === activeId);
      const start = index === -1 ? (direction === 1 ? -1 : 0) : index;
      const next = items[(start + direction + items.length) % items.length];
      if (!next) return;
      setActiveId(next.id);
      setHighlightedId(null);
    },
    pick() {
      const item = items.find((entry) => entry.id === (highlightedId ?? activeId));
      if (item && !item.disabled) select(item.value);
    },
  };
}

function SelectTrigger({
  label,
  placeholder,
  value,
  triggerRef,
  className,
  disabled,
}: {
  label: string;
  placeholder?: string;
  value: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  className?: string;
  disabled?: boolean;
}) {
  const { open, setOpen, listId, items, activeId, setActiveId, selectedLabel } = useCombobox();
  const { move, pick } = useRowNavigation();

  // Opening lands on the current choice, so the arrows move from where it is.
  useEffect(() => {
    if (!open || activeId || items.length === 0) return;
    const current = items.find((item) => item.value === value);
    setActiveId(current?.id ?? items[0]?.id ?? null);
  }, [activeId, items, open, setActiveId, value]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp":
        event.preventDefault();
        if (open) move(event.key === "ArrowDown" ? 1 : -1);
        else setOpen(true);
        return;
      case "Enter":
      case " ":
        event.preventDefault();
        if (open) pick();
        else setOpen(true);
        return;
      case "Escape":
        if (!open) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        return;
      case "Tab":
        if (open) setOpen(false);
        return;
    }
  };

  return (
    // A plain button, not role="combobox": the field's name comes from its
    // content, so the hidden native select stays the only element a
    // `getByLabel` / `selectOption` call resolves to.
    <button
      ref={triggerRef}
      type="button"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={listId}
      disabled={disabled}
      onClick={() => setOpen(!open)}
      onKeyDown={handleKeyDown}
      className={cn(
        "flex h-9 w-full items-center justify-between gap-2 rounded-control border border-line-field bg-surface px-2.5 text-left text-sm text-ink",
        "transition-[border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.2,0,0,1)]",
        "hover:border-ink-3 focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-accent/20 focus-visible:outline-none",
        "disabled:cursor-not-allowed disabled:bg-raised disabled:text-ink-3 max-sm:h-11",
        className,
      )}
    >
      <span className="truncate">
        <span className="sr-only">{label}: </span>
        {selectedLabel || placeholder || ""}
      </span>
      <ChevronDown
        aria-hidden="true"
        strokeWidth={1.75}
        className={cn(
          "h-4 w-4 shrink-0 text-ink-3 transition-transform duration-200",
          open && "rotate-180",
        )}
      />
    </button>
  );
}

/** The filter for a long list; it takes focus and the arrows while open. */
function SelectSearch({ label, onFocusTrigger }: { label: string; onFocusTrigger: () => void }) {
  const {
    query,
    setQuery,
    setOpen,
    setActiveId,
    setHighlightedId,
    items,
    activeId,
    selectedLabel,
  } = useCombobox();
  const { move, pick } = useRowNavigation();

  // Opening on a choice, Enter on an unchanged box should take that choice.
  useEffect(() => {
    if (activeId || items.length === 0) return;
    const current = items.find((item) => item.label === selectedLabel);
    setActiveId(current?.id ?? items[0]?.id ?? null);
  }, [activeId, items, selectedLabel, setActiveId]);

  return (
    <div className="p-1 pb-1.5">
      <Input
        autoFocus
        type="search"
        aria-label={`Search ${label.toLowerCase()}`}
        placeholder="Search…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveId(null);
          setHighlightedId(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            move(event.key === "ArrowDown" ? 1 : -1);
          } else if (event.key === "Enter") {
            event.preventDefault();
            pick();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            onFocusTrigger();
          }
        }}
        className="h-8 max-sm:h-11"
      />
    </div>
  );
}

export function AnimatedSelect({
  label,
  value,
  options,
  onChange,
  searchable,
  disabled,
  className,
}: AnimatedSelectProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selected = options.find((option) => option.value === value);
  const withSearch = searchable ?? options.length > 8;

  return (
    <Combobox
      value={value}
      selectedLabel={selected?.label ?? ""}
      onSelect={(next) => {
        onChange(next);
        triggerRef.current?.focus();
      }}
    >
      <SelectTrigger
        label={label}
        value={value}
        triggerRef={triggerRef}
        disabled={disabled}
        className={className}
      />
      <ComboboxPopup anchorRef={triggerRef}>
        {withSearch ? (
          <SelectSearch label={label} onFocusTrigger={() => triggerRef.current?.focus()} />
        ) : null}
        <ComboboxList>
          {options.map((option, index) => (
            <ComboboxItem
              key={option.value}
              value={option.value}
              label={option.label}
              depth={option.depth}
              disabled={option.disabled}
              alwaysVisible={option.value === "" || option.alwaysVisible}
              index={index}
              rowCount={options.length}
            >
              {option.label}
            </ComboboxItem>
          ))}
        </ComboboxList>
        <ComboboxEmpty>No match.</ComboboxEmpty>
      </ComboboxPopup>
      {/* The compatibility mirror: same value, same options, no tab stop. */}
      <select
        aria-label={label}
        aria-hidden="true"
        tabIndex={-1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="sr-only"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
    </Combobox>
  );
}
