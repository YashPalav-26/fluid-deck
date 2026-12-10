// @vitest-environment jsdom
/**
 * The ripple must not cost the button its contract: `variant`, `size`, `ref`,
 * `type`, `disabled` and the click handler behave as before, on top of the
 * press that Animate UI's ripple button adds.
 */
import { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "./Button.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Button", () => {
  it("keeps variant, size, type and the forwarded ref", () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <Button ref={ref} variant="primary" size="sm">
        Save
      </Button>,
    );

    const button = screen.getByRole("button", { name: "Save" });
    expect(ref.current).toBe(button);
    expect(button).toHaveAttribute("type", "button");
    expect(button.className).toContain("bg-accent");
    expect(button.className).toContain("h-8");
  });

  it("runs the click handler once and spawns one ripple from the pointer", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 100,
      bottom: 40,
      width: 100,
      height: 40,
      toJSON: () => ({}),
    } as DOMRect);

    const onClick = vi.fn();
    render(
      <Button variant="secondary" onClick={onClick}>
        Add
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Add" });

    fireEvent.click(button, { clientX: 40, clientY: 20 });

    expect(onClick).toHaveBeenCalledTimes(1);
    const ripples = button.querySelectorAll('span[aria-hidden="true"]');
    expect(ripples).toHaveLength(1);
  });

  it("passes disabled and the caller's style through", () => {
    render(
      <Button variant="danger" disabled style={{ marginTop: 4 }}>
        Delete
      </Button>,
    );

    const button = screen.getByRole("button", { name: "Delete" });
    expect(button).toBeDisabled();
    expect(button.style.marginTop).toBe("4px");
  });
});
