// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { EMPTY_VIEW_STATE } from "@fluid-deck/core";

vi.mock("./persistence/integrity.ts", () => ({
  checkIntegrity: vi.fn(() => new Promise(() => undefined)),
}));

// Dialogs unmount at once in jsdom; otherwise the exit animation keeps the app inert.
vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</> };
});

import { App } from "./App.tsx";
import { ThemeProvider } from "./contexts/theme.tsx";
import { ShellProvider } from "./contexts/shell.tsx";
import { ToastProvider } from "./contexts/toast.tsx";
import { MotionRoot } from "./motion/MotionRoot.tsx";
import { db, openDatabase } from "./persistence/db.ts";
import { createResource } from "./repositories/resources.ts";
import { createSavedSearch, listSavedSearches } from "./repositories/saved-searches.ts";
import { serializeSavedView } from "./services/saved-views.ts";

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
  Element.prototype.scrollIntoView = vi.fn() as unknown as typeof Element.prototype.scrollIntoView;
  await openDatabase();
});

beforeEach(async () => {
  window.history.replaceState(null, "", "/");
  await Promise.all([
    db.resources.clear(),
    db.savedSearches.clear(),
    db.collections.clear(),
    db.resourceCollections.clear(),
    db.resourceTags.clear(),
    db.tags.clear(),
    db.resourceArticles.clear(),
  ]);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MotionRoot>
        <ThemeProvider>
          <ShellProvider>
            <ToastProvider>
              <App />
            </ToastProvider>
          </ShellProvider>
        </ThemeProvider>
      </MotionRoot>
    </QueryClientProvider>,
  );
}

describe("App saved views", () => {
  it("applies a saved view, clears selection and saves the filtered view from the toolbar", async () => {
    await createResource(db, {
      url: "https://saved.example/article",
      title: "React guide",
      type: "article",
    });
    await createResource(db, {
      url: "https://saved.example/video",
      title: "CSS talk",
      type: "video",
    });
    await createSavedSearch(db, {
      name: "Articles",
      filterStateJson: serializeSavedView({ ...EMPTY_VIEW_STATE, type: "article" }),
      alertEnabled: false,
    });

    renderApp();
    await waitFor(() =>
      expect(screen.getByTestId("grid-count")).toHaveTextContent("of 2 resources"),
    );
    expect(screen.queryByRole("button", { name: "Save view" })).not.toBeInTheDocument();

    fireEvent.click(await screen.findByLabelText("Select React guide"));
    const selectionBar = await screen.findByRole("group", { name: "Selected resources" });
    expect(selectionBar).toHaveTextContent("1 resource selected");

    fireEvent.click(await screen.findByRole("button", { name: "Articles" }));
    await waitFor(() => expect(window.location.search).toContain("type=article"));
    await waitFor(() =>
      expect(screen.getByTestId("grid-count")).toHaveTextContent("of 1 resources"),
    );
    await waitFor(() =>
      expect(screen.queryByRole("group", { name: "Selected resources" })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "Articles" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    // With a filter active the toolbar can save the current view.
    fireEvent.click(await screen.findByRole("button", { name: "Save view" }));
    const dialog = await screen.findByRole("dialog", { name: "Save view" });
    expect(dialog).toBeVisible();
    fireEvent.change(screen.getByLabelText("View name"), { target: { value: "  My articles  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Save view" })).not.toBeInTheDocument(),
    );
    expect(await screen.findByRole("button", { name: "My articles" })).toBeVisible();
    await waitFor(async () =>
      expect((await listSavedSearches(db)).map((row) => row.name)).toEqual([
        "Articles",
        "My articles",
      ]),
    );
  });
});
