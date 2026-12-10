// @vitest-environment jsdom
/**
 * UI-006 - every field in the manual Add resource dialog is programmatically
 * associated with its visible label, so a screen reader announces it.
 *
 * The Collection field is Animate UI's combobox with a hidden native select
 * kept in sync, so both paths are pinned: picking in the list, and
 * `selectOption` on the select that the e2e contract drives.
 */
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { db, openDatabase } from "../../persistence/db.ts";
import { createCollection } from "../../repositories/collections.ts";
import { ToastProvider } from "../../contexts/toast.tsx";
import { AddResourceDialog } from "./AddResourceDialog.tsx";

afterEach(() => cleanup());

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AddResourceDialog open onOpenChange={() => undefined} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("AddResourceDialog", () => {
  it("associates each field with an explicit label", async () => {
    await openDatabase();
    renderDialog();

    await screen.findByRole("dialog", { name: "Add resource" });
    for (const label of ["URL", "Title", "Type", "Collection", "Tags", "Notes"]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    // The visible control is the combobox; the labelled select is its mirror.
    expect(screen.getByRole("combobox", { name: "File into" })).toBeInTheDocument();
  });

  it("keeps the combobox and the native Collection select in sync", async () => {
    await openDatabase();
    const { collection } = await createCollection(db, { name: "Parity Tools", parentId: null });
    renderDialog();

    const dialog = await screen.findByRole("dialog", { name: "Add resource" });
    const field = screen.getByRole("combobox", { name: "File into" });

    // The list is the combobox's own: opening it shows the collection.
    fireEvent.focus(field);
    await waitFor(() => expect(dialog.querySelector('[role="option"]')).not.toBeNull());
    expect(await screen.findByRole("option", { name: "Parity Tools" })).toBeInTheDocument();

    // Picking in the list writes the native select.
    fireEvent.click(screen.getByRole("option", { name: "Parity Tools" }));
    const select = screen.getByLabelText("Collection") as HTMLSelectElement;
    expect(select.value).toBe(collection.id);

    // ...and driving the native select writes the field, so either path files
    // the resource into the same collection.
    fireEvent.change(select, { target: { value: "" } });
    expect(screen.getByRole("combobox", { name: "File into" })).toHaveValue("None");
    fireEvent.change(select, { target: { value: collection.id } });
    expect(screen.getByRole("combobox", { name: "File into" })).toHaveValue("Parity Tools");
  });
});
