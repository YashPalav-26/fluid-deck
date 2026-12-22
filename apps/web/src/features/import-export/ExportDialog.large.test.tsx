// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../../contexts/toast.tsx";
import { useTestDatabase } from "../../testing/database-fixture.ts";
import type * as ExportJsonModule from "../../export/json.ts";
import { ExportDialog } from "./ExportDialog.tsx";

vi.mock("../../export/json.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof ExportJsonModule>();
  return { ...actual, estimateExportBytes: vi.fn() };
});

import { estimateExportBytes } from "../../export/json.ts";

const fixture = useTestDatabase();
const mockedEstimate = vi.mocked(estimateExportBytes);

afterEach(() => {
  cleanup();
  mockedEstimate.mockReset();
});

function renderDialog() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ExportDialog open={true} onOpenChange={vi.fn()} database={fixture.db} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("ExportDialog size estimate", () => {
  it("shows the estimate with captured thumbnails on by default and no warning when small", async () => {
    mockedEstimate.mockResolvedValue({ bytes: 2 * 1024 * 1024, resourceCount: 3 });
    renderDialog();

    expect(await screen.findByText(/Estimated backup size: ~2.0 MB/)).toBeInTheDocument();
    expect(screen.queryByText(/This backup is large/)).not.toBeInTheDocument();
    expect(screen.queryByText(/checksum will be omitted/)).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Include captured thumbnails" })).toBeChecked();
  });

  it("warns calmly above 50 MB and suggests a metadata-only backup", async () => {
    mockedEstimate.mockResolvedValue({ bytes: 60 * 1024 * 1024, resourceCount: 100 });
    renderDialog();

    expect(await screen.findByText(/This backup is large/)).toBeInTheDocument();
    expect(screen.getByText(/Uncheck “Include captured thumbnails”/)).toBeInTheDocument();
    expect(screen.queryByText(/checksum will be omitted/)).not.toBeInTheDocument();
  });

  it("notes checksum omission above the safe byte cap", async () => {
    mockedEstimate.mockResolvedValue({ bytes: 120 * 1024 * 1024, resourceCount: 200 });
    renderDialog();

    expect(await screen.findByText(/checksum will be omitted/)).toBeInTheDocument();
  });
});
