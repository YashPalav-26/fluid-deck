// @vitest-environment jsdom
/**
 * The destructive confirm is a dialog with `role="alertdialog"`, on the same
 * motion primitive as every other modal. It differs in one way that matters: an
 * outside click must not dismiss it, because dismissal is not confirmation.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AlertDialogShell } from "./AlertDialogShell.tsx";

afterEach(() => cleanup());

function renderAlert(open: boolean, onOpenChange = vi.fn()) {
  render(
    <>
      <button type="button">Delete</button>
      <AlertDialogShell
        open={open}
        onOpenChange={onOpenChange}
        title="Delete collection"
        description="This cannot be undone"
      >
        <button type="button">Confirm</button>
      </AlertDialogShell>
    </>,
  );
  return { onOpenChange };
}

describe("AlertDialogShell", () => {
  it("announces itself as an alert dialog named by its title", async () => {
    renderAlert(true);

    const alert = await screen.findByRole("alertdialog", { name: "Delete collection" });
    expect(alert).toHaveClass("deck-alert-content");
    expect(screen.getByText("This cannot be undone")).toBeInTheDocument();
  });

  it("does not dismiss on an outside click", async () => {
    const { onOpenChange } = renderAlert(true);
    await screen.findByRole("alertdialog", { name: "Delete collection" });

    const overlay = document.querySelector("[data-dialog-overlay]") as HTMLElement;
    fireEvent.pointerDown(overlay);
    fireEvent.pointerUp(overlay);
    fireEvent.click(overlay);

    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("closes on Escape", async () => {
    const { onOpenChange } = renderAlert(true);
    const alert = await screen.findByRole("alertdialog", { name: "Delete collection" });

    fireEvent.keyDown(alert, { key: "Escape" });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});
