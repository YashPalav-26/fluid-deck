// @vitest-environment jsdom
/**
 * The toast primitive renders the `.deck-toast` surface the stylesheet styles,
 * announces it politely, and leaves on a swipe.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ToastProvider, useToast } from "../../../contexts/toast.tsx";
import { ToastViewport } from "./toast.tsx";

beforeAll(() => {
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
});

afterEach(() => cleanup());

function Pusher() {
  const { pushToast, toasts, dismissToast } = useToast();
  return (
    <div>
      <button type="button" onClick={() => pushToast("Saved")}>
        push
      </button>
      {toasts.map((toast) => (
        <button key={toast.id} type="button" onClick={() => dismissToast(toast.id)}>
          {`dismiss ${toast.id}`}
        </button>
      ))}
    </div>
  );
}

describe("Animate UI toast", () => {
  it("renders the message on a .deck-toast inside the polite live region", async () => {
    render(
      <ToastProvider>
        <Pusher />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "push" }));

    const region = screen.getByRole("status");
    await waitFor(() => expect(region.querySelector(".deck-toast")).not.toBeNull());
    expect(region.querySelector(".deck-toast")).toHaveTextContent("Saved");
    expect(region).toHaveAttribute("aria-live", "polite");
  });

  it("sits in the bottom-right corner", async () => {
    render(
      <ToastProvider>
        <Pusher />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "push" }));
    await waitFor(() => expect(document.querySelector(".deck-toast")).not.toBeNull());

    const region = screen.getByRole("status");
    expect(region).toHaveClass("fixed", "bottom-4", "right-4", "items-end");
    // The mobile override keeps the card off the screen edges.
    expect(region).toHaveClass("max-sm:left-4");
  });

  it("dismisses and unmounts cleanly", async () => {
    render(
      <ToastProvider>
        <Pusher />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "push" }));
    const toast = await waitFor(() => {
      const node = document.querySelector(".deck-toast");
      expect(node).not.toBeNull();
      return node as HTMLElement;
    });
    expect(toast).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /dismiss toast-/ }));
    await waitFor(() => expect(document.querySelector(".deck-toast")).toBeNull());
  });

  it("leaves when swiped past the threshold", async () => {
    const onDismiss = vi.fn();
    render(<ToastViewport toasts={[{ id: "toast-1", message: "Saved" }]} onDismiss={onDismiss} />);

    const toast = document.querySelector(".deck-toast") as HTMLElement;
    expect(toast).toHaveTextContent("Saved");

    fireEvent.pointerDown(toast, { clientX: 200, pointerId: 1 });
    fireEvent.pointerMove(toast, { clientX: 320, pointerId: 1 });
    fireEvent.pointerUp(toast, { clientX: 320, pointerId: 1 });

    expect(onDismiss).toHaveBeenCalledWith("toast-1");
  });

  it("springs back when the swipe is too short", async () => {
    const onDismiss = vi.fn();
    render(<ToastViewport toasts={[{ id: "toast-1", message: "Saved" }]} onDismiss={onDismiss} />);

    const toast = document.querySelector(".deck-toast") as HTMLElement;
    fireEvent.pointerDown(toast, { clientX: 200, pointerId: 1 });
    fireEvent.pointerMove(toast, { clientX: 220, pointerId: 1 });
    fireEvent.pointerUp(toast, { clientX: 220, pointerId: 1 });

    expect(onDismiss).not.toHaveBeenCalled();
  });
});
