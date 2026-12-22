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
import { GRID_WINDOW_SIZE } from "../../services/library.ts";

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

function renderInbox(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <InboxPage />
        </ToastProvider>
      </QueryClientProvider>,
    ),
  };
}

describe("InboxPage tabs", () => {
  it("shows only live unorganized in Dated and switches to filed resources in Linked", async () => {
    await seedInbox();
    renderInbox();

    const secondBox = await screen.findByLabelText("Select Second capture");
    expect(screen.queryByLabelText("Select First capture")).not.toBeInTheDocument();
    fireEvent.click(secondBox);
    expect(secondBox).toBeChecked();

    const bar = await screen.findByRole("group", { name: "Selected resources" });
    expect(bar).toHaveTextContent("1 resource selected");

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
    expect(screen.queryByLabelText("Select First capture")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Select Second capture")).not.toBeChecked();
    expect(screen.queryByRole("group", { name: "Selected resources" })).not.toBeInTheDocument();
  });
});

describe("InboxPage window", () => {
  it("windows at 50 items and reveals the rest on Show more", async () => {
    for (let index = 0; index < GRID_WINDOW_SIZE + 5; index += 1) {
      const label = index.toString().padStart(2, "0");
      await createResource(db, {
        url: `https://inbox.example/${label}`,
        title: `Capture ${label}`,
      });
    }
    renderInbox();

    await screen.findByLabelText("Select Capture 54");
    expect(screen.getAllByRole("checkbox")).toHaveLength(GRID_WINDOW_SIZE);
    expect(screen.queryByLabelText("Select Capture 00")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));

    await waitFor(() => expect(screen.getAllByRole("checkbox")).toHaveLength(55));
    expect(screen.getByLabelText("Select Capture 00")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("keeps the expanded window across reference updates", async () => {
    for (let index = 0; index < GRID_WINDOW_SIZE + 5; index += 1) {
      const label = index.toString().padStart(2, "0");
      await createResource(db, {
        url: `https://inbox.example/${label}`,
        title: `Capture ${label}`,
      });
    }
    const { client } = renderInbox();
    await screen.findByLabelText("Select Capture 54");
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(screen.getAllByRole("checkbox")).toHaveLength(55));

    await createResource(db, { url: "https://inbox.example/new", title: "Newest capture" });
    await client.invalidateQueries({ queryKey: ["inbox"] });

    await screen.findByLabelText("Select Newest capture");
    // Expanded to 100, so the 56th resource is visible without another click.
    expect(screen.getAllByRole("checkbox")).toHaveLength(56);
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });
});
