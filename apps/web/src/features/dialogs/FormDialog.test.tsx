// @vitest-environment jsdom
/**
 * Create/Rename Collection and Create/Rename Tag all route through this form.
 * It must render inside the upgraded DialogShell as a named, labelled dialog.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormDialog } from "./FormDialog.tsx";

afterEach(() => cleanup());

describe("FormDialog", () => {
  it("renders inside DialogShell as a named dialog with a labelled field", async () => {
    render(
      <FormDialog
        open
        onOpenChange={() => undefined}
        title="New collection"
        description="Group related resources."
        inputLabel="Name"
        onSubmit={() => undefined}
      />,
    );

    const dialog = await screen.findByRole("dialog", { name: "New collection" });
    expect(dialog).toHaveClass("deck-dialog");
    expect(dialog).toHaveAttribute("data-dialog-motion", "tip");
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus());
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("submits the typed value and shows the error it is given", async () => {
    const onSubmit = vi.fn();
    const { rerender } = render(
      <FormDialog
        open
        onOpenChange={() => undefined}
        title="Rename collection"
        inputLabel="Name"
        onSubmit={onSubmit}
      />,
    );

    const field = await screen.findByLabelText("Name");
    fireEvent.change(field, { target: { value: "Reading" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith("Reading"));

    rerender(
      <FormDialog
        open
        onOpenChange={() => undefined}
        title="Rename collection"
        inputLabel="Name"
        onSubmit={onSubmit}
        error="A collection with that name already exists"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("already exists");
  });
});
