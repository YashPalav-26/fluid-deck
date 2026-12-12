// @vitest-environment jsdom
/**
 * The dialog primitive: it is still a Radix dialog (role, name, focus trap,
 * Escape) and it still tips into place — but with the tilt and the scale when
 * motion is allowed, and a plain fade when the OS asks for less.
 *
 * The closing half is tested too, because that is where a portal that stays
 * mounted for its exit can go wrong: the leaving tree must be inert at once,
 * the scroll lock must be released at once, and the tree must leave the DOM
 * even if an animation never reports back.
 */
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

const reduced = vi.hoisted(() => ({ value: false }));

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useReducedMotion: () => reduced.value };
});

import {
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DIALOG_EXIT_FALLBACK_MS,
  MOBILE_SHEET_QUERY,
} from "./dialog.tsx";

afterEach(() => {
  cleanup();
  reduced.value = false;
  document.body.removeAttribute("style");
});

function renderDialog(open: boolean, onOpenChange = vi.fn()) {
  const view = render(
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay />
        <DialogContent aria-label="Settings">
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Change preferences</DialogDescription>
          <button type="button">Inner action</button>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>,
  );
  return { ...view, onOpenChange };
}

describe("Animate UI dialog primitive", () => {
  it("mounts a named dialog with its description and moves focus inside", async () => {
    renderDialog(true);

    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    expect(screen.getByText("Change preferences")).toBeInTheDocument();
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it("tips in from perspective 500px when motion is allowed", async () => {
    renderDialog(true);

    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    expect(dialog).toHaveAttribute("data-dialog-motion", "tip");
    expect(document.querySelector("[data-dialog-overlay]")).toHaveAttribute(
      "data-dialog-motion",
      "tip",
    );
  });

  it("fades without tilt or scale under reduced motion", async () => {
    reduced.value = true;
    renderDialog(true);

    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    expect(dialog).toHaveAttribute("data-dialog-motion", "fade");

    // The only animated property left is the opacity.
    const style = dialog.getAttribute("style") ?? "";
    expect(style).not.toContain("rotateX");
    expect(style).not.toContain("rotateY");
    expect(style).not.toContain("scale(");
    expect(style).not.toContain("blur(");
  });

  it("slides in from the bottom edge on a phone instead of tipping", async () => {
    const original = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: query === MOBILE_SHEET_QUERY,
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      }),
    });

    try {
      renderDialog(true);
      const dialog = await screen.findByRole("dialog", { name: "Settings" });
      expect(dialog).toHaveAttribute("data-dialog-motion", "sheet");

      const style = dialog.getAttribute("style") ?? "";
      expect(style).not.toContain("rotateX");
      expect(style).not.toContain("scale(");
    } finally {
      Object.defineProperty(window, "matchMedia", { configurable: true, value: original });
    }
  });

  it("tips from the left edge when the `from` prop asks for it", async () => {
    render(
      <DialogRoot open={true} onOpenChange={vi.fn()}>
        <DialogPortal>
          <DialogContent aria-label="Settings" from="left">
            <DialogTitle>Settings</DialogTitle>
          </DialogContent>
        </DialogPortal>
      </DialogRoot>,
    );

    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    expect(dialog).toHaveAttribute("data-dialog-from", "left");
    expect(dialog.getAttribute("style") ?? "").toContain("rotateY");
  });

  it("goes inert and releases the scroll lock as soon as it closes", async () => {
    const { rerender, onOpenChange } = renderDialog(true);
    const dialog = await screen.findByRole("dialog", { name: "Settings" });

    // Radix's lock, as it looks while a modal is open.
    document.body.style.overflow = "hidden";

    rerender(
      <DialogRoot open={false} onOpenChange={onOpenChange}>
        <DialogPortal>
          <DialogOverlay />
          <DialogContent aria-label="Settings">
            <DialogTitle>Settings</DialogTitle>
            <DialogDescription>Change preferences</DialogDescription>
            <button type="button">Inner action</button>
          </DialogContent>
        </DialogPortal>
      </DialogRoot>,
    );

    // The exiting tree is still mounted, but nothing can reach it.
    await waitFor(() => expect(dialog).toHaveAttribute("inert"));
    expect(dialog).toHaveAttribute("aria-hidden", "true");
    expect(dialog).toHaveAttribute("data-dialog-state", "closing");
    expect(document.querySelector("[data-dialog-overlay]")).toHaveAttribute("inert");

    // And the page can scroll again before the exit has finished.
    expect(document.body.style.overflow).toBe("");
  });

  it("closes on a backdrop click", async () => {
    const { onOpenChange } = renderDialog(true);
    await screen.findByRole("dialog", { name: "Settings" });

    const overlay = document.querySelector("[data-dialog-overlay]") as HTMLElement;
    fireEvent.pointerDown(overlay);
    fireEvent.pointerUp(overlay);
    fireEvent.click(overlay);

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("closes on Escape and ignores a second Escape while it exits", async () => {
    const onOpenChange = vi.fn();

    function Harness() {
      const [open, setOpen] = React.useState(true);
      return (
        <DialogRoot
          open={open}
          onOpenChange={(next) => {
            onOpenChange(next);
            setOpen(next);
          }}
        >
          <DialogPortal>
            <DialogOverlay />
            <DialogContent aria-label="Settings">
              <DialogTitle>Settings</DialogTitle>
            </DialogContent>
          </DialogPortal>
        </DialogRoot>
      );
    }

    render(<Harness />);
    const dialog = await screen.findByRole("dialog", { name: "Settings" });

    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledTimes(1));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    // Still mounted for its exit, and still listening — but already closed.
    await waitFor(() => expect(dialog).toHaveAttribute("inert"));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledTimes(1);
  });

  it("removes a closed dialog from the DOM even if no animation reports back", async () => {
    const { rerender, onOpenChange } = renderDialog(true);
    await screen.findByRole("dialog", { name: "Settings" });

    rerender(
      <DialogRoot open={false} onOpenChange={onOpenChange}>
        <DialogPortal>
          <DialogOverlay />
          <DialogContent aria-label="Settings">
            <DialogTitle>Settings</DialogTitle>
          </DialogContent>
        </DialogPortal>
      </DialogRoot>,
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), {
      timeout: DIALOG_EXIT_FALLBACK_MS + 1000,
    });
  });

  it("renders nothing when it is closed from the start", () => {
    renderDialog(false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
