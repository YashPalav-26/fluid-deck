// @vitest-environment jsdom
/**
 * UI-006 - every field in the manual Add resource dialog is programmatically
 * associated with its visible label, so a screen reader announces it.
 */
import "fake-indexeddb/auto";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../../persistence/db.ts";
import { ToastProvider } from "../../contexts/toast.tsx";
import { AddResourceDialog } from "./AddResourceDialog.tsx";

afterEach(() => cleanup());

describe("AddResourceDialog", () => {
  it("associates each field with an explicit label", async () => {
    await openDatabase();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <AddResourceDialog open onOpenChange={() => undefined} />
        </ToastProvider>
      </QueryClientProvider>,
    );

    await screen.findByRole("dialog", { name: "Add resource" });
    for (const label of ["URL", "Title", "Type", "Collection", "Tags", "Notes"]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
  });
});
