// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, openDatabase } from "../../persistence/db.ts";
import { createCollection } from "../../repositories/collections.ts";
import { createResource } from "../../repositories/resources.ts";
import { ToastProvider } from "../../contexts/toast.tsx";
import { CollectionPopover } from "../library/CollectionPopover.tsx";
import { CollectionPicker } from "./CollectionPicker.tsx";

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
  await openDatabase();
});

beforeEach(async () => {
  await Promise.all([db.resources.clear(), db.collections.clear(), db.resourceCollections.clear()]);
});

afterEach(() => cleanup());

function renderPicker(resourceIds: string[], onDone = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <CollectionPicker resourceIds={resourceIds} onDone={onDone} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { onDone };
}

function renderPopover(resourceId: string, title: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <CollectionPopover resourceId={resourceId} title={title} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("CollectionPicker", () => {
  it("filters the collection list and clears the filter on Escape", async () => {
    await createCollection(db, { name: "AI Tools", parentId: null });
    await createCollection(db, { name: "Reading", parentId: null });
    renderPicker(["r1"], vi.fn());

    await screen.findByRole("checkbox", { name: "AI Tools" });
    const filter = screen.getByLabelText("Filter collections");

    fireEvent.change(filter, { target: { value: "read" } });
    expect(screen.getByRole("checkbox", { name: "Reading" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "AI Tools" })).not.toBeInTheDocument();

    fireEvent.change(filter, { target: { value: "nothing" } });
    expect(screen.getByText("No collection matches that filter.")).toBeInTheDocument();

    fireEvent.keyDown(filter, { key: "Escape" });
    expect(filter).toHaveValue("");
    expect(screen.getByRole("checkbox", { name: "AI Tools" })).toBeInTheDocument();
  });

  it("moves focus into the list with ArrowDown and walks rows with the arrow keys", async () => {
    await createCollection(db, { name: "AI Tools", parentId: null });
    await createCollection(db, { name: "Reading", parentId: null });
    renderPicker(["r1"], vi.fn());

    const first = await screen.findByRole("checkbox", { name: "AI Tools" });
    const second = screen.getByRole("checkbox", { name: "Reading" });
    const filter = screen.getByLabelText("Filter collections");

    filter.focus();
    fireEvent.keyDown(filter, { key: "ArrowDown" });
    expect(first).toHaveFocus();

    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(second).toHaveFocus();

    fireEvent.keyDown(second, { key: "ArrowDown" });
    expect(second).toHaveFocus();

    fireEvent.keyDown(second, { key: "ArrowUp" });
    expect(first).toHaveFocus();
  });

  it("adds membership on click and removes it on the next click", async () => {
    const { resource } = await createResource(db, {
      url: "https://picker.example/one",
      title: "One",
    });
    const { collection } = await createCollection(db, { name: "AI Tools", parentId: null });
    const first = renderPicker([resource.id]);
    const box = await screen.findByRole("checkbox", { name: "AI Tools" });
    await waitFor(() => expect(box).not.toBeChecked());

    fireEvent.click(box);
    await waitFor(async () =>
      expect(await db.resourceCollections.get([resource.id, collection.id])).toBeDefined(),
    );
    expect(await screen.findByText('Added to "AI Tools"')).toBeInTheDocument();
    await waitFor(() => expect(first.onDone).toHaveBeenCalled());
    cleanup();

    const second = renderPicker([resource.id]);
    const checked = await screen.findByRole("checkbox", { name: "AI Tools" });
    await waitFor(() => expect(checked).toBeChecked());

    fireEvent.click(checked);
    await waitFor(async () =>
      expect(await db.resourceCollections.get([resource.id, collection.id])).toBeUndefined(),
    );
    expect(await screen.findByText('Removed from "AI Tools"')).toBeInTheDocument();
    await waitFor(() => expect(second.onDone).toHaveBeenCalled());
  });

  it("creates a collection inline, validates a blank name and files the resources", async () => {
    const { resource } = await createResource(db, {
      url: "https://picker.example/two",
      title: "Two",
    });
    const { onDone } = renderPicker([resource.id]);

    expect(screen.getByText("No collections yet — name one below.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Name a collection first.");

    const name = screen.getByLabelText("New collection name");
    fireEvent.change(name, { target: { value: "  Fresh  Box " } });
    fireEvent.submit(name.closest("form")!);

    await waitFor(async () =>
      expect(await db.collections.where("name").equals("Fresh Box").first()).toBeDefined(),
    );
    const created = await db.collections.where("name").equals("Fresh Box").first();
    await waitFor(async () =>
      expect(await db.resourceCollections.get([resource.id, created!.id])).toBeDefined(),
    );
    expect(await screen.findByText('Added to "Fresh Box"')).toBeInTheDocument();
    expect(onDone).toHaveBeenCalled();
  });

  it("closes the popover on Escape and returns focus to its trigger", async () => {
    const { resource } = await createResource(db, {
      url: "https://picker.example/three",
      title: "Three",
    });
    renderPopover(resource.id, resource.title);

    const trigger = screen.getByRole("button", { name: "Collections for Three" });
    fireEvent.click(trigger);
    expect(await screen.findByText("Add to a collection")).toBeInTheDocument();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    await waitFor(() => expect(screen.queryByText("Add to a collection")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
