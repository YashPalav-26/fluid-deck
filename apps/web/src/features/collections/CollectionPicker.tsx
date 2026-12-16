/** Shared collection picker: each click commits immediately (no Apply step), and rows stay a checkbox set. */
import { useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { useToast } from "../../contexts/toast.tsx";
import {
  useAssignCollection,
  useCollections,
  useCreateCollectionAndAssign,
  useResourceCollectionIds,
} from "../../hooks/queries.ts";
import { summarizeAssignment } from "../../services/assignments.ts";
import {
  COMBOBOX_HIGHLIGHT_SPRING,
  COMBOBOX_MAX_STAGGER_INDEX,
  COMBOBOX_ROW_TRANSITION,
  comboboxStaggerStep,
} from "../../components/ui/animate/combobox.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/Input.tsx";
import { pickerRows, planQuickCreate, planToggle } from "./collection-picker.ts";

interface CollectionPickerProps {
  resourceIds: readonly string[];
  onDone?: () => void;
}

/** 33ms apart, closer past ten rows so a long list does not wait. */
function staggerStep(rowCount: number): number {
  return comboboxStaggerStep(rowCount);
}

export function CollectionPicker({ resourceIds, onDone }: CollectionPickerProps) {
  const collections = useCollections();
  const membership = useResourceCollectionIds(resourceIds);
  const assign = useAssignCollection();
  const createAndAssign = useCreateCollectionAndAssign();
  const { pushToast } = useToast();
  const [name, setName] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const reduce = useReducedMotion();
  const listRef = useRef<HTMLUListElement>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  const byId = useMemo(
    () => new Map((collections.data ?? []).map((collection) => [collection.id, collection.name])),
    [collections.data],
  );
  const memberIds = useMemo(() => new Set(membership.data ?? []), [membership.data]);
  const rows = pickerRows(collections.data ?? [], memberIds);
  const pending = assign.isPending || createAndAssign.isPending;

  const query = filter.trim().toLocaleLowerCase();
  const visibleRows = query
    ? rows.filter((row) => row.name.toLocaleLowerCase().includes(query))
    : rows;
  const step = staggerStep(visibleRows.length);

  // Built per render so the stagger follows the row count, not a constant.
  const rowVariants = useMemo(
    () => ({
      hidden: { opacity: 0, x: 8, filter: "blur(4px)" },
      show: (index: number) => ({
        opacity: 1,
        x: 0,
        filter: "blur(0px)",
        transition: {
          ...COMBOBOX_ROW_TRANSITION,
          delay: Math.min(index, COMBOBOX_MAX_STAGGER_INDEX) * step,
        },
      }),
    }),
    [step],
  );

  const label = (collectionId: string) => byId.get(collectionId) ?? "that collection";

  const toggle = (collectionId: string) => {
    const plan = planToggle(memberIds, collectionId);
    assign.mutate(
      { ids: resourceIds, collectionId, mode: plan.action },
      {
        onSuccess: (results) => {
          pushToast(summarizeAssignment(results, label(collectionId)));
          onDone?.();
        },
        onError: () => pushToast(`Could not update "${label(collectionId)}"`),
      },
    );
  };

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    const plan = planQuickCreate(name, collections.data ?? []);
    if (plan.kind === "empty") {
      setError("Name a collection first.");
      return;
    }
    setError(null);

    if (plan.kind === "reuse") {
      // Same name already at the root: filing into it is what the user meant.
      assign.mutate(
        { ids: resourceIds, collectionId: plan.collection.id, mode: "add" },
        {
          onSuccess: (results) => {
            pushToast(summarizeAssignment(results, plan.collection.name));
            setName("");
            onDone?.();
          },
          onError: () => pushToast(`Could not update "${plan.collection.name}"`),
        },
      );
      return;
    }

    createAndAssign.mutate(
      { ids: resourceIds, name: plan.name },
      {
        onSuccess: ({ collection, results }) => {
          pushToast(summarizeAssignment(results, collection.name));
          setName("");
          onDone?.();
        },
        onError: () => pushToast(`Could not create "${plan.name}"`),
      },
    );
  };

  // Arrow keys walk the visible rows, matching the combobox contract.
  const moveFocus = (offset: number) => {
    const boxes = [
      ...(listRef.current?.querySelectorAll<HTMLInputElement>(
        'input[type="checkbox"]:not(:disabled)',
      ) ?? []),
    ];
    if (boxes.length === 0) return;
    const current = boxes.indexOf(document.activeElement as HTMLInputElement);
    const next = current === -1 ? 0 : Math.min(boxes.length - 1, Math.max(0, current + offset));
    boxes[next]?.focus();
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-ink-3">
        {resourceIds.length === 1
          ? "Add to a collection"
          : `Add ${resourceIds.length} resources to a collection`}
      </p>

      {rows.length === 0 ? (
        <p className="text-xs text-ink-3">No collections yet — name one below.</p>
      ) : (
        <>
          <Input
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                moveFocus(0);
              } else if (event.key === "Escape" && filter !== "") {
                event.preventDefault();
                setFilter("");
              }
            }}
            placeholder="Filter collections"
            aria-label="Filter collections"
            className="h-8 max-sm:h-11"
            disabled={pending}
          />

          {visibleRows.length === 0 ? (
            <p className="text-xs text-ink-3">No collection matches that filter.</p>
          ) : (
            <m.ul
              ref={listRef}
              role="group"
              aria-label="Collections"
              initial={reduce ? undefined : "hidden"}
              animate={reduce ? undefined : "show"}
              className="max-h-56 space-y-px overflow-y-auto"
            >
              {visibleRows.map((row, index) => (
                <m.li key={row.id} variants={reduce ? undefined : rowVariants} custom={index}>
                  <label
                    onPointerEnter={() => setHovered(row.id)}
                    onPointerLeave={() =>
                      setHovered((current) => (current === row.id ? null : current))
                    }
                    className="relative flex min-h-8 cursor-pointer items-center gap-2 rounded-control py-1 pr-1.5 text-sm text-ink transition-colors duration-[120ms] max-sm:min-h-11"
                    style={{ paddingLeft: `${6 + (row.depth - 1) * 12}px` }}
                  >
                    {hovered === row.id && !reduce ? (
                      <m.span
                        aria-hidden="true"
                        layoutId="collection-picker-highlight"
                        transition={COMBOBOX_HIGHLIGHT_SPRING}
                        className="absolute inset-0 rounded-control bg-hover"
                      />
                    ) : null}
                    <input
                      type="checkbox"
                      checked={row.selected}
                      disabled={pending}
                      onChange={() => toggle(row.id)}
                      onKeyDown={(event) => {
                        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                          event.preventDefault();
                          moveFocus(event.key === "ArrowDown" ? 1 : -1);
                        }
                      }}
                      className="relative h-3.5 w-3.5 shrink-0 accent-[var(--accent)]"
                    />
                    <span className="relative truncate">{row.name}</span>
                  </label>
                </m.li>
              ))}
            </m.ul>
          )}
        </>
      )}

      <form onSubmit={handleCreate} className="space-y-1.5 border-t border-line pt-2">
        <div className="flex items-center gap-1.5">
          <Input
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (error) setError(null);
            }}
            placeholder="New collection"
            aria-label="New collection name"
            className="h-8 max-sm:h-11"
            disabled={pending}
          />
          <Button type="submit" variant="secondary" size="sm" disabled={pending}>
            Create
          </Button>
        </div>
        {error ? (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        ) : null}
      </form>
    </div>
  );
}
