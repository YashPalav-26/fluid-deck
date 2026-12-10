// @vitest-environment jsdom
/**
 * There is exactly one theme toggle, and it is in the header. The wipe in
 * `ThemeToggle` replaced the button; it did not add a second one.
 */
import "fake-indexeddb/auto";
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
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
