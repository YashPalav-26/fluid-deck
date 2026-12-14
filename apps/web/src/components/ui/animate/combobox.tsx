/**
 * Animate UI's combobox, as one headless primitive.
 *
 * Source: `@animate-ui/react/primitives/base-ui/combobox` and
 * https://animate-ui.com/docs/primitives/base-ui/combobox.
 *
 * Kept, from the docs' "Animation" section:
 * - the popup fades and scales in from 0.9 in 220ms on
 *   `cubic-bezier(0.215, 0.61, 0.355, 1)`, and closes the same way;
 * - opening from closed, the rows come in one after another, `33ms × √(10 /
 *   rows)` apart, each sliding 8px in from the right while it clears a 4px blur
 *   and fades in, over 0.3s on the same soft ease-out; filtering while typing
 *   does not stagger again;
 * - one highlight surface glides behind the highlighted row on a spring
 *   (stiffness 500, damping 40), following the pointer and the arrow keys
 *   alike, and only fades in (200ms, CSS's `ease`) when it appears from nothing;
 * - the chosen row's check draws itself in 0.3s on `easeOut`.
 *
 * Reduced motion: the popup only fades, rows appear at rest, the highlight
 * jumps, the check only fades.
 *
 * Not ported: Base UI's floating layer (it needs `@base-ui/react`, whose
 * `motion` peer range does not include the installed 15.x) and the multiple-
 * selection chips. The popup is placed from the field's own rect instead of by
 * a floating-position library, and it can render into a host inside a Radix
 * dialog (see `DialogPopupContainerContext`).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";
import { Input } from "../Input.tsx";

/** The popup's tween: 220ms on the soft ease-out. */
export const COMBOBOX_POPUP_TRANSITION = {
  duration: 0.22,
  ease: [0.215, 0.61, 0.355, 1],
} as const;

/** Each row's entrance. */
export const COMBOBOX_ROW_TRANSITION = { duration: 0.3, ease: [0.215, 0.61, 0.355, 1] } as const;

/** The highlight's spring. */
export const COMBOBOX_HIGHLIGHT_SPRING = { type: "spring", stiffness: 500, damping: 40 } as const;

/** ...and the fade it gets when it appears from nothing. */
export const COMBOBOX_HIGHLIGHT_FADE_MS = 200;

/** The check drawing itself. */
export const COMBOBOX_CHECK_TRANSITION = { duration: 0.3, ease: "easeOut" } as const;

/** Past this many rows the stagger stops growing, so a long list never waits. */
export const COMBOBOX_MAX_STAGGER_INDEX = 12;

/** Rows 33ms apart, closer past ten so a long list does not wait. */
export function comboboxStaggerStep(rowCount: number): number {
  return 0.033 * Math.sqrt(10 / Math.max(1, rowCount));
}

interface RegisteredItem {
  id: string;
  value: string;
  label: string;
  disabled: boolean;
  /** Rows such as "None" or "New collection…" never filter away. */
  alwaysVisible: boolean;
}

interface ComboboxContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
  query: string;
  setQuery: (query: string) => void;
  listId: string;
  value: string;
  select: (value: string) => void;
  activeId: string | null;
  setActiveId: (id: string | null) => void;
  highlightedId: string | null;
  setHighlightedId: (id: string | null) => void;
  items: RegisteredItem[];
  registerItem: (item: RegisteredItem) => void;
  unregisterItem: (id: string) => void;
  reduced: boolean;
  /** The current choice's label, for the field when the list is closed. */
  selectedLabel: string;
}

const ComboboxContext = createContext<ComboboxContextValue | null>(null);

/**
 * Where a modal dialog wants its dropdowns rendered.
 *
 * A Radix `Dialog` in modal mode locks the page to `pointer-events: none`,
 * traps focus, and treats any press beside its content as an outside press. A
 * popup portalled to `document.body` is on the wrong side of all three: it
 * cannot be hovered or clicked, its search box loses focus at once, and using
 * it closes the dialog. `DialogShell` provides a host element inside its own
 * content, and the popup portals there instead.
 */
export const DialogPopupContainerContext = createContext<RefObject<HTMLElement | null> | null>(
  null,
);

export function useCombobox(): ComboboxContextValue {
  const value = useContext(ComboboxContext);
  if (!value) throw new Error("useCombobox must be used within Combobox");
  return value;
}

interface ComboboxProps {
  /** The chosen value; `""` means none. */
  value?: string;
  /**
   * The label of `value`, when the value can change from outside the list (a
   * mirrored native select, a restore). The list is unmounted while closed, so
   * it cannot always answer for the current choice itself.
   */
  selectedLabel?: string;
  onSelect?: (value: string) => void;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}

