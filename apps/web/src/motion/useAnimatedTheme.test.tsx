// @vitest-environment jsdom
/**
 * The theme switch is one animated path. Both controls (the header toggle and
 * Settings) go through this hook, so the wipe is tested here once: it starts a
 * typed View Transition, flips the theme inside the callback, and falls back to
 * an instant swap when the browser has no View Transitions API.
 */
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "../contexts/theme.tsx";
import { useAnimatedTheme, THEME_WIPE } from "./useAnimatedTheme.ts";

beforeAll(() => {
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
});

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("dark");
  delete (document as { startViewTransition?: unknown }).startViewTransition;
});

function Harness() {
  const { theme, toggleTheme, switchTheme } = useAnimatedTheme();
  return (
    <>
      <span data-testid="theme">{theme}</span>
      <button type="button" onClick={toggleTheme}>
        toggle
      </button>
      <button type="button" onClick={() => switchTheme("dark")}>
        dark
      </button>
    </>
  );
}

describe("useAnimatedTheme", () => {
  it("wipes with the Animate UI transition and flips the theme inside it", () => {
    const startViewTransition = vi.fn((options: { update: () => void; types: string[] }) => {
      options.update();
      return { ready: Promise.resolve(), finished: Promise.resolve() };
    });
    (document as unknown as { startViewTransition: unknown }).startViewTransition =
      startViewTransition;

    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "dark" }));

    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(startViewTransition.mock.calls[0]?.[0]?.types).toEqual([THEME_WIPE.type]);
    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("swaps at once when the browser has no View Transitions API", () => {
    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "toggle" }));

    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
