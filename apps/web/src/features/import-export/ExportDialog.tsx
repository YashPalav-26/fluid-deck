/**
 * IMPORT-006/007 + M9-020..022 - export dialog.
 *
 * Scopes: everything, the active filter/search view, the ticked resources, or one
 * collection. The filter and selected scopes are disabled when they cannot mean
 * anything (no criteria, zero matches, zero selection), so an export never silently
 * widens to the whole library. HTML/Markdown/CSV builders load lazily so the entry
 * chunk carries only the JSON path.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ViewState } from "@fluid-deck/core";
import { db as defaultDatabase } from "../../persistence/db.ts";
import type { FluidDeckDatabase } from "../../persistence/db.ts";
import { useToast } from "../../contexts/toast.tsx";
import { exportJson } from "../../export/json.ts";
import { countExportScope, viewHasCriteria } from "../../export/source.ts";
import type { ExportFile, ExportScope } from "../../export/source.ts";
import { downloadExport } from "../../export/source.ts";
import { listCollections } from "../../repositories/collections.ts";
import { setPreference } from "../../repositories/preferences.ts";
import { LAST_BACKUP_PREFERENCE } from "../../services/backup.ts";
import { DialogShell } from "../dialogs/DialogShell.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { AnimatedSelect } from "../../components/ui/Select.tsx";

type ScopeKind = "all" | "filter" | "selected" | "collection";
type Format = "json" | "html" | "markdown" | "csv";

const FORMATS: Array<{ value: Format; label: string }> = [
  { value: "json", label: "JSON (full fidelity)" },
  { value: "html", label: "HTML bookmarks" },
  { value: "markdown", label: "Markdown" },
  { value: "csv", label: "CSV" },
];

interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Injectable for tests; defaults to the app database. */
  database?: FluidDeckDatabase;
  /** The active URL view state; without it the filter scope is unavailable. */
  view?: ViewState;
  /** Resources ticked in the grid; without them the selected scope is unavailable. */
  selectedIds?: readonly string[];
  /** Which scope to preselect (e.g. the grid's "Export selected…" button). */
  initialScope?: ScopeKind;
}