export function Combobox({
  value = "",
  selectedLabel: selectedLabelProp,
  onSelect,
  defaultOpen = false,
  className,
  children,
}: ComboboxProps) {
  const reduced = useReducedMotion() ?? false;
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpenState] = useState(defaultOpen);
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [items, setItems] = useState<RegisteredItem[]>([]);
  // The list unmounts when it closes, so the chosen row's label is kept here:
  // the field must still show the choice after the popup is gone.
  const [chosen, setChosen] = useState<{ value: string; label: string } | null>(null);

  const registerItem = useCallback((item: RegisteredItem) => {
    setItems((current) =>
      current.some((entry) => entry.id === item.id) ? current : [...current, item],
    );
  }, []);

  const unregisterItem = useCallback((id: string) => {
    setItems((current) => current.filter((entry) => entry.id !== id));
  }, []);

  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    // Base UI resets the query and re-syncs the field when the popup closes,
    // so the list does not change while it fades out.
    if (!next) {
      setQuery("");
      setActiveId(null);
      setHighlightedId(null);
    }
  }, []);

  const select = useCallback(
    (next: string) => {
      const label = items.find((item) => item.value === next)?.label ?? "";
      setChosen({ value: next, label });
      onSelect?.(next);
      setOpen(false);
    },
    [items, onSelect, setOpen],
  );

  // Close on an outside press. A portalled popup is outside the wrapper, so a
  // press on it is recognised by its marker instead of by containment.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target && rootRef.current?.contains(target)) return;
      if (target?.closest("[data-combobox-surface]")) return;
      setOpenState(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const selectedLabel = useMemo(() => {
    if (selectedLabelProp !== undefined) return selectedLabelProp;
    const fromItems = items.find((item) => item.value === value)?.label;
    if (fromItems !== undefined) return fromItems;
    return chosen?.value === value ? chosen.label : "";
  }, [chosen, items, selectedLabelProp, value]);

  const context = useMemo(
    () => ({
      open,
      setOpen,
      query,
      setQuery,
      listId,
      value,
      select,
      activeId,
      setActiveId,
      highlightedId,
      setHighlightedId,
      items,
      registerItem,
      unregisterItem,
      reduced,
      selectedLabel,
    }),
    [
      open,
      setOpen,
      query,
      listId,
      value,
      select,
      activeId,
      highlightedId,
      items,
      registerItem,
      unregisterItem,
      reduced,
      selectedLabel,
    ],
  );

  return (
    <ComboboxContext.Provider value={context}>
      <div ref={rootRef} className={cn("relative", className)}>
        {children}
      </div>
    </ComboboxContext.Provider>
  );
}

