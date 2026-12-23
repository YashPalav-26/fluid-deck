// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LibraryToolbar } from "./LibraryToolbar.tsx";

afterEach(() => cleanup());

describe("LibraryToolbar", () => {
  it("exposes a labelled layout group with one pressed view option", () => {
    render(<LibraryToolbar viewMode="grid" onViewModeChange={vi.fn()} />);

    expect(screen.getByRole("group", { name: "Layout" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Grid view" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "List view" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("asks for the other view and follows the pressed state it is given", () => {
    const onViewModeChange = vi.fn();
    const { rerender } = render(
      <LibraryToolbar viewMode="grid" onViewModeChange={onViewModeChange} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    expect(onViewModeChange).toHaveBeenCalledWith("list");

    rerender(<LibraryToolbar viewMode="list" onViewModeChange={onViewModeChange} />);
    expect(screen.getByRole("button", { name: "List view" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Grid view" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    fireEvent.click(screen.getByRole("button", { name: "Grid view" }));
    expect(onViewModeChange).toHaveBeenLastCalledWith("grid");
  });

  it("keeps both options as focusable, keyboard-activatable buttons", () => {
    const onViewModeChange = vi.fn();
    render(<LibraryToolbar viewMode="grid" onViewModeChange={onViewModeChange} />);

    const list = screen.getByRole("button", { name: "List view" });
    expect(list).toHaveAttribute("type", "button");
    list.focus();
    expect(list).toHaveFocus();
    fireEvent.click(list);
    expect(onViewModeChange).toHaveBeenCalledTimes(1);
  });

  it("shows the Save view trigger only when a view has criteria", () => {
    const onSaveView = vi.fn();
    const { rerender } = render(
      <LibraryToolbar viewMode="grid" onViewModeChange={vi.fn()} onSaveView={onSaveView} />,
    );
    expect(screen.queryByRole("button", { name: "Save view" })).not.toBeInTheDocument();

    rerender(
      <LibraryToolbar
        viewMode="grid"
        onViewModeChange={vi.fn()}
        onSaveView={onSaveView}
        canSaveView
      />,
    );
    const trigger = screen.getByRole("button", { name: "Save view" });
    fireEvent.click(trigger);
    expect(onSaveView).toHaveBeenCalledTimes(1);
  });
});
