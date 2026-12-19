// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { db, openDatabase } from "../../persistence/db.ts";
import { createCollection } from "../../repositories/collections.ts";
import { ToastProvider } from "../../contexts/toast.tsx";
import { AddResourceDialog } from "./AddResourceDialog.tsx";

afterEach(() => cleanup());

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AddResourceDialog open onOpenChange={() => undefined} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("AddResourceDialog", () => {
  it("associates each field with an explicit label", async () => {
    await openDatabase();
    renderDialog();

    await screen.findByRole("dialog", { name: "Add resource" });
    for (const label of ["URL", "Title", "Type", "Collection", "Tags", "Notes"]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    // The visible control is the button; the labelled select is its mirror.
    expect(screen.getByRole("button", { name: /^Collection:/ })).toBeInTheDocument();
  });

  it("picks the Type from the list inside the modal", async () => {
    await openDatabase();
    renderDialog();

    await screen.findByRole("dialog", { name: "Add resource" });
    const field = screen.getByRole("button", { name: /^Type:/ });

    fireEvent.click(field);
    const option = await screen.findByRole("option", { name: "video" });
    fireEvent.pointerOver(option);
    expect(option).toHaveAttribute("data-highlighted");

    fireEvent.click(option);
    expect(screen.getByLabelText("Type")).toHaveValue("video");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Add resource" })).toBeInTheDocument();

    // Escape while the list is open closes the list only.
    fireEvent.click(field);
    await screen.findByRole("listbox");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Add resource" })).toBeInTheDocument();
  });

  it("keeps the combobox and the native Collection select in sync", async () => {
    await openDatabase();
    const { collection } = await createCollection(db, { name: "Parity Tools", parentId: null });
    renderDialog();

    await screen.findByRole("dialog", { name: "Add resource" });
    const field = screen.getByRole("button", { name: /^Collection:/ });

    fireEvent.click(field);
    expect(await screen.findByRole("option", { name: "Parity Tools" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("option", { name: "Parity Tools" }));
    const select = screen.getByLabelText("Collection") as HTMLSelectElement;
    expect(select.value).toBe(collection.id);

    // ...and driving the native select writes the field, so either path files
    // the resource into the same collection.
    fireEvent.change(select, { target: { value: "" } });
    expect(screen.getByRole("button", { name: /^Collection:/ })).toHaveTextContent("None");
    fireEvent.change(select, { target: { value: collection.id } });
    expect(screen.getByRole("button", { name: /^Collection:/ })).toHaveTextContent("Parity Tools");
  });

  it("pre-selects the detected type as the URL is typed and shows the Detected hint", async () => {
    await openDatabase();
    renderDialog();

    await screen.findByRole("dialog", { name: "Add resource" });
    expect(screen.queryByTestId("type-detected-hint")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("URL"), {
      target: { value: "https://github.com/lxgw/LxgwWenKai" },
    });

    expect(screen.getByLabelText("Type")).toHaveValue("github");
    expect(screen.getByTestId("type-detected-hint")).toBeInTheDocument();
  });

  it("pre-selects chat and skill for a ChatGPT link and a Claude skill repository", async () => {
    await openDatabase();
    renderDialog();

    await screen.findByRole("dialog", { name: "Add resource" });
    const url = screen.getByLabelText("URL");

    fireEvent.change(url, { target: { value: "https://chatgpt.com/c/abc-123" } });
    expect(screen.getByLabelText("Type")).toHaveValue("chat");
    expect(screen.getByTestId("type-detected-hint")).toBeInTheDocument();

    fireEvent.change(url, {
      target: { value: "https://github.com/anthropics/skills/tree/main/.claude/skills/pdf" },
    });
    expect(screen.getByLabelText("Type")).toHaveValue("skill");
    expect(screen.getByTestId("type-detected-hint")).toBeInTheDocument();
  });

  it("suggests a GitHub title while the user has not typed one", async () => {
    await openDatabase();
    renderDialog();

    await screen.findByRole("dialog", { name: "Add resource" });
    const url = screen.getByLabelText("URL");
    const title = screen.getByLabelText("Title");

    fireEvent.change(url, { target: { value: "https://github.com/lxgw/LxgwWenKai" } });
    expect(title).toHaveValue("lxgw/LxgwWenKai");

    fireEvent.change(url, { target: { value: "https://example.com/page" } });
    expect(title).toHaveValue("");
  });

  it("never overwrites a title the user typed", async () => {
    await openDatabase();
    renderDialog();

    await screen.findByRole("dialog", { name: "Add resource" });
    const url = screen.getByLabelText("URL");
    const title = screen.getByLabelText("Title");

    fireEvent.change(title, { target: { value: "My own title" } });
    fireEvent.change(url, { target: { value: "https://github.com/lxgw/LxgwWenKai" } });
    expect(title).toHaveValue("My own title");

    fireEvent.change(url, { target: { value: "https://github.com/org/other" } });
    expect(title).toHaveValue("My own title");
  });

  it("keeps a manual Type pick when the URL changes afterwards", async () => {
    await openDatabase();
    renderDialog();

    await screen.findByRole("dialog", { name: "Add resource" });
    const field = screen.getByRole("button", { name: /^Type:/ });
    fireEvent.click(field);
    fireEvent.click(await screen.findByRole("option", { name: "tool" }));

    fireEvent.change(screen.getByLabelText("URL"), {
      target: { value: "https://github.com/lxgw/LxgwWenKai" },
    });

    expect(screen.getByLabelText("Type")).toHaveValue("tool");
    expect(screen.queryByTestId("type-detected-hint")).not.toBeInTheDocument();
  });
});