interface ComboboxInputProps {
  /** Accessible name of the field. */
  label: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

/** The typed field: a WAI-ARIA 1.2 combobox over the list below it. */
export function ComboboxInput({ label, placeholder, className, disabled }: ComboboxInputProps) {
  const {
    open,
    setOpen,
    query,
    setQuery,
    listId,
    items,
    select,
    activeId,
    setActiveId,
    highlightedId,
    setHighlightedId,
    selectedLabel,
  } = useCombobox();

  const move = (direction: 1 | -1) => {
    if (items.length === 0) return;
    const index = items.findIndex((item) => item.id === activeId);
    const start = index === -1 ? (direction === 1 ? -1 : 0) : index;
    const next = (start + direction + items.length) % items.length;
    setActiveId(items[next]?.id ?? null);
    // The pointer's row is not the lit row once the keys take over.
    setHighlightedId(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        move(event.key === "ArrowDown" ? 1 : -1);
        return;
      }
      move(event.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (event.key === "Enter") {
      // A pick, not a form submit.
      const picked = items.find((item) => item.id === (highlightedId ?? activeId));
      if (open && picked) {
        event.preventDefault();
        select(picked.value);
      }
      return;
    }
    if (event.key === "Escape" && open) {
      // Close the list only; the surrounding dialog stays open.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <Input
      role="combobox"
      aria-label={label}
      aria-expanded={open}
      aria-controls={listId}
      aria-autocomplete="list"
      aria-activedescendant={open ? (activeId ?? undefined) : undefined}
      autoComplete="off"
      // While the list is open the field holds the query, which starts empty;
      // the placeholder then names the current choice so the field never looks
      // as if nothing were selected.
      placeholder={selectedLabel || placeholder}
      value={open ? query : selectedLabel}
      onChange={(event) => {
        setQuery(event.target.value);
        if (!open) setOpen(true);
        setActiveId(null);
        setHighlightedId(null);
      }}
      onFocus={() => setOpen(true)}
      onClick={() => setOpen(true)}
      onKeyDown={handleKeyDown}
      disabled={disabled}
      className={className}
    />
  );
}

interface PopupBox {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  /** Room the dialog left for the list, so the scroll box cannot clip it. */
  maxHeight?: number;
}

/**
 * The floating list box: fades and scales in from 0.9, and closes the same way.
 *
 * With `anchorRef` it renders in a portal on `--z-popover`, placed under the
 * control, so a scroll container cannot clip it. Inside a dialog it portals
 * into `DialogPopupContainerContext` — the host the dialog provides inside its
 * own content — so the list inherits the dialog's pointer events, stays inside
 * its focus trap, and a press on it is not an outside press. Its coordinates
 * are then measured against that host, which scrolls with the content, and the
 * list is capped to the room left below (or above) it.
 */
export function ComboboxPopup({
  children,
  className,
  anchorRef,
}: {
  children: ReactNode;
  className?: string;
  anchorRef?: RefObject<HTMLElement | null>;
}) {
  const { open, listId, reduced } = useCombobox();
  const container = useContext(DialogPopupContainerContext)?.current ?? null;
  const [box, setBox] = useState<PopupBox | null>(null);

  useLayoutEffect(() => {
    if (!open || !anchorRef?.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    // Compact fields still get a comfortable list under them.
    const width = Math.max(rect.width, 176);

    if (container) {
      // The dialog's own space: the host covers the content's padding box and
      // scrolls with it, so these offsets hold while the form scrolls.
      const host = container.getBoundingClientRect();
      const scrollBox = container.closest("[data-dialog-content]");
      const view = scrollBox?.getBoundingClientRect() ?? host;
      const below = view.bottom - rect.bottom - 8;
      const above = rect.top - view.top - 8;
      const placeAbove = below < 176 && above > below;
      setBox({
        left: Math.max(4, Math.min(rect.left - host.left, host.width - width - 4)),
        width,
        maxHeight: Math.max(120, Math.round(placeAbove ? above : below)),
        top: placeAbove ? undefined : rect.bottom - host.top + 4,
        bottom: placeAbove ? host.top + host.height - rect.top + 4 : undefined,
      });
      return;
    }

    // Flip above the field when the room below is too small and above is not.
    const flip = window.innerHeight - rect.bottom < 240 && rect.top > 240;
    setBox({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      width,
      top: flip ? undefined : rect.bottom + 4,
      bottom: flip ? window.innerHeight - rect.top + 4 : undefined,
    });
  }, [anchorRef, container, open]);

  const surface = (
    <AnimatePresence>
      {open ? (
        <m.div
          key="combobox-popup"
          id={listId}
          data-combobox-surface=""
          data-select-popup=""
          initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9, filter: "blur(4px)" }}
          animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9, filter: "blur(4px)" }}
          transition={COMBOBOX_POPUP_TRANSITION}
          style={
            anchorRef && box
              ? {
                  position: container ? "absolute" : "fixed",
                  left: box.left,
                  width: box.width,
                  top: box.top,
                  bottom: box.bottom,
                  maxHeight: box.maxHeight,
                  transformOrigin: box.top === undefined ? "bottom center" : "top center",
                }
              : { transformOrigin: "top center" }
          }
          className={cn(
            // The modal locks the page's pointer events; the list takes its own
            // back, whether it sits in the dialog or beside it.
            "pointer-events-auto rounded-card border border-line bg-surface p-1 shadow-popover",
            container ? "overflow-y-auto overscroll-contain" : "overflow-hidden",
            anchorRef ? "z-[var(--z-popover)]" : "absolute top-full left-0 z-30 mt-1 w-full",
            className,
          )}
        >
          {children}
        </m.div>
      ) : null}
    </AnimatePresence>
  );

  if (!anchorRef) return surface;
  // The anchor is measured before the browser paints, so nothing is shown at 0,0.
  if (!box) return null;
  return createPortal(surface, container ?? document.body);
}

export function ComboboxList({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div role="listbox" className={cn("max-h-52 overflow-y-auto", className)}>
      {children}
    </div>
  );
}

/** Shown only when a query has filtered every real row away. */
export function ComboboxEmpty({ children }: { children: ReactNode }) {
  const { query, items } = useCombobox();
  const anyMatch = items.some((item) => !item.alwaysVisible);
  if (query.trim() === "" || anyMatch) return null;
  return <p className="px-2 py-1.5 text-xs text-ink-3">{children}</p>;
}

