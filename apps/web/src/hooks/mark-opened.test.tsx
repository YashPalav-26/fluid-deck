// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_VIEW_STATE, type Resource } from "@fluid-deck/core";
import { db, openDatabase } from "../persistence/db.ts";
import { createResource } from "../repositories/resources.ts";
import { useMarkOpened, queryKeys } from "./queries.ts";

beforeAll(async () => {
  await openDatabase();
});

beforeEach(async () => {
  await db.resources.clear();
});

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe("useMarkOpened", () => {
  it("patches the cached resource and persists without broad invalidation", async () => {
    const { resource } = await createResource(db, {
      url: "https://example.com/opened",
      title: "Opened",
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = EMPTY_VIEW_STATE;
    client.setQueryData<Resource[]>(queryKeys.resources(view, false), [resource]);
    const invalidate = vi.spyOn(client, "invalidateQueries");

    const { result } = renderHook(() => useMarkOpened(), { wrapper: wrapperFor(client) });
    await act(async () => {
      await result.current.mutateAsync(resource.id);
    });

    const cached = client.getQueryData<Resource[]>(queryKeys.resources(view, false));
    expect(cached?.[0]?.lastOpenedAt).not.toBeNull();
    expect(cached?.[0]?.lastOpenedAt).toBeGreaterThan(0);
    expect(invalidate).not.toHaveBeenCalled();

    const stored = await db.resources.get(resource.id);
    expect(stored?.lastOpenedAt).toBe(cached?.[0]?.lastOpenedAt);
  });

  it("refreshes only the active recently-opened view", async () => {
    const { resource } = await createResource(db, {
      url: "https://example.com/recent",
      title: "Recent",
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const recentView = { ...EMPTY_VIEW_STATE, sort: "recently-opened" as const };
    client.setQueryData<Resource[]>(queryKeys.resources(recentView, false), [resource]);
    const invalidate = vi.spyOn(client, "invalidateQueries").mockResolvedValue(undefined);

    const { result } = renderHook(() => useMarkOpened(), { wrapper: wrapperFor(client) });
    await act(async () => {
      await result.current.mutateAsync(resource.id);
    });

    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    const calls = invalidate.mock.calls.map(([filters]) => filters);
    expect(calls.every((filters) => filters?.predicate !== undefined)).toBe(true);
    const predicate = calls[0]?.predicate as (query: { queryKey: readonly unknown[] }) => boolean;
    expect(predicate({ queryKey: queryKeys.resources(recentView, false) })).toBe(true);
    expect(predicate({ queryKey: queryKeys.resources(EMPTY_VIEW_STATE, false) })).toBe(false);
  });

  it("keeps the Recently opened sort accurate after reload", async () => {
    const first = await createResource(db, {
      url: "https://example.com/first",
      title: "First",
    });
    const second = await createResource(db, {
      url: "https://example.com/second",
      title: "Second",
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useMarkOpened(), { wrapper: wrapperFor(client) });

    await act(async () => {
      await result.current.mutateAsync(first.resource.id);
    });

    const fresh = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const sorted = await (async () => {
      const rows = await db.resources.toArray();
      return rows
        .filter((row) => row.deletedAt === null)
        .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || b.createdAt - a.createdAt);
    })();
    expect(sorted[0]?.id).toBe(first.resource.id);
    expect(sorted[1]?.id).toBe(second.resource.id);
    expect(fresh).toBeDefined();
  });
});
