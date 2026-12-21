// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db, openDatabase } from "./persistence/db.ts";

vi.mock("./persistence/integrity.ts", () => ({
  checkIntegrity: vi.fn(() => new Promise(() => undefined)),
}));

import { App } from "./App.tsx";
import { ThemeProvider } from "./contexts/theme.tsx";
import { ShellProvider } from "./contexts/shell.tsx";
import { ToastProvider } from "./contexts/toast.tsx";
import { MotionRoot } from "./motion/MotionRoot.tsx";
import { checkIntegrity } from "./persistence/integrity.ts";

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
  await openDatabase();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("App boot", () => {
  it("renders the shell while the mocked integrity check is still pending", async () => {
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

    expect(await screen.findByRole("button", { name: "All resources" })).toBeVisible();
    await vi.waitFor(() => expect(checkIntegrity).toHaveBeenCalled());
    expect(await db.resources.count()).toBe(0);
  });
});
