// @vitest-environment jsdom
/**
 * The rail reveals its four blocks once, on mount, through the Blur primitive.
 * The blur must stay inside the rail: a `filter` on the sticky `<aside>` would
 * unpin it and trap the rows' popovers in a new stacking context.
 */
import "fake-indexeddb/auto";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_VIEW_STATE } from "@fluid-deck/core";
import { openDatabase } from "../persistence/db.ts";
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

beforeEach(() => {
  motionState.reduce = false;
});

afterEach(() => cleanup());

function renderSidebar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TooltipProvider>
          <ShellProvider>
            <SidebarProvider collapsed={false}>
              <Sidebar
                route={{ view: EMPTY_VIEW_STATE, trash: false, page: null }}
                updateView={() => undefined}
                goAll={() => undefined}
                goTrash={() => undefined}
                goInbox={() => undefined}
                goSettings={() => undefined}
                goCollections={() => undefined}
              />
            </SidebarProvider>
          </ShellProvider>
        </TooltipProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

/** The reveal wrappers, in document order. */
function revealWrappers(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-blur-motion]"));
}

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
