/**
 * Manual "Add resource" — a URL typed by hand, filed into a collection with
 * tags, at creation.
 *
 * Writes go through `useCreateResource`, which is `createResourceWithMembers`:
 * resource, membership rows and tag usage counts commit in one transaction.
 * A URL that already exists is not an error — the repository returns the
 * existing row, and the dialog files that row into the chosen collection
 * instead of pretending it added a second copy.
 *
 * The collection field is Animate UI's combobox
 * (`components/ui/animate/combobox.tsx`): a searchable list with the popup's
 * 0.9 scale + blur entrance, the rows' 33ms × √(10 / n) stagger, one gliding
 * highlight and a check that draws itself.
 *
 * A visually hidden native `<select aria-label="Collection">` stays in sync
 * with it, so the field is still a plain select for a browser or an automation
 * that asks for one — `dialog.getByLabel("Collection").selectOption(…)` keeps
 * working, and picking there updates the combobox.
 */
import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { RESOURCE_TYPES, type ResourceType } from "@fluid-deck/core";
import {
  useAssignCollection,
  useCollections,
  useCreateCollection,
  useCreateResource,
} from "../../hooks/queries.ts";
import { useToast } from "../../contexts/toast.tsx";
import { collectionOptions } from "../collections/tree.ts";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
} from "../../components/ui/animate/combobox.tsx";
import { planQuickCreate } from "../collections/collection-picker.ts";
import { summarizeAssignment } from "../../services/assignments.ts";
import { describeWriteFailure } from "../../services/storage.ts";
import { fireBurst } from "../../components/ParticleBurst.tsx";
import { DialogShell } from "../dialogs/DialogShell.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/Input.tsx";
import {
  buildResourceDraft,
  EMPTY_RESOURCE_FORM,
  NEW_COLLECTION,
  resolveCollectionId,
  type ResourceFormValues,
} from "./manualResource.ts";

const SELECT_CLASS =
  "h-9 w-full rounded-control border border-line-field bg-surface px-2.5 text-sm text-ink max-sm:h-11 " +
  "transition-[border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.2,0,0,1)] " +
  "hover:border-ink-3 focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-accent/20 focus-visible:outline-none";

interface AddResourceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The rows; the items filter themselves against the field's query. */
function CollectionOptions({
  options,
}: {
  options: { id: string; label: string; depth: number }[];
}) {
  const rows = options.length + 2;

  return (
    <>
      <ComboboxList>
        <ComboboxItem value="" index={0} rowCount={rows} label="None" alwaysVisible>
          None
        </ComboboxItem>
        {options.map((option, index) => (
          <ComboboxItem
            key={option.id}
            value={option.id}
            index={index + 1}
            rowCount={rows}
            depth={option.depth}
            label={option.label}
          >
            {option.label}
          </ComboboxItem>
        ))}
        <ComboboxItem
          value={NEW_COLLECTION}
          index={options.length + 1}
          rowCount={rows}
          label="New collection…"
          alwaysVisible
        >
          New collection…
        </ComboboxItem>
      </ComboboxList>
      <ComboboxEmpty>No collection matches that name.</ComboboxEmpty>
    </>
  );
}

