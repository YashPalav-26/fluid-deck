// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, openDatabase } from "../../persistence/db.ts";
import { createCollection } from "../../repositories/collections.ts";
import { addResourceToCollection } from "../../repositories/relationships.ts";
import { createResource } from "../../repositories/resources.ts";
import { ToastProvider } from "../../contexts/toast.tsx";
import { InboxPage } from "./InboxPage.tsx";

beforeAll(async () => {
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
  await openDatabase();
});

beforeEach(async () => {
  await Promise.all([
    db.resources.clear(),
    db.collections.clear(),
    db.resourceCollections.clear(),
    db.tags.clear(),
    db.resourceTags.clear(),
  ]);
});

afterEach(() => cleanup());

async function seedInbox() {
  const first = await createResource(db, {
    url: "https://inbox.example/one",
    title: "First capture",
  });
  await createResource(db, { url: "https://inbox.example/two", title: "Second capture" });
  const folder = await createCollection(db, { name: "Reading", parentId: null });
  await addResourceToCollection(db, first.resource.id, folder.collection.id);
}

function renderInbox() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <InboxPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("InboxPage tabs", () => {
  it("switches between Dated and Linked and clears the selection on tab switch", async () => {
    await seedInbox();
    renderInbox();

    const firstBox = await screen.findByLabelText("Select First capture");
    const secondBox = screen.getByLabelText("Select Second capture");
    fireEvent.click(firstBox);
    fireEvent.click(secondBox);
    expect(firstBox).toBeChecked();
    expect(secondBox).toBeChecked();

    const bar = await screen.findByRole("group", { name: "Selected resources" });
    expect(bar).toHaveTextContent("2 resources selected");

    fireEvent.click(screen.getByRole("tab", { name: "Linked" }));

    const linkedBox = await screen.findByLabelText("Select First capture");
    expect(screen.queryByLabelText("Select Second capture")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Linked" })).toHaveAttribute("aria-selected", "true");
    expect(linkedBox).not.toBeChecked();
    await waitFor(() =>
      expect(screen.queryByRole("group", { name: "Selected resources" })).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("tab", { name: "Dated" }));

    await waitFor(() => expect(screen.getByLabelText("Select Second capture")).toBeInTheDocument());
    expect(screen.getByRole("tab", { name: "Dated" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Select First capture")).not.toBeChecked();
    expect(screen.getByLabelText("Select Second capture")).not.toBeChecked();
    expect(screen.queryByRole("group", { name: "Selected resources" })).not.toBeInTheDocument();
  });
});
