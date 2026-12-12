// @vitest-environment jsdom
/**
 * There is exactly one theme toggle, and it is in the header. The wipe in
 * `ThemeToggle` replaced the button; it did not add a second one.
 *
 * The bar also reveals through the Blur primitive, in three clusters, and a
 * user who asked for reduced motion gets none of that blur.
 */
import "fake-indexeddb/auto";
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const motionState = vi.hoisted(() => ({ reduce: false }));

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useReducedMotion: () => motionState.reduce };
});

import { ShellProvider } from "../contexts/shell.tsx";
import { ThemeProvider } from "../contexts/theme.tsx";
import { ToastProvider } from "../contexts/toast.tsx";
import { TooltipProvider } from "./ui/Tooltip.tsx";
import { Header } from "./Header.tsx";

beforeAll(() => {
  // jsdom has no matchMedia; the header asks it for the wide layout.
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: query.includes("min-width: 768px"),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
});

beforeEach(() => {
  motionState.reduce = false;
});

afterEach(() => cleanup());

function renderHeader() {
  return render(
    <ThemeProvider>
      <ShellProvider>
        <ToastProvider>
          <TooltipProvider>
            <Header title="Library" />
          </TooltipProvider>
        </ToastProvider>
      </ShellProvider>
    </ThemeProvider>,
  );
}

/** The reveal wrappers, in document order. */
function revealWrappers(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-blur-motion]"));
}

describe("Header theme toggle", () => {
  it("renders exactly one theme toggle and keeps its accessible name", () => {
    renderHeader();

    const toggles = screen.getAllByRole("button", { name: /Switch to (light|dark) theme/ });
    expect(toggles).toHaveLength(1);
    expect(toggles[0]).toHaveAccessibleName("Switch to dark theme");
  });

  it("keeps the sidebar toggle and the Add action next to it", () => {
    renderHeader();

    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add" })).toBeInTheDocument();
  });
});

describe("Header reveal", () => {
  it("blurs its three clusters in order and leaves the sticky header alone", () => {
    renderHeader();

    const wrappers = revealWrappers();
    expect(wrappers.map((node) => node.dataset.blurDelay)).toEqual(["0", "30", "60"]);
    expect(wrappers.every((node) => node.dataset.blurMotion === "blur")).toBe(true);
    // A filter on the sticky bar would unpin it and trap the Add popover.
    expect(screen.getByRole("banner")).not.toHaveAttribute("data-blur-motion");
  });

  it("renders the clusters sharp when reduced motion is requested", () => {
    motionState.reduce = true;
    renderHeader();

    const wrappers = revealWrappers();
    expect(wrappers).toHaveLength(3);
    for (const wrapper of wrappers) {
      expect(wrapper).toHaveAttribute("data-blur-motion", "none");
      expect(wrapper.style.filter).toBe("");
    }
    expect(screen.getByRole("button", { name: "Add" })).toBeVisible();
  });
});