interface ComboboxItemProps {
  value: string;
  label?: string;
  disabled?: boolean;
  /** Indent, for a collection tree flattened into one list. */
  depth?: number;
  /** A row that survives any query ("None", "New collection…"). */
  alwaysVisible?: boolean;
  /** Position in the rendered list, for the stagger. */
  index?: number;
  rowCount?: number;
  children?: ReactNode;
}

export function ComboboxItem({
  value,
  label,
  disabled = false,
  depth = 1,
  alwaysVisible = false,
  index = 0,
  rowCount = 1,
  children,
}: ComboboxItemProps) {
  const {
    value: selected,
    select,
    activeId,
    setActiveId,
    highlightedId,
    setHighlightedId,
    registerItem,
    unregisterItem,
    reduced,
    query,
  } = useCombobox();
  const id = useId();
  const text = label ?? (typeof children === "string" ? children : value);
  const isSelected = selected === value;
  const isActive = activeId === id;
  const needle = query.trim().toLocaleLowerCase();
  // Base UI filters the items it is given; here the rows know their own label.
  const matches = alwaysVisible || needle === "" || text.toLocaleLowerCase().includes(needle);
  // One lit row: the pointer's row while it rests on the list, else the key's.
  const lit = (highlightedId ?? (isActive ? id : null)) === id && !disabled && matches;

  useEffect(() => {
    if (!matches) {
      unregisterItem(id);
      return;
    }
    registerItem({ id, value, label: text, disabled, alwaysVisible });
    return () => unregisterItem(id);
  }, [alwaysVisible, disabled, id, matches, registerItem, text, unregisterItem, value]);

  const step = comboboxStaggerStep(rowCount);

  if (!matches) return null;

  return (
    <div
      id={id}
      role="option"
      aria-selected={isSelected}
      aria-disabled={disabled || undefined}
      data-highlighted={lit ? "" : undefined}
      onPointerEnter={() => {
        if (disabled) return;
        setHighlightedId(id);
        setActiveId(id);
      }}
      onPointerLeave={() => {
        setHighlightedId(null);
        setActiveId(null);
      }}
      onPointerDown={(event) => {
        // Keep the field focused, so the list does not blur shut before the pick.
        event.preventDefault();
      }}
      onClick={() => {
        if (!disabled) select(value);
      }}
      className={cn(
        "relative flex min-h-8 cursor-pointer items-center gap-2 rounded-control py-1 text-sm transition-colors duration-[120ms]",
        isSelected ? "text-ink" : "text-ink-2",
        disabled ? "cursor-not-allowed opacity-45" : "hover:text-ink",
        "max-sm:min-h-11",
      )}
      style={{ paddingLeft: `${6 + (depth - 1) * 12}px`, paddingRight: "6px" }}
    >
      {lit ? (
        <m.span
          aria-hidden="true"
          layoutId="combobox-highlight"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{
            layout: COMBOBOX_HIGHLIGHT_SPRING,
            // CSS's `ease`, as the docs specify for the highlight's own fade.
            opacity: {
              duration: COMBOBOX_HIGHLIGHT_FADE_MS / 1000,
              ease: [0.25, 0.1, 0.25, 1],
            },
          }}
          className="absolute inset-0 rounded-control bg-hover"
        />
      ) : null}
      <m.span
        className="relative flex min-w-0 flex-1 items-center"
        initial={reduced ? { opacity: 0 } : { opacity: 0, x: 8, filter: "blur(4px)" }}
        animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
        transition={{
          ...COMBOBOX_ROW_TRANSITION,
          delay: reduced ? 0 : Math.min(index, COMBOBOX_MAX_STAGGER_INDEX) * step,
        }}
      >
        <span className="truncate">{children ?? text}</span>
      </m.span>
      {isSelected ? <ComboboxItemIndicator /> : null}
    </div>
  );
}

/** The chosen row's check: it draws its stroke rather than appearing. */
export function ComboboxItemIndicator() {
  const { reduced } = useCombobox();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className="relative h-3.5 w-3.5 shrink-0 text-accent"
    >
      <m.path
        d="M20 6 9 17l-5-5"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduced ? { opacity: 0 } : { opacity: 0, pathLength: 0 }}
        animate={{ opacity: 1, pathLength: 1 }}
        transition={COMBOBOX_CHECK_TRANSITION}
      />
    </svg>
  );
}
