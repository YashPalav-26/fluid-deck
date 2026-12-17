// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const hooks = vi.hoisted(() => ({
  purge: vi.fn(),
  empty: vi.fn(),
  retention: vi.fn(),
  counts: vi.fn(),
}));

vi.mock("../../hooks/queries.ts", () => ({
  usePurgeExpiredTrash: () => ({ mutate: hooks.purge, isPending: false }),
  useEmptyTrash: () => ({ mutate: hooks.empty, isPending: false }),
  usePurgeRetentionDays: () => hooks.retention(),
  useTrashCounts: (days: number | undefined, options?: { enabled?: boolean }) =>
    hooks.counts(days, options),
}));

import { ToastProvider } from "../../contexts/toast.tsx";
import { EmptyTrashButton, PurgeExpiredButton, TrashViewActions } from "./TrashActions.tsx";

afterEach(() => cleanup());

beforeEach(() => {
  hooks.purge.mockReset();
  hooks.empty.mockReset();
  hooks.retention.mockReset().mockReturnValue({ data: 7 });
  hooks.counts.mockReset().mockReturnValue({ data: { totalTrashCount: 2, expiredTrashCount: 1 } });
});

function withToast(children: ReactNode) {
  return <ToastProvider>{children}</ToastProvider>;
}

describe("PurgeExpiredButton", () => {
  it("stays disabled with no badge when nothing is expired, and shows the count when items expire", () => {
    const { rerender } = render(
      withToast(<PurgeExpiredButton expiredCount={0} retentionDays={7} />),
    );

    const disabled = screen.getByRole("button", { name: "Purge expired, 0 items" });
    expect(disabled).toBeDisabled();
    expect(disabled).not.toHaveTextContent("0");

    rerender(withToast(<PurgeExpiredButton expiredCount={3} retentionDays={7} />));

    const enabled = screen.getByRole("button", { name: "Purge expired, 3 items" });
    expect(enabled).toBeEnabled();
    expect(enabled).toHaveTextContent("3");
  });

  it("can be disabled by a parent guard while keeping its spoken count", () => {
    render(withToast(<PurgeExpiredButton expiredCount={2} retentionDays={7} disabled />));

    const button = screen.getByRole("button", { name: "Purge expired, 2 items" });
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent("2");
  });

  it("confirms the purge and shows a toast with the purged count", async () => {
    hooks.purge.mockImplementation(
      (
        _vars: { retentionDays: number },
        options?: { onSuccess?: (result: { purged: number }) => void },
      ) => {
        options?.onSuccess?.({ purged: 2 });
      },
    );
    render(withToast(<PurgeExpiredButton expiredCount={2} retentionDays={7} />));

    fireEvent.click(screen.getByRole("button", { name: "Purge expired, 2 items" }));

    const dialog = await screen.findByRole("alertdialog", { name: "Purge 2 expired items?" });
    expect(dialog).toHaveTextContent("older than 7 days");
    fireEvent.click(within(dialog).getByRole("button", { name: "Purge expired" }));

    await waitFor(() =>
      expect(hooks.purge).toHaveBeenCalledWith({ retentionDays: 7 }, expect.any(Object)),
    );
    expect(await screen.findByText("Purged 2 expired items")).toBeInTheDocument();
  });

  it("uses singular wording for one expired item", async () => {
    render(withToast(<PurgeExpiredButton expiredCount={1} retentionDays={7} />));

    expect(screen.getByRole("button", { name: "Purge expired, 1 item" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Purge expired, 1 item" }));

    const dialog = await screen.findByRole("alertdialog", { name: "Purge 1 expired item?" });
    expect(dialog).toHaveTextContent("Permanently deletes 1 item older than 7 days");
  });

  it("shows an error toast when the purge fails", async () => {
    hooks.purge.mockImplementation(
      (_vars: { retentionDays: number }, options?: { onError?: () => void }) => {
        options?.onError?.();
      },
    );
    render(withToast(<PurgeExpiredButton expiredCount={2} retentionDays={7} />));

    fireEvent.click(screen.getByRole("button", { name: "Purge expired, 2 items" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Purge 2 expired items?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Purge expired" }));

    expect(await screen.findByText("Could not purge expired items")).toBeInTheDocument();
  });
});

describe("EmptyTrashButton", () => {
  it("asks for confirmation through AlertDialogShell before emptying the trash", async () => {
    hooks.empty.mockImplementation(
      (_vars: undefined, options?: { onSuccess?: (result: { emptied: number }) => void }) => {
        options?.onSuccess?.({ emptied: 2 });
      },
    );
    render(withToast(<EmptyTrashButton totalCount={2} />));

    fireEvent.click(screen.getByRole("button", { name: "Empty trash, 2 items" }));

    const dialog = await screen.findByRole("alertdialog", {
      name: "Empty 2 trashed items?",
    });
    expect(dialog).toHaveAttribute("data-testid", "alert-dialog-panel");
    expect(hooks.empty).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Empty trash" }));

    await waitFor(() => expect(hooks.empty).toHaveBeenCalledWith(undefined, expect.any(Object)));
    expect(await screen.findByText("Emptied 2 items from trash")).toBeInTheDocument();
  });

  it("uses singular wording for one trashed item", async () => {
    render(withToast(<EmptyTrashButton totalCount={1} />));

    fireEvent.click(screen.getByRole("button", { name: "Empty trash, 1 item" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Empty 1 trashed item?" });
    expect(dialog).toHaveTextContent("Permanently deletes all 1 item in trash");
  });

  it("reports an already-empty trash without claiming a deletion", async () => {
    hooks.empty.mockImplementation(
      (_vars: undefined, options?: { onSuccess?: (result: { emptied: number }) => void }) => {
        options?.onSuccess?.({ emptied: 0 });
      },
    );
    render(withToast(<EmptyTrashButton totalCount={2} />));

    fireEvent.click(screen.getByRole("button", { name: "Empty trash, 2 items" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Empty 2 trashed items?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Empty trash" }));

    expect(await screen.findByText("Trash was already empty")).toBeInTheDocument();
  });

  it("shows an error toast when emptying fails", async () => {
    hooks.empty.mockImplementation((_vars: undefined, options?: { onError?: () => void }) => {
      options?.onError?.();
    });
    render(withToast(<EmptyTrashButton totalCount={2} />));

    fireEvent.click(screen.getByRole("button", { name: "Empty trash, 2 items" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Empty 2 trashed items?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Empty trash" }));

    expect(await screen.findByText("Could not empty trash")).toBeInTheDocument();
  });
});

describe("TrashViewActions", () => {
  it("queries counts only after the saved retention window has settled", () => {
    hooks.retention.mockReturnValue({ data: undefined });
    render(withToast(<TrashViewActions />));

    expect(hooks.counts).toHaveBeenCalledWith(undefined, { enabled: false });
    expect(screen.queryByRole("button", { name: /Purge expired/ })).not.toBeInTheDocument();
  });

  it("keeps both purge and empty actions next to the trash summary", async () => {
    render(withToast(<TrashViewActions />));

    expect(hooks.counts).toHaveBeenCalledWith(7, { enabled: true });
    expect(screen.getByText(/2 items in trash/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Purge expired, 1 item" })).toHaveTextContent(
      "1",
    );
    expect(screen.getByRole("button", { name: "Empty trash, 2 items" })).toBeEnabled();
  });
});
