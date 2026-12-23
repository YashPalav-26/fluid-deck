// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_VIEW_STATE } from "@fluid-deck/core";
import { db, openDatabase } from "../persistence/db.ts";
import { createCollection } from "../repositories/collections.ts";
import { createResource } from "../repositories/resources.ts";
import { addResourceToCollection } from "../repositories/relationships.ts";
import { createSavedSearch } from "../repositories/saved-searches.ts";
import { serializeSavedView } from "../services/saved-views.ts";
import { ShellProvider } from "../contexts/shell.tsx";
import { ToastProvider } from "../contexts/toast.tsx";
import { TooltipProvider } from "./ui/Tooltip.tsx";
import { SidebarProvider } from "./ui/animate/sidebar.tsx";
import { Sidebar } from "./Sidebar.tsx";

const motionState = vi.hoisted(() => ({ reduce: false }));

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useReducedMotion: () => motionState.reduce };
});

beforeAll(async () => {
  await openDatabase();
});

beforeEach(async () => {
  motionState.reduce = false;
  await Promise.all([
    db.resources.clear(),
    db.collections.clear(),
    db.resourceCollections.clear(),
    db.savedSearches.clear(),
  ]);
});

afterEach(() => cleanup());

function renderSidebar(
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  options: {
    view?: typeof EMPTY_VIEW_STATE;
    onApplySavedView?: (view: typeof EMPTY_VIEW_STATE) => void;
  } = {},
) {
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TooltipProvider>
          <ShellProvider>
            <SidebarProvider collapsed={false}>
              <Sidebar
                route={{ view: options.view ?? EMPTY_VIEW_STATE, trash: false, page: null }}
                updateView={() => undefined}
                goAll={() => undefined}
                goTrash={() => undefined}
                goInbox={() => undefined}
                goSettings={() => undefined}
                goCollections={() => undefined}
                onApplySavedView={options.onApplySavedView}
              />
            </SidebarProvider>
          </ShellProvider>
        </TooltipProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function revealWrappers(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-blur-motion]"));
}

describe("Sidebar collection badges", () => {
  it("renders collection counts from the count-only query", async () => {
    const { collection } = await createCollection(db, { name: "Reading", parentId: null });
    const created = await createResource(db, {
      url: "https://example.com/sidebar-count",
      title: "Sidebar count",
    });
    await addResourceToCollection(db, created.resource.id, collection.id);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    renderSidebar(client);

    const button = await screen.findByRole("button", { name: "Collection Reading" });
    await waitFor(() => expect(button.parentElement?.textContent).toContain("1"));
    expect(
      client.getQueryCache().find({ queryKey: ["collection-summaries", "counts"], exact: true }),
    ).toBeDefined();
    expect(
      client.getQueryCache().find({ queryKey: ["collection-summaries"], exact: true }),
    ).toBeUndefined();
  });
});

describe("Sidebar inbox badge", () => {
  it("shows the unorganized count on Capture inbox and ignores filed resources", async () => {
    const { collection } = await createCollection(db, { name: "Reading", parentId: null });
    const filed = await createResource(db, {
      url: "https://example.com/sidebar-inbox-filed",
      title: "Filed",
    });
    await addResourceToCollection(db, filed.resource.id, collection.id);
    await createResource(db, {
      url: "https://example.com/sidebar-inbox-one",
      title: "Inbox one",
    });
    await createResource(db, {
      url: "https://example.com/sidebar-inbox-two",
      title: "Inbox two",
    });

    renderSidebar();

    const button = await screen.findByRole("button", { name: "Capture inbox" });
    await waitFor(() => expect(button.textContent).toContain("2"));
  });
});

describe("Sidebar reveal", () => {
  it("blurs brand, nav, panels and footer in order", () => {
    renderSidebar();

    const wrappers = revealWrappers();
    expect(wrappers.map((node) => node.dataset.blurDelay)).toEqual(["0", "25", "50", "50", "75"]);
    expect(wrappers.every((node) => node.dataset.blurMotion === "blur")).toBe(true);
    expect(screen.getByText("Fluid Deck")).toBeVisible();
    expect(screen.getByRole("button", { name: "All resources" })).toBeVisible();
  });

  it("keeps the nav element itself unblurred", () => {
    renderSidebar();

    expect(screen.getByRole("navigation", { name: "Library" })).not.toHaveAttribute(
      "data-blur-motion",
    );
  });

  it("renders every block sharp when reduced motion is requested", () => {
    motionState.reduce = true;
    renderSidebar();

    const wrappers = revealWrappers();
    expect(wrappers).toHaveLength(5);
    for (const wrapper of wrappers) {
      expect(wrapper).toHaveAttribute("data-blur-motion", "none");
      expect(wrapper.style.filter).toBe("");
    }
    expect(screen.getByRole("button", { name: "Trash" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Settings" })).toBeVisible();
  });
});

describe("Sidebar saved views", () => {
  it("hides the section when empty and shows saved views when present", async () => {
    renderSidebar();
    expect(await screen.findByRole("button", { name: "All resources" })).toBeVisible();
    await waitFor(() => expect(screen.queryByText("Saved views")).not.toBeInTheDocument());
    cleanup();

    const view = { ...EMPTY_VIEW_STATE, type: "article" as const };
    await createSavedSearch(db, {
      name: "Articles",
      filterStateJson: serializeSavedView(view),
      alertEnabled: false,
    });
    renderSidebar();
    expect(await screen.findByRole("button", { name: "Articles" })).toBeVisible();
    expect(screen.getByText("Saved views")).toBeVisible();
  });

  it("highlights the active saved view and applies a clicked view", async () => {
    const view = { ...EMPTY_VIEW_STATE, q: "react", type: "article" as const };
    await createSavedSearch(db, {
      name: "React reading",
      filterStateJson: serializeSavedView(view),
      alertEnabled: false,
    });
    const onApplySavedView = vi.fn();
    renderSidebar(undefined, { view, onApplySavedView });

    const button = await screen.findByRole("button", { name: "React reading" });
    await waitFor(() => expect(button).toHaveAttribute("aria-current", "page"));
    fireEvent.click(button);
    expect(onApplySavedView).toHaveBeenCalledWith(view);
  });
});
