/**
 * The collection picker — the one surface that files resources into collections.
 *
 * It is used by the inbox rows, the library card/row menus and the selection
 * bar, so all three write through `useAssignCollection` (which wraps the
 * transactional `assignResources`) and all three can quick-create a collection
 * inline. Ticking adds a membership, unticking removes it: membership is a set,
 * and removing one never touches the resource itself.
 *
 * Each click commits immediately and reports what happened. There is no
 * "Apply" step because a pending batch that the user forgets to apply is how a
 * resource silently ends up unfiled.
 */
import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useToast } from "../../contexts/toast.tsx";
import {
  useAssignCollection,
  useCollections,
  useCreateCollectionAndAssign,
  useResourceCollectionIds,
} from "../../hooks/queries.ts";
import { summarizeAssignment } from "../../services/assignments.ts";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/Input.tsx";
import { pickerRows, planQuickCreate, planToggle } from "./collection-picker.ts";

interface CollectionPickerProps {
  resourceIds: readonly string[];
  /** Called after a successful change, so a popover can close itself. */
  onDone?: () => void;
}

export function CollectionPicker({ resourceIds, onDone }: CollectionPickerProps) {
  const collections = useCollections();
  const membership = useResourceCollectionIds(resourceIds);
  const assign = useAssignCollection();
  const createAndAssign = useCreateCollectionAndAssign();
  const { pushToast } = useToast();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const byId = useMemo(
    () => new Map((collections.data ?? []).map((collection) => [collection.id, collection.name])),
    [collections.data],
  );
  const memberIds = useMemo(() => new Set(membership.data ?? []), [membership.data]);
  const rows = pickerRows(collections.data ?? [], memberIds);
  const pending = assign.isPending || createAndAssign.isPending;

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
        <ul role="group" aria-label="Collections" className="max-h-56 space-y-px overflow-y-auto">
          {rows.map((row) => (
            <li key={row.id}>
              <label
                className="flex min-h-8 cursor-pointer items-center gap-2 rounded-control py-1 pr-1.5 text-sm text-ink transition-colors duration-[120ms] hover:bg-hover max-sm:min-h-11"
                style={{ paddingLeft: `${6 + (row.depth - 1) * 12}px` }}
              >
                <input
                  type="checkbox"
                  checked={row.selected}
                  disabled={pending}
                  onChange={() => toggle(row.id)}
                  className="h-3.5 w-3.5 shrink-0 accent-[var(--accent)]"
                />
                <span className="truncate">{row.name}</span>
              </label>
            </li>
          ))}
        </ul>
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
