// @vitest-environment jsdom
/**
 * The Appearance switch in Settings plays the header's wipe: it goes through
 * `useAnimatedTheme`, so it starts the same typed View Transition instead of
 * swapping React state on its own.
 */
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db, openDatabase } from "../../persistence/db.ts";
import { saveResourceArchive } from "../../repositories/archives.ts";
import { getPreference, setPreference } from "../../repositories/preferences.ts";
import { createResource } from "../../repositories/resources.ts";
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

  it("toggles offline HTML snapshots, reports their footprint and purges them safely", async () => {
    await setPreference(db, "archiveSnapshotsEnabled", "false");
    await db.resourceArchives.clear();
    const { resource } = await createResource(db, {
      url: "https://settings-archive.example/page",
      title: "Archive setting",
    });
    await saveResourceArchive(db, resource.id, {
      htmlSnapshot: "<html><body>Archived settings</body></html>",
      sourceUrl: resource.url,
    });

    renderSettings();

    await waitFor(() =>
      expect(screen.getByTestId("archive-stats")).toHaveTextContent("1 HTML snapshot"),
    );
    const toggle = screen.getByRole("checkbox", { name: /Save offline HTML snapshots/ });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    await waitFor(async () => {
      expect(await getPreference(db, "archiveSnapshotsEnabled")).toBe("true");
    });
    await waitFor(() => expect(toggle).toBeChecked());

    fireEvent.click(screen.getByRole("button", { name: "Purge all HTML snapshots" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Purge all HTML snapshots" }));
    await waitFor(async () => {
      expect(await db.resourceArchives.count()).toBe(0);
    });
    expect(await db.resources.get(resource.id)).toBeDefined();
    await waitFor(() =>
      expect(screen.getByTestId("archive-stats")).toHaveTextContent("0 HTML snapshots"),
    );
    await setPreference(db, "archiveSnapshotsEnabled", "false");
  });
});
