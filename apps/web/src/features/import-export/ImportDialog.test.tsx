// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FluidDeckDatabase } from "../../persistence/db.ts";
import { createResource } from "../../repositories/resources.ts";
import { useTestDatabase } from "../../testing/database-fixture.ts";
import { queryKeys } from "../../hooks/queries.ts";
import { getSearchIndexState, rebuildSearchIndex } from "../../services/search.ts";
import { ToastProvider } from "../../contexts/toast.tsx";
import { ImportDialog } from "./ImportDialog.tsx";

const fixture = useTestDatabase();

afterEach(() => cleanup());

const IMPORT_JSON = JSON.stringify({
  result: true,
  collections: [{ _id: 1, title: "Dialog" }],
  items: [
    {
      _id: 1,
      link: "https://dialog.example/existing?utm_source=dialog",
      title: "Updated title",
      type: "link",
      collection: { $id: 1 },
    },
    {
      _id: 2,
      link: "https://dialog.example/new",
      title: "New item",
      type: "link",
      collection: { $id: 1 },
    },
  ],
});

function renderDialog(database: FluidDeckDatabase, onOpenChange = vi.fn()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ImportDialog open={true} onOpenChange={onOpenChange} database={database} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { queryClient, ...view };
}

function upload(contents: string) {
  const file = new File([contents], "export.json", { type: "application/json" });
  // jsdom's Blob.text exists, but the override keeps the read synchronous in tests.
  Object.defineProperty(file, "text", { value: () => Promise.resolve(contents) });
  fireEvent.change(screen.getByLabelText("Bookmark file"), { target: { files: [file] } });
}

function count(label: string): string {
  const term = screen.getByText(label);
  return term.parentElement?.querySelector("dd")?.textContent ?? "";
}

