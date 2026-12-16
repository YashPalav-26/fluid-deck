// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const hooks = vi.hoisted(() => ({
  purge: vi.fn(),
  empty: vi.fn(),
}));

vi.mock("../../hooks/queries.ts", () => ({
  usePurgeExpiredTrash: () => ({ mutate: hooks.purge, isPending: false }),
  useEmptyTrash: () => ({ mutate: hooks.empty, isPending: false }),
  useTrashCounts: () => ({ data: { totalTrashCount: 2, expiredTrashCount: 1 } }),
  useRetentionDays: () => ({ data: 7 }),
}));

import { ToastProvider } from "../../contexts/toast.tsx";
import { EmptyTrashButton, PurgeExpiredButton, TrashViewActions } from "./TrashActions.tsx";

afterEach(() => cleanup());

beforeEach(() => {
  hooks.purge.mockReset();
  hooks.empty.mockReset();
});

function withToast(children: ReactNode) {
  return <ToastProvider>{children}</ToastProvider>;
}

describe("PurgeExpiredButton", () => {
  it("stays disabled with no badge when nothing is expired, and shows the count when items expire", () => {
    const { rerender } = render(
      withToast(<PurgeExpiredButton expiredCount={0} retentionDays={7} />),
    );

    const disabled = screen.getByRole("button", { name: "Purge expired" });
    expect(disabled).toBeDisabled();
    expect(disabled).not.toHaveTextContent("0");

    rerender(withToast(<PurgeExpiredButton expiredCount={3} retentionDays={7} />));

    const enabled = screen.getByRole("button", { name: /Purge expired/ });
    expect(enabled).toBeEnabled();
    expect(enabled).toHaveTextContent("3");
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

    fireEvent.click(screen.getByRole("button", { name: /Purge expired/ }));

    const dialog = await screen.findByRole("alertdialog", { name: "Purge 2 expired items?" });
    expect(dialog).toHaveTextContent("older than 7 days");
    fireEvent.click(within(dialog).getByRole("button", { name: "Purge expired" }));

    await waitFor(() =>
      expect(hooks.purge).toHaveBeenCalledWith({ retentionDays: 7 }, expect.any(Object)),
    );
    expect(await screen.findByText("Purged 2 expired items")).toBeInTheDocument();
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

    fireEvent.click(screen.getByRole("button", { name: "Empty trash (2)" }));

    const dialog = await screen.findByRole("alertdialog", {
      name: "Empty trash? 2 items will be deleted permanently.",
    });
    expect(dialog).toHaveAttribute("data-testid", "alert-dialog-panel");
    expect(hooks.empty).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Empty trash" }));

    await waitFor(() => expect(hooks.empty).toHaveBeenCalledWith(undefined, expect.any(Object)));
    expect(await screen.findByText("Emptied 2 items from trash")).toBeInTheDocument();
  });
});

describe("TrashViewActions", () => {
  it("keeps both purge and empty actions next to the trash summary", async () => {
    render(withToast(<TrashViewActions />));

    expect(screen.getByText(/2 items in trash/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Purge expired/ })).toHaveTextContent("1");
    expect(screen.getByRole("button", { name: "Empty trash (2)" })).toBeEnabled();
  });
});
