// @vitest-environment jsdom
import { useCallback, useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EMPTY_VIEW_STATE, type ViewState } from "@fluid-deck/core";

const items = vi.hoisted(() => ({
  collections: [{ id: "col-1", name: "AI Tools" }],
  tags: [{ id: "tag-1", name: "React", normalizedName: "react" }],
  savedViews: [] as Array<{ id: string; name: string; view: ViewState }>,
}));

vi.mock("./palette-items.ts", () => ({
  useCollectionItems: () => items.collections,
  useTagItems: () => items.tags,
  useSavedViewItems: () => items.savedViews,
}));

import { CommandPalette, usePaletteShortcut, type PaletteActions } from "./CommandPalette.tsx";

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
  Element.prototype.scrollIntoView = vi.fn() as unknown as typeof Element.prototype.scrollIntoView;
  if (typeof globalThis.ResizeObserver === "undefined") {
    class ResizeObserverStub {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
  }
});

afterEach(() => {
  cleanup();
  items.savedViews = [];
});

function makeActions() {
  return {
    goAll: vi.fn(),
    goTrash: vi.fn(),
    goInbox: vi.fn(),
    goSettings: vi.fn(),
    selectCollection: vi.fn(),
    selectTag: vi.fn(),
    newCollection: vi.fn(),
    newTag: vi.fn(),
    toggleTheme: vi.fn(),
    openSavedView: vi.fn(),
    saveCurrentView: vi.fn(),
    canSaveView: false,
  };
}

function Harness({ actions }: { actions: PaletteActions }) {
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((value) => !value), []);
  usePaletteShortcut(toggle);
  return <CommandPalette open={open} onOpenChange={setOpen} actions={actions} />;
}

async function openWithCtrlK() {
  fireEvent.keyDown(document, { key: "k", ctrlKey: true });
  return screen.findByRole("combobox", { name: "Command palette" });
}

describe("CommandPalette", () => {
  it("opens with Ctrl+K and closes on Escape", async () => {
    render(<Harness actions={makeActions()} />);

    const input = await openWithCtrlK();
    expect(input).toBeInTheDocument();

    fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("combobox", { name: "Command palette" })).not.toBeInTheDocument(),
    );
  });

  it("opens and closes with Cmd+K", async () => {
    render(<Harness actions={makeActions()} />);

    fireEvent.keyDown(document, { key: "K", metaKey: true });
    await screen.findByRole("combobox", { name: "Command palette" });

    fireEvent.keyDown(document, { key: "k", metaKey: true });
    await waitFor(() =>
      expect(screen.queryByRole("combobox", { name: "Command palette" })).not.toBeInTheDocument(),
    );
  });

  it("filters navigation, command, collection and tag items by the query", async () => {
    render(<Harness actions={makeActions()} />);
    const input = await openWithCtrlK();

    expect(screen.getByText("Go to trash")).toBeInTheDocument();
    expect(screen.getByText("AI Tools")).toBeInTheDocument();
    expect(screen.getByText("React")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "trash" } });
    await waitFor(() => expect(screen.queryByText("Open settings")).not.toBeInTheDocument());
    expect(screen.getByText("Go to trash")).toBeInTheDocument();
    expect(screen.queryByText("AI Tools")).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "AI Tools" } });
    await waitFor(() => expect(screen.queryByText("Go to trash")).not.toBeInTheDocument());
    expect(screen.getByText("AI Tools")).toBeInTheDocument();
    expect(screen.queryByText("React")).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "react" } });
    await waitFor(() => expect(screen.queryByText("AI Tools")).not.toBeInTheDocument());
    expect(screen.getByText("React")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "zzz" } });
    expect(await screen.findByText("No matching commands.")).toBeInTheDocument();
  });

  it("runs the item selected with the arrow keys on Enter", async () => {
    const actions = makeActions();
    render(<Harness actions={actions} />);
    const input = await openWithCtrlK();

    const actionFor: Record<string, keyof ReturnType<typeof makeActions>> = {
      "Go to all resources": "goAll",
      "Go to trash": "goTrash",
      "Open capture inbox": "goInbox",
      "Open settings": "goSettings",
      "New collection": "newCollection",
      "New tag": "newTag",
      "Toggle theme": "toggleTheme",
      "AI Tools": "selectCollection",
      React: "selectTag",
    };

    fireEvent.keyDown(input, { key: "ArrowDown" });
    const selected = document.querySelector('[data-selected="true"]');
    expect(selected).not.toBeNull();
    const action = actionFor[selected?.textContent?.trim() ?? ""];
    expect(action).toBeDefined();

    fireEvent.keyDown(input, { key: "Enter" });

    expect(actions[action!]).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.queryByRole("combobox", { name: "Command palette" })).not.toBeInTheDocument(),
    );
  });

  it("opens a saved view by name from the palette", async () => {
    const actions = makeActions();
    const view = { ...EMPTY_VIEW_STATE, q: "react", type: "article" as const };
    items.savedViews = [{ id: "view-1", name: "React reading", view }];
    render(<Harness actions={actions} />);
    const input = await openWithCtrlK();

    fireEvent.change(input, { target: { value: "react reading" } });
    const item = await screen.findByText("React reading");
    fireEvent.click(item);

    expect(actions.openSavedView).toHaveBeenCalledWith(view);
  });

  it("shows Save current view only when the current view has criteria", async () => {
    const actions = makeActions();
    const { rerender } = render(<Harness actions={actions} />);
    await openWithCtrlK();
    expect(screen.queryByText("Save current view")).not.toBeInTheDocument();

    actions.canSaveView = true;
    rerender(<Harness actions={actions} />);
    const input = screen.getByRole("combobox", { name: "Command palette" });
    fireEvent.change(input, { target: { value: "save current" } });
    fireEvent.click(await screen.findByText("Save current view"));

    expect(actions.saveCurrentView).toHaveBeenCalledTimes(1);
  });
});
