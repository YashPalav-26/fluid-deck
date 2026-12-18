// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EMPTY_VIEW_STATE } from "@fluid-deck/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FluidDeckDatabase } from "../../persistence/db.ts";
import { createCollection } from "../../repositories/collections.ts";
import { addResourceToCollection } from "../../repositories/relationships.ts";
import { createResource } from "../../repositories/resources.ts";
import { useTestDatabase } from "../../testing/database-fixture.ts";
import { ToastProvider } from "../../contexts/toast.tsx";
import { EXPORT_REVOKE_DELAY_MS } from "../../export/source.ts";
import { ExportDialog } from "./ExportDialog.tsx";

const fixture = useTestDatabase();

const blobs = new Map<string, Blob>();
let downloadName = "";

beforeEach(() => {
  blobs.clear();
  downloadName = "";
  let counter = 0;
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn((blob: Blob) => {
      const url = `blob:test-${++counter}`;
      blobs.set(url, blob);
      return url;
    }),
  });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloadName = this.download;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderDialog(
  database: FluidDeckDatabase,
  props: { view?: typeof EMPTY_VIEW_STATE; selectedIds?: string[] } = {},
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ExportDialog open={true} onOpenChange={vi.fn()} database={database} {...props} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

async function lastBlob() {
  await waitFor(() => expect(blobs.size).toBe(1));
  return [...blobs.values()][0]!;
}

async function lastExport() {
  return JSON.parse(await (await lastBlob()).text()) as {
    items: Array<{ link: string }>;
    resourceCount: number;
    truncated: boolean;
  };
}

describe("ExportDialog", () => {
  it("exports every live resource as a named download", async () => {
    const database = fixture.db;
    await createResource(database, { url: "https://dialog.example/one", title: "One" });
    await createResource(database, { url: "https://dialog.example/two", title: "Two" });
    const timeout = vi.spyOn(globalThis, "setTimeout");
    renderDialog(database);

    fireEvent.click(screen.getByRole("button", { name: "Export file" }));

    const data = await lastExport();
    expect(data.resourceCount).toBe(2);
    expect(data.truncated).toBe(false);
    expect(data.items).toHaveLength(2);
    expect(downloadName).toMatch(/^fluid-deck-export-\d{4}-\d{2}-\d{2}\.json$/);
    // Deferred revoke: the URL must outlive the click.
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    expect(timeout).toHaveBeenCalledWith(expect.any(Function), EXPORT_REVOKE_DELAY_MS);
  });

  it("requires a collection before a collection-scoped export", async () => {
    const database = fixture.db;
    const folder = await createCollection(database, { name: "Dialog folder", parentId: null });
    const inside = await createResource(database, {
      url: "https://dialog.example/inside",
      title: "Inside",
    });
    await addResourceToCollection(database, inside.resource.id, folder.collection.id);
    renderDialog(database);

    fireEvent.click(screen.getByRole("radio", { name: "One collection" }));
    const button = screen.getByRole("button", { name: "Export file" });
    expect(button).toBeDisabled();

    // The mirror is aria-hidden, so its options are only reachable as hidden.
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "Dialog folder", hidden: true }),
      ).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText("Collection"), {
      target: { value: folder.collection.id },
    });
    expect(button).toBeEnabled();
    fireEvent.click(button);

    const data = await lastExport();
    expect(data.resourceCount).toBe(1);
    expect(data.truncated).toBe(true);
    expect(data.items[0]?.link).toBe("https://dialog.example/inside");
  });

  it("disables a scope that cannot narrow the library and explains why", async () => {
    renderDialog(fixture.db);

    expect(screen.getByRole("radio", { name: /Current filter/ })).toBeDisabled();
    expect(screen.getByText("No search or filters are active.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Selected resources (0)" })).toBeDisabled();
    expect(screen.getByText("Tick resources in the library to select them.")).toBeInTheDocument();
  });

  it("exports exactly the active filter and marks the file truncated", async () => {
    const database = fixture.db;
    await createResource(database, {
      url: "https://scope.example/article",
      title: "Article",
      type: "article",
    });
    await createResource(database, {
      url: "https://scope.example/video",
      title: "Video",
      type: "video",
    });
    renderDialog(database, { view: { ...EMPTY_VIEW_STATE, type: "article" } });

    const radio = await screen.findByRole("radio", { name: "Current filter (1)" });
    fireEvent.click(radio);
    fireEvent.click(screen.getByRole("button", { name: "Export file" }));

    const data = await lastExport();
    expect(data.resourceCount).toBe(1);
    expect(data.truncated).toBe(true);
    expect(data.items[0]?.link).toBe("https://scope.example/article");
  });

  it("exports only the selected ids", async () => {
    const database = fixture.db;
    const keep = await createResource(database, {
      url: "https://picked.example/one",
      title: "Keep",
    });
    await createResource(database, { url: "https://picked.example/two", title: "Drop" });
    renderDialog(database, { selectedIds: [keep.resource.id] });

    fireEvent.click(screen.getByRole("radio", { name: "Selected resources (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Export file" }));

    const data = await lastExport();
    expect(data.items.map((item) => item.link)).toEqual(["https://picked.example/one"]);
  });

  it("offers flatten only for the formats that can use it", async () => {
    renderDialog(fixture.db);
    const flatten = screen.getByRole("checkbox", { name: /Flatten collections/ });
    expect(flatten).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Format"), { target: { value: "csv" } });
    expect(flatten).toBeEnabled();
  });

  it("exports Markdown lazily with its own filename and options", async () => {
    const database = fixture.db;
    await createResource(database, {
      url: "https://dialog.example/md",
      title: "Markdown one",
      thumbnailUrl: "https://cdn.example/md.png",
    });
    renderDialog(database);

    const notes = screen.getByRole("checkbox", { name: "Include notes (Markdown only)" });
    expect(notes).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Format"), { target: { value: "markdown" } });
    expect(notes).toBeEnabled();
    expect(screen.getByRole("checkbox", { name: "Include thumbnails" })).not.toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Export file" }));

    const blob = await lastBlob();
    expect(blob.type).toBe("text/markdown;charset=utf-8");
    expect(downloadName).toMatch(/^fluid-deck-export-\d{4}-\d{2}-\d{2}\.md$/);
    const text = await blob.text();
    expect(text).toContain('title: "Markdown one"');
    expect(text).toContain("## Markdown one");
    // Thumbnails are opt-in, so the default export stays small.
    expect(text).not.toContain("thumbnailUrl:");
  });

  it("includes captured thumbnails in JSON by default and explains the lossless format", async () => {
    const database = fixture.db;
    const captured = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";
    await createResource(database, {
      url: "https://dialog.example/thumb",
      title: "Thumb",
      thumbnailUrl: "https://cdn.example/thumb.png",
      thumbnail: captured,
    });
    renderDialog(database);

    const toggle = screen.getByRole("checkbox", { name: "Include captured thumbnails" });
    expect(toggle).toBeChecked();
    expect(screen.getByText(/cannot embed local screenshots/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Export file" }));
    const data = JSON.parse(await (await lastBlob()).text()) as {
      items: Array<{ thumbnail?: string }>;
    };
    expect(data.items[0]?.thumbnail).toBe(captured);
  });
});
