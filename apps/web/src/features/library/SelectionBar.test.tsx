// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Tag } from "@fluid-deck/core";
import { db, openDatabase } from "../../persistence/db.ts";
import { ToastProvider } from "../../contexts/toast.tsx";
import { SelectionBar } from "./SelectionBar.tsx";

const TAG: Tag = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "React",
  normalizedName: "react",
  usageCount: 3,
  createdAt: 0,
};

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

function renderBar(overrides: Record<string, unknown> = {}) {
  const props = {
    open: true,
    count: 2,
    resourceIds: ["r1", "r2"],
    tags: [TAG],
    onClear: vi.fn(),
    onTrash: vi.fn(),
    onTag: vi.fn(),
    ...overrides,
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <SelectionBar {...props} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return props;
}

describe("SelectionBar", () => {
  it("stays out of the accessibility tree while closed", () => {
    renderBar({ open: false });

    expect(screen.queryByRole("group", { name: "Selected resources" })).not.toBeInTheDocument();
  });

  it("announces the selection count as one polite sentence", () => {
    renderBar({ count: 2, resourceIds: ["r1", "r2"] });

    const group = screen.getByRole("group", { name: "Selected resources" });
    const status = within(group).getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveTextContent("2 resources selected");
    cleanup();

    renderBar({ count: 1, resourceIds: ["r1"] });
    const single = screen.getByRole("group", { name: "Selected resources" });
    expect(within(single).getByRole("status")).toHaveTextContent("1 resource selected");
  });

  it("wires trash, export and clear-selection actions", () => {
    const onExport = vi.fn();
    const { onTrash, onClear } = renderBar({ onExport });

    fireEvent.click(screen.getByRole("button", { name: "Trash" }));
    fireEvent.click(screen.getByRole("button", { name: /^Export selected/ }));
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));

    expect(onTrash).toHaveBeenCalledTimes(1);
    expect(onExport).toHaveBeenCalledTimes(1);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("omits the export action when no handler is given", () => {
    renderBar();

    expect(screen.queryByRole("button", { name: /^Export selected/ })).not.toBeInTheDocument();
  });

  it("opens the collection picker for the whole selection", async () => {
    renderBar({ count: 2, resourceIds: ["r1", "r2"] });

    fireEvent.click(screen.getByRole("button", { name: "Move to collection" }));

    expect(await screen.findByText("Add 2 resources to a collection")).toBeInTheDocument();
    expect(screen.getByLabelText("New collection name")).toBeInTheDocument();
  });

  it("lists tags with usage counts and reports the picked tag", async () => {
    const { onTag } = renderBar();

    fireEvent.click(screen.getByRole("button", { name: "Tag" }));
    const tagButton = await screen.findByRole("button", { name: /React/ });
    expect(tagButton).toHaveTextContent("3");

    fireEvent.click(tagButton);
    expect(onTag).toHaveBeenCalledWith(TAG.id);
  });

  it("says so when the library has no tags yet", async () => {
    renderBar({ tags: [] });

    fireEvent.click(screen.getByRole("button", { name: "Tag" }));

    expect(await screen.findByText("No tags yet.")).toBeInTheDocument();
  });
});
