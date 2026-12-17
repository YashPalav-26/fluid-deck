// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, openDatabase } from "../../persistence/db.ts";
import { getPreference } from "../../repositories/preferences.ts";
import { createResource, softDeleteResource } from "../../repositories/resources.ts";
import { ThemeProvider } from "../../contexts/theme.tsx";
import { ToastProvider } from "../../contexts/toast.tsx";
import { THEME_WIPE } from "../../motion/useAnimatedTheme.ts";
import { SettingsPage } from "./SettingsPage.tsx";

const DAY_MS = 86_400_000;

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
  await Promise.all([
    db.resources.clear(),
    db.collections.clear(),
    db.resourceCollections.clear(),
    db.tags.clear(),
    db.resourceTags.clear(),
    db.preferences.clear(),
  ]);
});

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("dark");
  delete (document as { startViewTransition?: unknown }).startViewTransition;
  delete (navigator as { storage?: unknown }).storage;
  vi.restoreAllMocks();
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

async function retentionInput() {
  const input = await screen.findByLabelText("Retention in days");
  await waitFor(() => expect(input).toHaveValue(30));
  return input as HTMLInputElement;
}

async function seedLibrary(count: number) {
  for (let index = 1; index <= count; index += 1) {
    await createResource(db, {
      url: `https://settings.example/${index}`,
      title: `Item ${index}`,
    });
  }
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

describe("Settings retention", () => {
  it("saves the typed retention value and invalidates trash counts", async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    renderSettings();
    const input = await retentionInput();

    fireEvent.change(input, { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Save retention" }));

    await waitFor(async () => expect(await getPreference(db, "purgeRetentionDays")).toBe("7"));
    expect(await screen.findByText("Settings saved")).toBeInTheDocument();
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toContainEqual(["trash-counts"]);
    expect(keys).toContainEqual(["purge-retention-days"]);
  });

  it("saves 0 as 0 instead of falling back to 30", async () => {
    renderSettings();
    const input = await retentionInput();

    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save retention" }));

    await waitFor(async () => expect(await getPreference(db, "purgeRetentionDays")).toBe("0"));
    await waitFor(() => expect(input).toHaveValue(0));
  });

  it("blocks negative, decimal and blank input with an inline message", async () => {
    renderSettings();
    const input = await retentionInput();
    const save = screen.getByRole("button", { name: "Save retention" });

    for (const bad of ["-5", "3.5", ""]) {
      fireEvent.change(input, { target: { value: bad } });
      expect(
        await screen.findByText("Retention must be a whole number of days, 0 or more."),
      ).toBeInTheDocument();
      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(save).toBeDisabled();
    }

    fireEvent.change(input, { target: { value: "0" } });
    expect(
      screen.queryByText("Retention must be a whole number of days, 0 or more."),
    ).not.toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "false");
    expect(save).toBeEnabled();
  });

  it("hides the overdue backup reminder after Remind me later", async () => {
    await seedLibrary(10);
    renderSettings();

    expect(await screen.findByTestId("backup-reminder")).toHaveTextContent(
      "You have not exported a backup yet.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Remind me later" }));

    await waitFor(() => expect(screen.queryByTestId("backup-reminder")).not.toBeInTheDocument());
    expect(screen.getByTestId("backup-status")).toBeInTheDocument();
    const dismissed = await getPreference(db, "backupReminderDismissedAt");
    expect(dismissed).not.toBe("");
  });

  it("passes the validated typed retention value to the Danger Zone purge button", async () => {
    const { resource } = await createResource(db, {
      url: "https://settings.example/old",
      title: "Old trash",
    });
    await softDeleteResource(db, resource.id);
    await db.resources.update(resource.id, { deletedAt: Date.now() - 40 * DAY_MS });

    renderSettings();
    const input = await retentionInput();

    const purgeButton = await screen.findByRole("button", { name: "Purge expired, 1 item" });
    fireEvent.change(input, { target: { value: "60" } });
    fireEvent.click(purgeButton);

    const dialog = await screen.findByRole("alertdialog", { name: "Purge 1 expired item?" });
    expect(dialog).toHaveTextContent("older than 60 days");
  });

  it("disables the Danger Zone purge button while the typed retention value is invalid", async () => {
    const { resource } = await createResource(db, {
      url: "https://settings.example/old-invalid",
      title: "Old trash",
    });
    await softDeleteResource(db, resource.id);
    await db.resources.update(resource.id, { deletedAt: Date.now() - 40 * DAY_MS });

    renderSettings();
    const input = await retentionInput();
    expect(await screen.findByRole("button", { name: "Purge expired, 1 item" })).toBeEnabled();

    fireEvent.change(input, { target: { value: "-1" } });
    expect(screen.getByRole("button", { name: "Purge expired, 1 item" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save retention" })).toBeDisabled();
  });
});
