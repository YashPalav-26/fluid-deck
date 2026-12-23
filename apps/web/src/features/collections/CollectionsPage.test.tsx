// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

// The exit animation never completes in jsdom, so unmount the dialog at once
// instead of leaving the page inert behind a portal that stays mounted.
vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
  };
});

import { db, openDatabase } from "../../persistence/db.ts";
import { createCollection } from "../../repositories/collections.ts";
import { createResource } from "../../repositories/resources.ts";
import { addResourceToCollection } from "../../repositories/relationships.ts";
import { ToastProvider } from "../../contexts/toast.tsx";
import { CollectionsPage } from "./CollectionsPage.tsx";

beforeAll(async () => {
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
  if (!("IntersectionObserver" in window)) {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe(): void {}
        disconnect(): void {}
        unobserve(): void {}
        takeRecords(): [] {
          return [];
        }
      },
    );
  }
  await openDatabase();
});

beforeEach(async () => {
  await Promise.all([db.resources.clear(), db.collections.clear(), db.resourceCollections.clear()]);
});

afterEach(() => cleanup());

function renderPage(onOpenCollection = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <CollectionsPage onOpenCollection={onOpenCollection} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { onOpenCollection };
}

const CAPTURED = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";

async function waitForDialogGone(name: string) {
  await waitFor(() => expect(screen.queryByRole("dialog", { name })).not.toBeInTheDocument());
}

describe("CollectionsPage", () => {
  it("shows the empty state and creates a collection through the dialog", async () => {
    renderPage();

    expect(await screen.findByText("No collections yet")).toBeInTheDocument();
    expect(screen.getByText(/in this library/)).toHaveTextContent("0 collections in this library");

    fireEvent.click(screen.getAllByRole("button", { name: "New collection" })[0]!);
    const dialog = await screen.findByRole("dialog", { name: "New collection" });
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Reading" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitForDialogGone("New collection");

    expect(
      await screen.findByRole("button", { name: "Open collection Reading" }),
    ).toBeInTheDocument();
    await waitFor(async () =>
      expect(await db.collections.where("name").equals("Reading").first()).toBeDefined(),
    );
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(screen.getByText(/in this library/)).toHaveTextContent("1 collection in this library");
  });

  it("renders populated cards with counts, cover tiles and collection navigation", async () => {
    const reading = await createCollection(db, { name: "Reading", parentId: null });
    await createCollection(db, { name: "Papers", parentId: reading.collection.id });
    const first = await createResource(db, {
      url: "https://collections.example/one",
      title: "One",
      thumbnail: CAPTURED,
    });
    const second = await createResource(db, {
      url: "https://collections.example/two",
      title: "Two",
    });
    await addResourceToCollection(db, first.resource.id, reading.collection.id);
    await addResourceToCollection(db, second.resource.id, reading.collection.id);
    const { onOpenCollection } = renderPage();

    const open = await screen.findByRole("button", { name: "Open collection Reading" });
    expect(screen.getByText(/in this library/)).toHaveTextContent("2 collections in this library");
    expect(screen.getByText("2 items · 1 subcollection")).toBeInTheDocument();
    expect(screen.getByText("0 items")).toBeInTheDocument();

    const images = screen.getAllByTestId("resource-thumbnail-image");
    expect(images.some((image) => image.getAttribute("src") === CAPTURED)).toBe(true);

    fireEvent.click(open);
    expect(onOpenCollection).toHaveBeenCalledWith(reading.collection.id);
  });

  it("renames a collection from its card menu", async () => {
    const reading = await createCollection(db, { name: "Reading", parentId: null });
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Actions for Reading" }));
    fireEvent.click(await screen.findByRole("button", { name: "Rename" }));
    const dialog = await screen.findByRole("dialog", { name: "Rename collection" });
    const name = within(dialog).getByLabelText("Name");
    expect(name).toHaveValue("Reading");

    fireEvent.change(name, { target: { value: "Reading list" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitForDialogGone("Rename collection");

    expect(
      await screen.findByRole("button", { name: "Open collection Reading list" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Open collection Reading" }),
    ).not.toBeInTheDocument();
    await waitFor(async () =>
      expect((await db.collections.get(reading.collection.id))?.name).toBe("Reading list"),
    );
  });

  it("deletes a collection from its card menu but keeps the resources", async () => {
    const reading = await createCollection(db, { name: "Reading", parentId: null });
    const { resource } = await createResource(db, {
      url: "https://collections.example/keep",
      title: "Keep",
    });
    await addResourceToCollection(db, resource.id, reading.collection.id);
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Actions for Reading" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    const confirm = await screen.findByRole("alertdialog", { name: 'Delete "Reading"?' });
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Open collection Reading" }),
      ).not.toBeInTheDocument(),
    );
    expect(await screen.findByText("No collections yet")).toBeInTheDocument();
    expect(await db.collections.get(reading.collection.id)).toBeUndefined();
    expect(await db.resources.get(resource.id)).toBeDefined();
  });
});