describe("ImportDialog", () => {
  it("previews counts and commits the selected conflict resolution", async () => {
    const database = fixture.db;
    const existing = await createResource(database, {
      url: "https://dialog.example/existing",
      title: "Original",
    });
    renderDialog(database);

    upload(IMPORT_JSON);

    await waitFor(() => expect(count("New resources")).toBe("1"));
    expect(count("Conflicts")).toBe("1");
    expect(count("Collections")).toBe("1");
    expect(screen.getByText("Already saved: Original")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Update metadata" }));
    fireEvent.click(screen.getByRole("button", { name: "Import now" }));

    expect(await screen.findByText(/Imported 1 new resources/)).toBeInTheDocument();

    const updated = await database.resources.get(existing.resource.id);
    expect(updated?.title).toBe("Updated title");
    expect(await database.resources.count()).toBe(2);
    expect(
      await database.resources.where("canonicalUrl").equals("https://dialog.example/new").count(),
    ).toBe(1);
  });

  it("refreshes every derived query key and the search index after import", async () => {
    const database = fixture.db;
    await rebuildSearchIndex(database);
    const { queryClient } = renderDialog(database);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    upload(IMPORT_JSON);
    await waitFor(() => expect(count("New resources")).toBe("2"));
    fireEvent.click(screen.getByRole("button", { name: "Import now" }));

    expect(await screen.findByText(/Imported 2 new resources/)).toBeInTheDocument();
    await waitFor(() =>
      expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
        ["resources"],
        ["search"],
        ["domains"],
        ["inbox"],
        queryKeys.inboxCount,
        queryKeys.collections,
        queryKeys.collectionSummaries,
        queryKeys.tags,
        queryKeys.savedSearches,
        queryKeys.trashCounts.all,
        ["resource-collections"],
      ]),
    );
    expect(getSearchIndexState().index?.mini.documentCount).toBe(2);
  });

  it("moves focus to the error heading when the file cannot be parsed", async () => {
    const database = fixture.db;
    renderDialog(database);

    upload("{ not json");

    const heading = await screen.findByRole("heading", { name: "This file could not be imported" });
    // The file input unmounts with the error, so focus must not fall to the body.
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it("moves focus to the summary when the import completes", async () => {
    const database = fixture.db;
    renderDialog(database);

    upload(IMPORT_JSON);
    await waitFor(() => expect(count("New resources")).toBe("2"));
    fireEvent.click(screen.getByRole("button", { name: "Import now" }));

    // The commit is asynchronous; under load the summary can take a moment.
    const summary = await screen.findByText(
      /Imported 2 new resources/,
      { selector: "p" },
      { timeout: 5000 },
    );
    // The "Import now" button unmounts with the summary, so focus must follow it.
    await waitFor(() => expect(summary).toHaveFocus());
    expect(summary).toHaveAttribute("role", "status");
  });

  it("writes nothing when the preview is dismissed", async () => {
    const database = fixture.db;
    await createResource(database, { url: "https://dialog.example/existing", title: "Original" });
    const onOpenChange = vi.fn();
    renderDialog(database, onOpenChange);

    upload(IMPORT_JSON);

    await waitFor(() => expect(count("New resources")).toBe("1"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(await database.resources.count()).toBe(1);
    expect(await database.collections.count()).toBe(0);
  });

  it("shows a validation error and stays on the picker for an invalid file", async () => {
    const database = fixture.db;
    renderDialog(database);

    upload("{ not json");

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Re-run" }));
    expect(screen.getByLabelText("Bookmark file")).toBeInTheDocument();
    expect(await database.resources.count()).toBe(0);
  });

  it("reports per-batch progress while committing more than one batch", async () => {
    const database = fixture.db;
    const items = Array.from({ length: 600 }, (_, index) => ({
      _id: index,
      link: `https://batch.example/${index}`,
      title: `Batch ${index}`,
    }));
    renderDialog(database);

    upload(JSON.stringify({ result: true, collections: [], items }));

    await waitFor(() => expect(count("New resources")).toBe("600"));
    fireEvent.click(screen.getByRole("button", { name: "Import now" }));

    // 600 rows is two IMPORT_BATCH_SIZE=500 batches, so progress must be reported.
    // The batch line only appears once the first real transaction resolves; under a
    // loaded full-suite run that is slower than the 1s Testing Library default.
    expect(await screen.findByRole("progressbar", { name: "Import progress" })).toBeInTheDocument();
    expect(
      await screen.findByText(/Batch \d+: \d+ of 600 resources/, undefined, { timeout: 20_000 }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/Imported 600 new resources/, undefined, { timeout: 20_000 }),
    ).toBeInTheDocument();
    expect(await database.resources.count()).toBe(600);
  }, 30_000);

  it("shows an error summary that can be dismissed or re-run", async () => {
    const database = fixture.db;
    const onOpenChange = vi.fn();
    renderDialog(database, onOpenChange);

    upload("{ not json");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This file could not be imported");
    expect(alert).toHaveTextContent("not valid JSON");
    expect(alert).toHaveTextContent("File corrupted. Re-export from source.");
    expect(screen.queryByLabelText("Bookmark file")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Re-run" }));
    expect(screen.getByLabelText("Bookmark file")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(await database.resources.count()).toBe(0);

    upload("{ not json");
    fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(await database.resources.count()).toBe(0);
  });

  it("lists validation warnings in the preview instead of dropping them silently", async () => {
    const database = fixture.db;
    renderDialog(database);

    upload(
      JSON.stringify({
        result: true,
        collections: [],
        items: [
          { _id: 1, link: "https://warn.example/kept", title: "Kept" },
          { _id: 2, link: null, title: "Broken" },
        ],
      }),
    );

    await waitFor(() => expect(count("New resources")).toBe("1"));
    expect(screen.getByText(/skipped or adjusted during validation/)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/skipped or adjusted during validation/));
    expect(screen.getByText(/resource #2: /)).toBeInTheDocument();
  });

  it("returns to the picker from the summary without writing again", async () => {
    const database = fixture.db;
    renderDialog(database);

    upload(IMPORT_JSON);
    await waitFor(() => expect(count("New resources")).toBe("2"));
    fireEvent.click(screen.getByRole("button", { name: "Import now" }));
    expect(await screen.findByText(/Imported 2 new resources/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Import another file" }));
    expect(screen.getByLabelText("Bookmark file")).toBeInTheDocument();
    expect(await database.resources.count()).toBe(2);
  });

  it("shows a resume banner when a matching incomplete checkpoint exists", async () => {
    const database = fixture.db;
    const { validateRaindropImport } = await import("../../import/validate.ts");
    const { computeImportFingerprint, memoryCheckpointStore } =
      await import("../../import/commit.ts");
    const validated = validateRaindropImport(IMPORT_JSON);
    const fingerprint = await computeImportFingerprint(validated);
    const store = memoryCheckpointStore();

    store.save({
      fingerprint,
      format: "raindrop",
      totalResources: validated.resources.length,
      nextIndex: 1,
      created: 1,
      duplicates: 0,
      updated: 0,
      addedToCollections: 0,
      completed: false,
      updatedAt: Date.now(),
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <ImportDialog
            open={true}
            onOpenChange={vi.fn()}
            database={database}
            checkpointStore={store}
          />
        </ToastProvider>
      </QueryClientProvider>,
    );
    upload(IMPORT_JSON);
    expect(
      await screen.findByText(
        /Resuming from item 2 of 2 using the saved checkpoint in this browser profile/i,
      ),
    ).toBeInTheDocument();
  });
});