export function AddResourceDialog({ open, onOpenChange }: AddResourceDialogProps) {
  const collections = useCollections();
  const createResource = useCreateResource();
  const createCollection = useCreateCollection();
  const assign = useAssignCollection();
  const { pushToast } = useToast();
  const [values, setValues] = useState<ResourceFormValues>(EMPTY_RESOURCE_FORM);
  const [collectionChoice, setCollectionChoice] = useState("");
  const [newCollectionName, setNewCollectionName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const fieldId = useId();

  const options = collectionOptions(collections.data ?? []);
  // `collectionOptions` indents with "— " per level; that prefix is the depth.
  const flatOptions = options.map((option) => ({
    id: option.id,
    label: option.label.replace(/^(— )+/, ""),
    depth: (option.label.match(/— /g)?.length ?? 0) + 1,
  }));
  // The field's text. The list is unmounted while closed, so the label of the
  // current choice — including one set through the mirrored select — is decided
  // here.
  const choiceLabel =
    collectionChoice === NEW_COLLECTION
      ? "New collection…"
      : collectionChoice === ""
        ? "None"
        : (flatOptions.find((option) => option.id === collectionChoice)?.label ?? "");

  // The dialog keeps its state while closed; adopt a clean form on each open.
  useEffect(() => {
    if (!open) return;
    setValues(EMPTY_RESOURCE_FORM);
    setCollectionChoice("");
    setNewCollectionName("");
    setError(null);
    setPending(false);
  }, [open]);

  const update = <K extends keyof ResourceFormValues>(key: K, value: ResourceFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    if (error) setError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const draft = buildResourceDraft(values);
    if ("error" in draft) {
      setError(draft.error);
      return;
    }

    setPending(true);
    setError(null);
    try {
      let createdId: string | null = null;
      if (collectionChoice === NEW_COLLECTION) {
        const plan = planQuickCreate(newCollectionName, collections.data ?? []);
        if (plan.kind === "empty") {
          setError("Name the new collection, or pick an existing one.");
          return;
        }
        createdId =
          plan.kind === "reuse"
            ? plan.collection.id
            : (await createCollection.mutateAsync({ name: plan.name })).collection.id;
      }

      const collectionId = resolveCollectionId(collectionChoice, createdId);
      const collectionName = collectionId
        ? (collections.data ?? []).find((collection) => collection.id === collectionId)?.name
        : undefined;
      const label = collectionName ?? newCollectionName.trim();

      const result = await createResource.mutateAsync({
        input: draft.input,
        collectionIds: collectionId ? [collectionId] : [],
        tagNames: draft.tagNames,
      });

      if (result.duplicate) {
        if (collectionId) {
          const results = await assign.mutateAsync({
            ids: [result.resource.id],
            collectionId,
            mode: "add",
          });
          pushToast(summarizeAssignment(results, label || "the collection"));
        } else {
          pushToast("That URL is already in your library");
        }
      } else {
        pushToast(
          label
            ? `Added “${result.resource.title}” to “${label}”`
            : `Added “${result.resource.title}”`,
        );
      }
      // A completed save, not a keystroke or a hover.
      fireBurst();
      onOpenChange(false);
    } catch (caught) {
      // A full disk is a state the user can fix, not a broken form.
      setError(
        describeWriteFailure(
          caught instanceof Error ? caught.message : "Could not add the resource",
          caught,
        ),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      title="Add resource"
      description="Paste a link to file it yourself, without the extension."
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
        <label htmlFor={`${fieldId}-url`} className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-ink-3">URL</span>
          <Input
            id={`${fieldId}-url`}
            type="url"
            value={values.url}
            onChange={(event) => update("url", event.target.value)}
            placeholder="https://example.com/page"
            required
            autoFocus
            className="placeholder:text-ink-3"
            disabled={pending}
          />
        </label>

        <label htmlFor={`${fieldId}-title`} className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-ink-3">Title</span>
          <Input
            id={`${fieldId}-title`}
            type="text"
            value={values.title}
            onChange={(event) => update("title", event.target.value)}
            placeholder="Defaults to the URL"
            disabled={pending}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-ink-3">Type</span>
            <select
              aria-label="Type"
              value={values.type}
              onChange={(event) => update("type", event.target.value as ResourceType)}
              className={SELECT_CLASS}
              disabled={pending}
            >
              {RESOURCE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-ink-3">Collection</span>
            <Combobox
              value={collectionChoice}
              selectedLabel={choiceLabel}
              onSelect={(next) => {
                setCollectionChoice(next);
                if (error) setError(null);
              }}
            >
              <ComboboxInput label="File into" placeholder="None" disabled={pending} />
              <ComboboxPopup>
                <CollectionOptions options={flatOptions} />
              </ComboboxPopup>
            </Combobox>
            {/* The compatibility mirror: same value, same options, no tab stop
                and no accessible tree — the combobox is the control a person
                uses, this select is the one an automation can drive. */}
            <select
              aria-label="Collection"
              value={collectionChoice}
              onChange={(event) => setCollectionChoice(event.target.value)}
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
              disabled={pending}
            >
              <option value="">None</option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
              <option value={NEW_COLLECTION}>New collection…</option>
            </select>
          </div>
        </div>

        {collectionChoice === NEW_COLLECTION ? (
          <label htmlFor={`${fieldId}-new-collection`} className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-ink-3">New collection name</span>
            <Input
              id={`${fieldId}-new-collection`}
              type="text"
              value={newCollectionName}
              onChange={(event) => setNewCollectionName(event.target.value)}
              placeholder="AI Tools"
              disabled={pending}
            />
          </label>
        ) : null}

        <label htmlFor={`${fieldId}-tags`} className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-ink-3">Tags</span>
          <Input
            id={`${fieldId}-tags`}
            type="text"
            value={values.tags}
            onChange={(event) => update("tags", event.target.value)}
            placeholder="Comma separated"
            disabled={pending}
          />
        </label>

        <label htmlFor={`${fieldId}-notes`} className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-ink-3">Notes</span>
          <textarea
            id={`${fieldId}-notes`}
            value={values.notes}
            onChange={(event) => update("notes", event.target.value)}
            rows={2}
            className="w-full rounded-control border border-line-field bg-surface px-2.5 py-2 text-sm text-ink transition-[border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.2,0,0,1)] hover:border-ink-3 focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-accent/20 focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-raised"
            disabled={pending}
          />
        </label>

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Adding…" : "Add resource"}
          </Button>
        </div>
      </form>
    </DialogShell>
  );
}
