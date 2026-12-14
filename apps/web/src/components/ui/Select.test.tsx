// @vitest-environment jsdom
/**
 * The AnimatedSelect contract: it opens from the button, picks with a click or
 * the arrow keys, lights the hovered row, filters a long list, and keeps the
 * hidden native select in sync for `getByLabel` / `selectOption`.
 *
 * The last block is the modal case: inside `DialogShell` the list must render
 * in the dialog, hover and pick, and close on Escape without closing the dialog.
 */
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AnimatedSelect } from "./Select.tsx";
import type { SelectOption } from "./Select.tsx";
import { DialogShell } from "../../features/dialogs/DialogShell.tsx";

const FRUIT: SelectOption[] = [
  { value: "", label: "Any fruit" },
  { value: "apple", label: "Apple" },
  { value: "apricot", label: "Apricot" },
  { value: "banana", label: "Banana" },
  { value: "blackberry", label: "Blackberry" },
  { value: "blueberry", label: "Blueberry" },
  { value: "cherry", label: "Cherry" },
  { value: "grape", label: "Grape" },
  { value: "lemon", label: "Lemon" },
  { value: "mango", label: "Mango" },
  { value: "orange", label: "Orange" },
];

function stubMatchMedia(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

beforeAll(() => stubMatchMedia(false));
afterEach(() => {
  cleanup();
  stubMatchMedia(false);
});

function Picker({
  options = FRUIT,
  onChange,
}: {
  options?: SelectOption[];
  onChange?: (value: string) => void;
}) {
  const [value, setValue] = useState("");
  return (
    <AnimatedSelect
      label="Fruit"
      value={value}
      options={options}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

const trigger = () => screen.getByRole("button", { name: /^Fruit:/ });

/** The same picker, mounted in a modal dialog. */
function DialogPicker({ onChange }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <DialogShell open onOpenChange={() => undefined} title="Pick a fruit">
      <AnimatedSelect
        label="Fruit"
        value={value}
        options={FRUIT}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
    </DialogShell>
  );
}

describe("AnimatedSelect", () => {
  it("opens the list and reports the clicked option", () => {
    const onChange = vi.fn();
    render(<Picker onChange={onChange} />);

    fireEvent.click(trigger());
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("option", { name: "Banana" }));
    expect(onChange).toHaveBeenCalledWith("banana");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(trigger()).toHaveTextContent("Banana");
  });

  it("walks the rows with the arrow keys and picks on Enter", () => {
    const onChange = vi.fn();
    render(<Picker onChange={onChange} />);

    // The first press opens on the current choice, the second moves past it.
    fireEvent.keyDown(trigger(), { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(trigger(), { key: "ArrowDown" });
    fireEvent.keyDown(trigger(), { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith("apple");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("lights the hovered row", () => {
    render(<Picker />);
    fireEvent.click(trigger());

    const apple = screen.getByRole("option", { name: "Apple" });
    fireEvent.pointerOver(apple);
    expect(apple).toHaveAttribute("data-highlighted");
  });

  it("filters a long list from the search box", () => {
    render(<Picker />);
    fireEvent.click(trigger());

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ber" } });
    // "Any fruit" is a clear-all row, so it survives the filter.
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Any fruit",
      "Blackberry",
      "Blueberry",
    ]);
  });

  it("keeps the hidden native select in sync both ways", () => {
    const onChange = vi.fn();
    render(<Picker onChange={onChange} />);

    const select = screen.getByLabelText("Fruit") as HTMLSelectElement;
    expect(select).toHaveValue("");
    fireEvent.change(select, { target: { value: "mango" } });

    expect(onChange).toHaveBeenCalledWith("mango");
    expect(trigger()).toHaveTextContent("Mango");
    expect(select).toHaveValue("mango");
  });

  it("renders its list inside the dialog that holds it", async () => {
    render(<DialogPicker />);
    fireEvent.click(trigger());

    const list = await screen.findByRole("listbox");
    // Portalled into the dialog, not beside it: that is what keeps it
    // hoverable, clickable and inside the focus trap of a modal dialog.
    expect(list.closest("[data-dialog-content]")).not.toBeNull();
  });

  it("lights and picks a row inside a dialog without closing it", async () => {
    const onChange = vi.fn();
    render(<DialogPicker onChange={onChange} />);

    fireEvent.click(trigger());
    const banana = await screen.findByRole("option", { name: "Banana" });
    fireEvent.pointerOver(banana);
    expect(banana).toHaveAttribute("data-highlighted");

    fireEvent.click(banana);
    expect(onChange).toHaveBeenCalledWith("banana");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Pick a fruit" })).toBeInTheDocument();
  });

  it("closes only the list on Escape inside a dialog", async () => {
    render(<DialogPicker />);

    fireEvent.click(trigger());
    await screen.findByRole("listbox");

    fireEvent.keyDown(trigger(), { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Pick a fruit" })).toBeInTheDocument();
  });

  it("still opens and picks with reduced motion on", () => {
    stubMatchMedia(true);
    const onChange = vi.fn();
    render(<Picker onChange={onChange} />);

    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("option", { name: "Cherry" }));
    expect(onChange).toHaveBeenCalledWith("cherry");
  });
});
