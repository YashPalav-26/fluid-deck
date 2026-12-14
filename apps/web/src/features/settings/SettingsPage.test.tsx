// @vitest-environment jsdom
/**
 * The Appearance switch in Settings plays the header's wipe: it goes through
 * `useAnimatedTheme`, so it starts the same typed View Transition instead of
 * swapping React state on its own.
 */
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { openDatabase } from "../../persistence/db.ts";
import { ThemeProvider } from "../../contexts/theme.tsx";
import { ToastProvider } from "../../contexts/toast.tsx";
import { THEME_WIPE } from "../../motion/useAnimatedTheme.ts";
import { SettingsPage } from "./SettingsPage.tsx";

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

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("dark");
  delete (document as { startViewTransition?: unknown }).startViewTransition;
  delete (navigator as { storage?: unknown }).storage;
});

function renderSettings() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <ToastProvider>
          <SettingsPage />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe("Settings appearance", () => {
  it("switches theme through the shared View Transitions wipe", async () => {
    const startViewTransition = vi.fn((options: { update: () => void; types: string[] }) => {
      options.update();
      return { ready: Promise.resolve(), finished: Promise.resolve() };
    });
    (document as unknown as { startViewTransition: unknown }).startViewTransition =
      startViewTransition;

    renderSettings();

    const dark = await screen.findByRole("button", { name: "Dark" });
    fireEvent.click(dark);

    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(startViewTransition.mock.calls[0]?.[0]?.types).toEqual([THEME_WIPE.type]);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(screen.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("Settings storage safety", () => {
  it("shows the best-effort state until the browser grants protection", async () => {
    const persist = vi.fn(async () => true);
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: async () => ({ usage: 1024, quota: 4096 }),
        persisted: async () => persist.mock.calls.length > 0,
        persist,
      },
    });

    renderSettings();

    expect(await screen.findByText("Best-effort (Browser may evict)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Protect storage" }));

    await waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Protected (Persistent)")).toBeInTheDocument();
  });

  it("shows an empty quarantine panel when nothing is quarantined", async () => {
    renderSettings();

    expect(await screen.findByText("No quarantined records.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Run integrity check & repair orphans" }),
    ).toBeInTheDocument();
  });
});
