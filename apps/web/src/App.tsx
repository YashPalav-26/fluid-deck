/**
 * UI-001/UI-002/UI-003 shell + M5 additions (UI-005 palette, UI-008 inbox,
 * UI-010 settings) + UI-004 search. Single-route app: content is the grid,
 * the collections index, inbox, or settings depending on the `view` URL param
 * (`?view=trash|inbox|settings|collections`).
 *
 * Search routing rule: a non-empty `q` goes through the faceted Search
 * Service; an empty `q` stays on the lighter browse query, because the
 * faceted path recomputes facet counts over every candidate (~1.4-2.9s at
 * 10k) and would regress plain browsing.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AppShell } from "./components/AppShell.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { PageTitle } from "./components/PageTitle.tsx";
import { ResourceGrid } from "./features/library/ResourceGrid.tsx";
import { LibraryToolbar } from "./features/library/LibraryToolbar.tsx";
import { SelectionBar } from "./features/library/SelectionBar.tsx";
import { CollectionsPage } from "./features/collections/CollectionsPage.tsx";
import { InboxPage } from "./features/inbox/InboxPage.tsx";
import { SettingsPage } from "./features/settings/SettingsPage.tsx";
import { CommandPalette } from "./features/palette/CommandPalette.tsx";
import { ExportDialog } from "./features/import-export/ExportDialog.tsx";
import { ImportDialog } from "./features/import-export/ImportDialog.tsx";
import { AddResourceDialog } from "./features/library/AddResourceDialog.tsx";
import { TrashViewActions } from "./features/trash/TrashActions.tsx";
import { ReaderView } from "./features/reader/ReaderView.tsx";
import {
  CollectionDialogs,
  useCollectionDialogs,
} from "./features/collections/collection-dialogs.tsx";
import { SearchInput } from "./features/search/SearchInput.tsx";
import { SearchFilters } from "./features/search/SearchFilters.tsx";
import { SearchStatus } from "./features/search/SearchStatus.tsx";
import { isEditableTarget } from "./features/search/search-shortcuts.ts";
import { useViewState } from "./hooks/useViewState.ts";
import { useSearchIndex } from "./hooks/search-index.ts";
import { useInstallPrompt } from "./hooks/useInstallPrompt.ts";
import {
  useAssignTag,
  useCollections,
  useDomains,
  useLoadSampleLibrary,
  useMarkOpened,
  useResources,
  useRestoreResource,
  useSearchResults,
  useTags,
  useTrashResource,
} from "./hooks/queries.ts";
import { useToast } from "./contexts/toast.tsx";
import { useTheme } from "./contexts/theme.tsx";
import { useShell } from "./contexts/shell.tsx";
import { Button } from "./components/ui/Button.tsx";
import { db, getDbLifecycle, subscribeDbLifecycle } from "./persistence/db.ts";
import type { DbLifecycle } from "./persistence/db.ts";
import type { IntegrityReport } from "./persistence/integrity.ts";
import { getPreference } from "./repositories/preferences.ts";
import {
  BACKUP_REMINDER_SESSION_KEY,
  LAST_BACKUP_PREFERENCE,
  backupMessage,
  backupNeedsReminder,
  backupStatus,
} from "./services/backup.ts";
import { isShareLanding, parseSharedPayload, saveSharedResource } from "./services/share-target.ts";
import { syncResource } from "./services/search.ts";
import { invalidateResourceQueries } from "./hooks/queries.ts";

export function App({ integrity }: { integrity: IntegrityReport | null }) {
  const route = useViewState();
  const { viewMode, setViewMode } = useShell();
  const query = route.view.q;
  const searching = query.trim() !== "" && !route.trash;
  const index = useSearchIndex();
  // Keyword search cannot run before the index exists; gating on it means the
  // query executes once the index is ready instead of caching an empty result.
  const indexBlocked = searching && !index.ready;
  const search = useSearchResults(route.view, { enabled: searching && !indexBlocked });
  const resources = useResources(route.view, route.trash, { enabled: !searching });
  const domains = useDomains();
  const collections = useCollections();
  const tags = useTags();
  const trashResource = useTrashResource();
  const restoreResource = useRestoreResource();
  const markOpened = useMarkOpened();
  const assignTag = useAssignTag();
  const loadSample = useLoadSampleLibrary();
  const install = useInstallPrompt();
  // The header's "New collection" reuses the same dialog controller as the
  // sidebar and the collections page.
  const collectionDialogs = useCollectionDialogs();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const { toggleTheme } = useTheme();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [addResourceOpen, setAddResourceOpen] = useState(false);
  const [readerResourceId, setReaderResourceId] = useState<string | null>(null);
  const [exportScope, setExportScope] = useState<"all" | "selected">("all");
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [lifecycle, setLifecycle] = useState<DbLifecycle>(() => getDbLifecycle());
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => subscribeDbLifecycle(setLifecycle), []);

  // Durability: one gentle reminder per session when no backup exists or the last
  // one is old. A toast, never a modal, and never on the first paint's critical path.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [lastBackupAt, count] = await Promise.all([
          getPreference(db, LAST_BACKUP_PREFERENCE).catch(() => ""),
          db.resources.filter((row) => row.deletedAt === null).count(),
        ]);
        const status = backupStatus(lastBackupAt ?? "", count);
        if (!backupNeedsReminder(status)) return;
        if (sessionStorage.getItem(BACKUP_REMINDER_SESSION_KEY) === "1") return;
        sessionStorage.setItem(BACKUP_REMINDER_SESSION_KEY, "1");
        if (!cancelled) pushToast(backupMessage(status));
      } catch {
        // A reminder must never break boot.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pushToast]);

  // Stage 1 — Web Share Target intake. Android's share sheet lands on `/share`
  // (or `?share=1`); the payload is saved once, then the URL is replaced with
  // `/inbox` so a refresh never re-imports the same share.
  useEffect(() => {
    if (!isShareLanding(window.location.pathname, window.location.search)) return;
    const params = new URLSearchParams(window.location.search);
    const payload = parseSharedPayload({
      title: params.get("title"),
      text: params.get("text"),
      url: params.get("url"),
    });
    let cancelled = false;
    void (async () => {
      if (payload === null) {
        if (!cancelled) pushToast("That share did not contain a link");
      } else {
        try {
          const result = await saveSharedResource(db, payload);
          if (cancelled) return;
          void syncResource(db, result.resource);
          await invalidateResourceQueries(queryClient);
          pushToast(
            result.outcome === "created" ? "Saved to Capture inbox" : "Already in your library",
          );
        } catch {
          if (!cancelled) pushToast("Could not save the shared link");
        }
      }
      if (cancelled) return;
      // Replace, not push: the share URL must not come back on refresh.
      window.history.replaceState(null, "", "/?view=inbox");
      window.dispatchEvent(new PopStateEvent("popstate"));
    })();
    return () => {
      cancelled = true;
    };
  }, [pushToast, queryClient]);

  // Stage 1 — offline/update-ready toast. One prompt per session when a new
  // service worker is waiting; the Reload action swaps into it.
  useEffect(() => {
    if (!install.updateReady) return;
    pushToast("A new version is ready", {
      action: { label: "Reload", onClick: install.applyUpdate },
    });
  }, [install.updateReady, install.applyUpdate, pushToast]);

  // UI-005 Ctrl/Cmd+K palette; UI-004 `/` focuses search unless typing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (
        (event.key === "r" || event.key === "R") &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !isEditableTarget(event.target) &&
        document.querySelector('[role="dialog"]:not([inert])') === null
      ) {
        const target = event.target instanceof Element ? event.target : document.activeElement;
        const holder = target?.closest("[data-resource-id]") as HTMLElement | null;
        const id = holder?.dataset.resourceId;
        if (id) {
          event.preventDefault();
          setReaderResourceId(id);
          markOpened.mutate(id);
          return;
        }
      }
      const target = searchInputRef.current;
      if (
        event.key === "/" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !isEditableTarget(event.target) &&
        target !== null &&
        !target.disabled &&
        // A dialog that is closing is `inert`, so it no longer owns the
        // keyboard: the shortcut works again the moment the dialog closes.
        document.querySelector('[role="dialog"]:not([inert])') === null
      ) {
        event.preventDefault();
        target.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [markOpened]);

  // Empty <-> non-empty query swaps the sort default: relevance needs a
  // query, newest is the browse default. Explicit user choices are kept.
  const handleQueryChange = useCallback(
    (next: string) => {
      const wasEmpty = route.view.q.trim() === "";
      const isEmpty = next.trim() === "";
      let sort = route.view.sort;
      if (wasEmpty && !isEmpty && sort === "newest") sort = "relevance";
      else if (isEmpty && sort === "relevance") sort = "newest";
      route.updateView({ q: next, sort });
    },
    [route],
  );

  const clearFilters = useCallback(
    () =>
      route.updateView({
        type: undefined,
        source: undefined,
        domain: undefined,
        date: undefined,
        collection: undefined,
        tags: [],
        unorganized: false,
      }),
    [route],
  );

  // Stable so memoised cards do not re-render on every selection change.
  const toggleSelection = useCallback((id: string, next: boolean) => {
    setSelectedIds((current) => {
      const updated = new Set(current);
      if (next) updated.add(id);
      else updated.delete(id);
      return updated;
    });
  }, []);

  const gridResources = searching ? (search.data ?? []) : (resources.data ?? []);
  const totalCount = searching ? (search.data?.total ?? 0) : gridResources.length;
  const readerResource =
    readerResourceId === null
      ? null
      : (gridResources.find((resource) => resource.id === readerResourceId) ?? null);
  const openReader = useCallback(
    (id: string) => {
      setReaderResourceId(id);
      markOpened.mutate(id);
    },
    [markOpened],
  );

  const atLibrary = route.page === null;
  const selectionActive = selectedIds.size > 0 && !route.trash && atLibrary;
  const filtersActive =
    route.view.type !== undefined ||
    route.view.source !== undefined ||
    route.view.domain !== undefined ||
    route.view.date !== undefined ||
    route.view.collection !== undefined ||
    route.view.tags.length > 0 ||
    route.view.unorganized;

  const collectionName = collections.data?.find(
    (collection) => collection.id === route.view.collection,
  )?.name;
  const tagLabel = route.view.tags.length > 0 ? route.view.tags.join(", ") : undefined;

  const title =
    route.page === "settings" ? (
      <PageTitle label="Settings" />
    ) : route.page === "inbox" ? (
      <PageTitle label="Capture inbox" />
    ) : route.page === "collections" ? (
      <PageTitle label="Collections" />
    ) : route.trash ? (
      <PageTitle label="Trash" />
    ) : collectionName ? (
      <PageTitle
        label={collectionName}
        parents={[{ label: "Library", onClick: route.goAll }]}
        meta={searching ? undefined : `${totalCount}`}
      />
    ) : tagLabel ? (
      <PageTitle
        label={tagLabel}
        parents={[{ label: "Library", onClick: route.goAll }]}
        meta={searching ? undefined : `${totalCount}`}
      />
    ) : (
      <PageTitle label="Library" meta={searching ? undefined : `${totalCount}`} />
    );

  const emptyTitle = route.trash
    ? "Trash is empty"
    : searching
      ? index.status === "error"
        ? "Search is unavailable"
        : `No matches for “${query.trim()}”`
      : filtersActive
        ? "No resources match these filters"
        : "No resources yet";

  const emptyHint = searching
    ? index.status === "error"
      ? "The search index could not be built. Reload the app to try again."
      : "Try fewer words or clear a filter."
    : route.trash
      ? "Items you remove are kept here until you purge them."
      : filtersActive
        ? "Clear the filters to see the whole library again."
        : undefined;

  const handleSelectionTrash = async () => {
    const ids = [...selectedIds];
    try {
      for (const id of ids) await trashResource.mutateAsync(id);
      setSelectedIds(new Set());
      pushToast(ids.length === 1 ? "Moved to trash" : `Moved ${ids.length} items to trash`);
    } catch {
      pushToast("Could not move items to trash");
    }
  };

  return (
    <AppShell
      width={route.page === "settings" ? "prose" : route.page === "inbox" ? "inbox" : "wide"}
      title={title}
      onOpenPalette={() => setPaletteOpen(true)}
      onImport={() => setImportOpen(true)}
      onAddResource={() => setAddResourceOpen(true)}
      onNewCollection={() => collectionDialogs.openCreate()}
      headerSearch={
        <SearchInput
          value={query}
          onChange={handleQueryChange}
          inputRef={searchInputRef}
          disabled={route.trash}
          disabledHint="Search covers library items. Restore an item to search it."
        />
      }
      sidebar={
        <Sidebar
          route={route}
          updateView={route.updateView}
          goAll={route.goAll}
          goTrash={route.goTrash}
          goInbox={route.goInbox}
          goSettings={route.goSettings}
          goCollections={route.goCollections}
        />
      }
    >
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        actions={{
          goAll: route.goAll,
          goTrash: route.goTrash,
          goInbox: route.goInbox,
          goSettings: route.goSettings,
          selectCollection: (id) => route.updateView({ collection: id }, { trash: false }),
          selectTag: (name) => route.updateView({ tags: [name] }, { trash: false }),
          newCollection: () => route.goCollections(),
          newTag: () => route.goAll(),
          toggleTheme,
        }}
      />

      {lifecycle.status === "blocked" || lifecycle.status === "versionchange" ? (
        <p
          role="alert"
          className="mb-4 rounded-card border border-warning/40 bg-warning/10 p-3 text-sm text-ink"
        >
          {lifecycle.message ?? "Database is being upgraded in another tab."}
        </p>
      ) : null}
      {integrity && !integrity.ok ? (
        <div
          role="alert"
          className="mb-4 rounded-card border border-warning/40 bg-warning/10 p-3 text-sm text-ink"
        >
          Some records failed validation and were quarantined ({integrity.invalid.length} invalid,{" "}
          {integrity.orphanJoins.length} orphaned, {integrity.usageMismatches.length} tag-count
          mismatches). The rest of your library is usable.
          <Button variant="secondary" size="sm" className="mt-2" onClick={route.goSettings}>
            Review in Settings
          </Button>
        </div>
      ) : null}

      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        view={route.view}
        selectedIds={[...selectedIds]}
        initialScope={exportScope}
      />
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
      <AddResourceDialog open={addResourceOpen} onOpenChange={setAddResourceOpen} />
      <ReaderView
        resource={readerResource}
        open={readerResourceId !== null}
        onOpenChange={(open) => {
          if (!open) setReaderResourceId(null);
        }}
      />
      <CollectionDialogs controller={collectionDialogs} />

      {route.page === "settings" ? (
        <SettingsPage
          onExport={() => {
            setExportScope("all");
            setExportOpen(true);
          }}
        />
      ) : route.page === "inbox" ? (
        <InboxPage
          onAddResource={() => setAddResourceOpen(true)}
          onImport={() => setImportOpen(true)}
        />
      ) : route.page === "collections" ? (
        <CollectionsPage
          onOpenCollection={(id) => route.updateView({ collection: id }, { trash: false })}
        />
      ) : (
        <div className={selectionActive ? "pb-20" : undefined}>
          {route.trash ? (
            <TrashViewActions />
          ) : (
            <>
              <SearchFilters
                view={route.view}
                onChange={route.updateView}
                onClear={clearFilters}
                collections={collections.data ?? []}
                tags={tags.data ?? []}
                domains={domains.data ?? []}
                counts={search.data?.facetCounts}
                trailing={<LibraryToolbar viewMode={viewMode} onViewModeChange={setViewMode} />}
              />
              {searching ? (
                <SearchStatus
                  query={query}
                  total={search.data?.total ?? 0}
                  returned={search.data?.resources.length ?? 0}
                  truncated={search.data?.truncated ?? false}
                  truncatedCount={search.data?.truncatedCount ?? 0}
                  partial={search.data?.partial ?? false}
                  isLoading={search.isLoading}
                  isError={search.isError}
                  onRetry={() => void search.refetch()}
                />
              ) : null}
            </>
          )}
          <ResourceGrid
            resources={gridResources}
            totalCount={totalCount}
            selectedIds={selectedIds}
            onSelectChange={route.trash ? undefined : toggleSelection}
            isLoading={
              searching
                ? indexBlocked
                  ? index.status !== "error"
                  : search.isLoading
                : resources.isLoading
            }
            isError={searching ? search.isError : resources.isError}
            trashed={route.trash}
            viewMode={viewMode}
            entrance={!searching}
            emptyTitle={emptyTitle}
            emptyHint={emptyHint}
            onClearFilters={filtersActive ? clearFilters : undefined}
            onRetry={() => {
              void (searching ? search.refetch() : resources.refetch());
            }}
            onTrash={(id) => {
              trashResource.mutate(id, {
                onSuccess: () => pushToast("Moved to trash"),
                onError: () => pushToast("Could not move to trash"),
              });
            }}
            onRestore={(id) => {
              restoreResource.mutate(id, {
                onSuccess: () => pushToast("Restored"),
                onError: () => pushToast("Could not restore"),
              });
            }}
            onOpen={(id) => markOpened.mutate(id)}
            onRead={openReader}
            snippets={searching ? search.data?.snippets : undefined}
            onAddResource={() => setAddResourceOpen(true)}
            onImport={() => setImportOpen(true)}
            onLoadSample={() => {
              loadSample.mutate(undefined, {
                onSuccess: (result) => {
                  if (result.addedCount === 0) {
                    pushToast("Sample library is already loaded");
                    return;
                  }
                  pushToast(`Loaded ${result.addedCount} sample resources`);
                },
                onError: () => pushToast("Could not load the sample library"),
              });
            }}
            isSampleLoading={loadSample.isPending}
            onGoInbox={route.goInbox}
          />
          <SelectionBar
            open={selectionActive}
            count={selectedIds.size}
            resourceIds={[...selectedIds]}
            tags={tags.data ?? []}
            onClear={() => setSelectedIds(new Set())}
            onExport={() => {
              setExportScope("selected");
              setExportOpen(true);
            }}
            onTrash={() => void handleSelectionTrash()}
            onTag={(tagId) => {
              const ids = [...selectedIds];
              assignTag.mutate(
                { ids, tagId },
                {
                  onSuccess: () =>
                    pushToast(
                      ids.length === 1 ? "Tagged 1 resource" : `Tagged ${ids.length} resources`,
                    ),
                  onError: () => pushToast("Could not tag resources"),
                },
              );
            }}
          />
        </div>
      )}
    </AppShell>
  );
}
