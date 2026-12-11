// @vitest-environment jsdom
/**
 * The dialog primitive: it is still a Radix dialog (role, name, focus trap,
 * Escape) and it still tips into place — but with the tilt and the scale when
 * motion is allowed, and a plain fade when the OS asks for less.
 */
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
  SHEET_QUERY,
} from "./dialog.tsx";

afterEach(() => {
  cleanup();
  reduced.value = false;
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
        matches: query === SHEET_QUERY,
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

  it("closes on Escape and renders nothing when closed", async () => {
    const { onOpenChange } = renderDialog(true);

    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    cleanup();
    renderDialog(false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
