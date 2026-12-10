// @vitest-environment jsdom
/**
 * The combobox contract the app relies on: the popup opens on focus, typing
 * filters on the next frame, the arrow keys move the highlight, Enter picks,
 * and Escape closes the list without touching the surrounding form.
 */
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { Combobox, ComboboxInput, ComboboxItem, ComboboxList, ComboboxPopup } from "./combobox.tsx";

beforeAll(() => {
  // jsdom has no matchMedia; `useReducedMotion` asks it for the OS setting.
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

function Picker({ onSubmit = () => undefined }: { onSubmit?: () => void }) {
  const [value, setValue] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <Combobox value={value} onSelect={setValue}>
        <ComboboxInput label="File into" placeholder="None" />
        <ComboboxPopup>
          <ComboboxList>
            <ComboboxItem value="" index={0} rowCount={3}>
              None
            </ComboboxItem>
            <ComboboxItem value="a" index={1} rowCount={3}>
              Alpha
            </ComboboxItem>
            <ComboboxItem value="b" index={2} rowCount={3}>
              Beta
            </ComboboxItem>
          </ComboboxList>
        </ComboboxPopup>
      </Combobox>
    </form>
  );
}

describe("Combobox", () => {
  it("opens on focus and filters as the user types", () => {
    render(<Picker />);
    const field = screen.getByRole("combobox", { name: "File into" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    fireEvent.focus(field);
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    fireEvent.change(field, { target: { value: "be" } });
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent("Beta");
  });

  it("moves with the arrow keys and picks on Enter without submitting the form", () => {
    let submitted = 0;
    render(<Picker onSubmit={() => (submitted += 1)} />);
    const field = screen.getByRole("combobox", { name: "File into" });

    fireEvent.focus(field);
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "Enter" });

    expect(field).toHaveValue("Alpha");
    expect(submitted).toBe(0);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("closes on Escape and keeps the chosen value", () => {
    render(<Picker />);
    const field = screen.getByRole("combobox", { name: "File into" });

    fireEvent.focus(field);
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(field).toHaveValue("Alpha");

    fireEvent.focus(field);
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    // Prevented, so a surrounding dialog does not also close.
    const notCancelled = fireEvent.keyDown(field, { key: "Escape" });
    expect(notCancelled).toBe(false);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(field).toHaveValue("Alpha");
  });
});