export function ExportDialog({
  open,
  onOpenChange,
  database = defaultDatabase,
  view,
  selectedIds,
  initialScope = "all",
}: ExportDialogProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<ScopeKind>(initialScope);
  const [format, setFormat] = useState<Format>("json");
  const [includeThumbnails, setIncludeThumbnails] = useState(false);
  const [includeNotes, setIncludeNotes] = useState(true);
  const [includeArchives, setIncludeArchives] = useState(false);
  const [flattenCollections, setFlattenCollections] = useState(false);
  const [collectionId, setCollectionId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const selectedCount = selectedIds?.length ?? 0;
  const filterCriteria = view !== undefined && viewHasCriteria(view);

  useEffect(() => {
    if (open) setKind(initialScope);
  }, [open, initialScope]);

  const collections = useQuery({
    queryKey: ["collections"],
    queryFn: () => listCollections(database),
    enabled: open,
  });

  const filterCount = useQuery({
    queryKey: ["export-count", "filter", view ?? null],
    queryFn: () => countExportScope(database, { kind: "filter", view: view! }),
    enabled: open && filterCriteria,
  });

  const run = useMutation({
    mutationFn: async () => {
      let scope: ExportScope;
      if (kind === "all") scope = { kind: "all" };
      else if (kind === "collection") scope = { kind: "collection", collectionId };
      else if (kind === "selected") scope = { kind: "selected", resourceIds: selectedIds ?? [] };
      else {
        if (!view || !viewHasCriteria(view)) {
          throw new Error("No search or filters are active, so there is nothing to narrow.");
        }
        scope = { kind: "filter", view };
      }
      let file: ExportFile;
      if (format === "json") {
        file = await exportJson(database, scope, { includeArchives });
      } else {
        const { exportHtml, exportMarkdown, exportCsv } = await import("../../export/formats.ts");
        const options = { includeThumbnails, includeNotes, flattenCollections };
        file =
          format === "html"
            ? await exportHtml(database, scope, options)
            : format === "markdown"
              ? await exportMarkdown(database, scope, options)
              : await exportCsv(database, scope, options);
      }
      downloadExport(file);
      // A finished download is the only proof the user holds an off-device copy.
      try {
        await setPreference(database, LAST_BACKUP_PREFERENCE, new Date().toISOString());
      } catch {
        // The file is already on disk; a preference failure must not fail the export.
      }
      return { ...file.meta, format };
    },
    onSuccess: (meta) => {
      pushToast(`Exported ${meta.resourceCount} resources as ${meta.format}`);
      void queryClient.invalidateQueries({ queryKey: ["prefs"] });
    },
    onError: (cause) => setError(cause instanceof Error ? cause.message : "Export failed"),
  });

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && run.isPending) return;
    onOpenChange(nextOpen);
    if (!nextOpen) {
      setKind("all");
      setFormat("json");
      setIncludeThumbnails(false);
      setIncludeNotes(true);
      setIncludeArchives(false);
      setFlattenCollections(false);
      setCollectionId("");
      setError(null);
    }
  }

  const filterEmpty = filterCount.isSuccess && filterCount.data === 0;
  const scopeBlocked =
    (kind === "collection" && collectionId === "") ||
    (kind === "filter" &&
      (!filterCriteria || filterCount.isLoading || filterCount.isError || filterEmpty)) ||
    (kind === "selected" && selectedCount === 0);

  return (
    <DialogShell
      open={open}
      onOpenChange={handleOpenChange}
      title="Export library"
      description="Download the library as JSON, HTML bookmarks, Markdown or CSV. Trashed items are never included."
    >
      <div className="space-y-4">
        {error ? (
          <p
            role="alert"
            className="rounded-control border border-danger/40 bg-danger-soft p-2 text-sm text-danger"
          >
            {error}
          </p>
        ) : null}
        {run.isPending ? (
          <p role="status" aria-live="polite" className="text-sm text-ink-3">
            Exporting your library…
          </p>
        ) : null}
        <fieldset className="space-y-2">
          <legend className="pb-1 text-xs font-medium text-ink-3">What to export</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="export-scope"
              checked={kind === "all"}
              onChange={() => setKind("all")}
            />
            Everything
          </label>
          <div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="export-scope"
                checked={kind === "filter"}
                disabled={!filterCriteria}
                onChange={() => setKind("filter")}
              />
              Current filter
              {filterCriteria ? ` (${filterCount.data ?? "…"})` : ""}
            </label>
            {!filterCriteria ? (
              <span className="ml-6 block text-xs text-ink-3">
                No search or filters are active.
              </span>
            ) : null}
            {filterCriteria && filterCount.isError ? (
              <span className="ml-6 block text-xs text-danger">
                Could not count matches:{" "}
                {filterCount.error instanceof Error ? filterCount.error.message : "unknown error"}
              </span>
            ) : null}
            {filterEmpty ? (
              <span className="ml-6 block text-xs text-ink-3">
                No resources match the current filter.
              </span>
            ) : null}
          </div>
          <div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="export-scope"
                checked={kind === "selected"}
                disabled={selectedCount === 0}
                onChange={() => setKind("selected")}
              />
              Selected resources ({selectedCount})
            </label>
            {selectedCount === 0 ? (
              <span className="ml-6 block text-xs text-ink-3">
                Tick resources in the library to select them.
              </span>
            ) : null}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="export-scope"
              checked={kind === "collection"}
              onChange={() => setKind("collection")}
            />
            One collection
          </label>
        </fieldset>

        {kind === "collection" ? (
          <div className="text-sm">
            <span>Collection</span>
            <AnimatedSelect
              label="Collection"
              className="mt-1"
              value={collectionId}
              onChange={setCollectionId}
              options={[
                { value: "", label: "Choose a collection" },
                ...(collections.data ?? []).map((collection) => ({
                  value: collection.id,
                  label: collection.name,
                })),
              ]}
            />
            {collections.isSuccess && collections.data.length === 0 ? (
              <span className="mt-1 block text-xs text-ink-3">No collections yet.</span>
            ) : null}
          </div>
        ) : null}

        <div className="text-sm">
          <span>Format</span>
          <AnimatedSelect
            label="Format"
            className="mt-1"
            value={format}
            onChange={(next) => setFormat(next as Format)}
            options={FORMATS.map((option) => ({ value: option.value, label: option.label }))}
          />
        </div>

        <div className="space-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeThumbnails}
              onChange={(event) => setIncludeThumbnails(event.target.checked)}
            />
            Include thumbnails
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeNotes}
              disabled={format !== "markdown"}
              onChange={(event) => setIncludeNotes(event.target.checked)}
            />
            Include notes (Markdown only)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeArchives}
              disabled={format !== "json"}
              onChange={(event) => setIncludeArchives(event.target.checked)}
            />
            Include offline HTML snapshots
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={flattenCollections}
              disabled={format === "json"}
              onChange={(event) => setFlattenCollections(event.target.checked)}
            />
            Flatten collections (HTML, Markdown, CSV)
          </label>
          {format === "json" ? (
            <span className="ml-6 block text-xs text-ink-3">
              JSON keeps the collection tree so a re-import restores it.
            </span>
          ) : null}
        </div>

        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            onClick={() => handleOpenChange(false)}
            disabled={run.isPending}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => run.mutate()}
            disabled={run.isPending || scopeBlocked}
          >
            {run.isPending ? "Exporting." : "Export file"}
          </Button>
        </div>
      </div>
    </DialogShell>
  );
}
