/** Export dialog that disables impossible scopes so exports never widen silently; non-JSON builders load lazily. */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ViewState } from "@fluid-deck/core";
import { db as defaultDatabase } from "../../persistence/db.ts";
import type { FluidDeckDatabase } from "../../persistence/db.ts";
import { useToast } from "../../contexts/toast.tsx";
import {
  EXPORT_CHECKSUM_MAX_BYTES,
  EXPORT_LARGE_WARNING_BYTES,
  estimateExportBytes,
  exportJson,
} from "../../export/json.ts";
import { countExportScope, viewHasCriteria } from "../../export/source.ts";
import type { ExportFile, ExportScope } from "../../export/source.ts";
import { downloadExport } from "../../export/source.ts";
import { listCollections } from "../../repositories/collections.ts";
import { setPreference } from "../../repositories/preferences.ts";
import { LAST_BACKUP_PREFERENCE } from "../../services/backup.ts";
import { formatBytes } from "../../services/storage.ts";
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
  database?: FluidDeckDatabase;
  view?: ViewState;
  selectedIds?: readonly string[];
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
  const [includeCapturedThumbnails, setIncludeCapturedThumbnails] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(true);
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

  // Null means the current scope is incomplete; the export button is disabled too.
  const previewScope: ExportScope | null =
    kind === "all"
      ? { kind: "all" }
      : kind === "collection"
        ? collectionId === ""
          ? null
          : { kind: "collection", collectionId }
        : kind === "selected"
          ? selectedCount === 0
            ? null
            : { kind: "selected", resourceIds: selectedIds ?? [] }
          : view && viewHasCriteria(view)
            ? { kind: "filter", view }
            : null;
  const sizeEstimate = useQuery({
    queryKey: ["export-size", format, previewScope, includeCapturedThumbnails],
    queryFn: () =>
      estimateExportBytes(database, previewScope!, {
        includeThumbnails: includeCapturedThumbnails,
      }),
    enabled: open && format === "json" && previewScope !== null,
    staleTime: 0,
  });

  const run = useMutation({
    mutationFn: async () => {
      if (previewScope === null) {
        throw new Error("No search or filters are active, so there is nothing to narrow.");
      }
      const scope = previewScope;
      let file: ExportFile;
      if (format === "json") {
        file = await exportJson(database, scope, { includeThumbnails: includeCapturedThumbnails });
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
      setIncludeCapturedThumbnails(true);
      setIncludeNotes(true);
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
          {format === "json" ? (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={includeCapturedThumbnails}
                onChange={(event) => setIncludeCapturedThumbnails(event.target.checked)}
              />
              Include captured thumbnails
            </label>
          ) : null}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeThumbnails}
              disabled={format === "json"}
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
              checked={flattenCollections}
              disabled={format === "json"}
              onChange={(event) => setFlattenCollections(event.target.checked)}
            />
            Flatten collections (HTML, Markdown, CSV)
          </label>
          {format === "json" ? (
            <span className="ml-6 block text-xs text-ink-3">
              JSON keeps the collection tree and captured thumbnails, so a re-import restores them
              exactly. HTML, Markdown and CSV cannot embed local screenshots.
            </span>
          ) : null}
        </div>

        {format === "json" && sizeEstimate.data ? (
          <div className="space-y-1 text-xs text-ink-3" data-testid="export-size">
            <p role="status" aria-live="polite">
              Estimated backup size: ~{formatBytes(sizeEstimate.data.bytes)}
            </p>
            {sizeEstimate.data.bytes > EXPORT_LARGE_WARNING_BYTES ? (
              <p className="rounded-control border border-line bg-raised p-2 text-ink-2">
                This backup is large (~{formatBytes(sizeEstimate.data.bytes)}). Uncheck “Include
                captured thumbnails” for a smaller metadata-only backup.
              </p>
            ) : null}
            {sizeEstimate.data.bytes > EXPORT_CHECKSUM_MAX_BYTES ? (
              <p className="text-ink-2">
                The SHA-256 checksum will be omitted for this very large file (size limit).
              </p>
            ) : null}
          </div>
        ) : null}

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
