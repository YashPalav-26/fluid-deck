// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { EMPTY_VIEW_STATE, type ViewState } from "@fluid-deck/core";

// The exit animation never completes in jsdom, so unmount dialogs at once.
vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</> };
});
import { db, openDatabase } from "../../persistence/db.ts";
import { createSavedSearch } from "../../repositories/saved-searches.ts";
import { ToastProvider } from "../../contexts/toast.tsx";
import { queryKeys } from "../../hooks/queries.ts";
import { serializeSavedView } from "../../services/saved-views.ts";
import { SavedViewsPanel } from "./SavedViewsPanel.tsx";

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
  Element.prototype.scrollIntoView = vi.fn() as unknown as typeof Element.prototype.scrollIntoView;
  if (typeof globalThis.ResizeObserver === "undefined") {
    class ResizeObserverStub {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
  }
  await openDatabase();
});

beforeEach(async () => {
  await db.savedSearches.clear();
});

afterEach(() => cleanup());

function makeClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function renderPanel(
  client: QueryClient,
  activeView: ViewState | null,
  onApply: (view: ViewState) => void,
) {
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <SavedViewsPanel activeView={activeView} onApply={onApply} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

async function seedView(name: string, view: ViewState) {
  return createSavedSearch(db, {
    name,
    filterStateJson: serializeSavedView(view),
    alertEnabled: false,
  });
}

describe("SavedViewsPanel", () => {
  it("highlights the active view and applies a clicked view", async () => {
    const view: ViewState = { ...EMPTY_VIEW_STATE, q: "react", type: "article" };
    await seedView("React reading", view);
    const onApply = vi.fn();
    const client = makeClient();
    renderPanel(client, view, onApply);

    const button = await screen.findByRole("button", { name: "React reading" });
    expect(button).toHaveAttribute("aria-current", "page");
    fireEvent.click(button);
    expect(onApply).toHaveBeenCalledWith(view);

    cleanup();
    const other = makeClient();
    renderPanel(other, { ...view, q: "vue" }, onApply);
    const inactive = await screen.findByRole("button", { name: "React reading" });
    expect(inactive).not.toHaveAttribute("aria-current");
  });

  it("renames a view, validates the name and invalidates savedSearches", async () => {
    const saved = await seedView("Reading", { ...EMPTY_VIEW_STATE, q: "react" });
    const client = makeClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    renderPanel(client, null, vi.fn());

    fireEvent.click(await screen.findByRole("button", { name: "Rename view Reading" }));
    const input = await screen.findByLabelText("View name");
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/name/i);
    expect((await db.savedSearches.get(saved.id))?.name).toBe("Reading");

    fireEvent.change(input, { target: { value: "  Reading list " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () =>
      expect((await db.savedSearches.get(saved.id))?.name).toBe("Reading list"),
    );
    expect(await screen.findByRole("button", { name: "Reading list" })).toBeVisible();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.savedSearches });
  });

  it("deletes a view after confirmation and invalidates savedSearches", async () => {
    const saved = await seedView("Temporary", { ...EMPTY_VIEW_STATE, type: "video" });
    const client = makeClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    renderPanel(client, null, vi.fn());

    fireEvent.click(await screen.findByRole("button", { name: "Delete view Temporary" }));
    const dialog = await screen.findByRole("alertdialog", { name: 'Delete view "Temporary"?' });
    expect(dialog).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(async () => expect(await db.savedSearches.get(saved.id)).toBeUndefined());
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Temporary" })).not.toBeInTheDocument(),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.savedSearches });
  });
});
