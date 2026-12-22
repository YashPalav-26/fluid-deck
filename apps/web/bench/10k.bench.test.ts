/** Opt-in 10k benchmark; `pnpm test` skips it unless FLUID_DECK_BENCH=1. */
import "fake-indexeddb/auto";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { FluidDeckDatabase } from "../src/persistence/db.ts";
import { checkIntegrity } from "../src/persistence/integrity.ts";
import { backfillResourceTypes } from "../src/services/type-backfill.ts";
import { startCoverColorInit } from "../src/services/cover-colors.ts";
import { startDeferredBootWork } from "../src/services/boot.ts";
import {
  getCollectionCounts,
  getCollectionSummaries,
  getInboxCount,
} from "../src/services/library.ts";
import { seedBenchDatabase } from "./10k.fixture.ts";

const runBench = process.env.FLUID_DECK_BENCH === "1";

async function timed<T>(label: string, fn: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const start = performance.now();
  const value = await fn();
  const ms = Math.round((performance.now() - start) * 10) / 10;
  console.log(`[bench] ${label}: ${ms} ms`);
  return { value, ms };
}

async function freshDatabase(label: string): Promise<FluidDeckDatabase> {
  const database = new FluidDeckDatabase(`fluid-deck-bench-${label}-${crypto.randomUUID()}`);
  await timed("open database", () => database.open());
  return database;
}

describe.skipIf(!runBench)("10k benchmark", () => {
  it("measures queries and sync boot on a seeded 10k library", async () => {
    const database = await freshDatabase("sync");
    try {
      const seed = await timed("seed 10k", () => seedBenchDatabase(database));
      console.log(`[bench] seed: ${JSON.stringify(seed.value)}`);

      const summaries = await timed("collection summaries (covers)", () =>
        getCollectionSummaries(database),
      );
      const counts = await timed("collection counts (count-only)", () =>
        getCollectionCounts(database),
      );
      expect(
        counts.value.map((entry) => ({ id: entry.collection.id, count: entry.count })),
      ).toEqual(summaries.value.map((entry) => ({ id: entry.collection.id, count: entry.count })));

      const inbox = await timed("inbox count", () => getInboxCount(database));
      expect(inbox.value).toBe(seed.value.unorganizedLiveCount);

      const integrity = await timed("boot integrity check", () => checkIntegrity(database));
      expect(integrity.value.counts.resources).toBe(10_000);
      const backfill = await timed("boot type backfill", () => backfillResourceTypes(database));
      console.log(`[bench] type backfill updated: ${backfill.value.updated}`);
      await timed("boot cover color init", () => startCoverColorInit(database));
    } finally {
      database.close();
      await database.delete();
    }
  }, 600_000);

  it("measures deferred boot after first paint", async () => {
    const database = await freshDatabase("deferred");
    try {
      await seedBenchDatabase(database);
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const scheduled: Array<() => void> = [];

      const start = performance.now();
      const cancel = startDeferredBootWork(database, {
        queryClient,
        schedule: (callback) => {
          const timer = setTimeout(() => {
            scheduled.push(callback);
            callback();
          }, 0);
          return () => clearTimeout(timer);
        },
      });
      // Render happens now: the schedule call never awaits the scans.
      const renderMs = Math.round((performance.now() - start) * 10) / 10;
      console.log(`[bench] deferred boot render after open: ${renderMs} ms`);

      // Wait for all three idle tasks to finish by their persisted markers.
      const deadline = Date.now() + 120_000;
      while (Date.now() < deadline) {
        const [integrity, backfill, cover] = await Promise.all([
          database.preferences.get("lastIntegrityCheckAt"),
          database.preferences.get("typeBackfillVersion"),
          database.preferences.get("coverColorsRebalancedV1"),
        ]);
        if (integrity && backfill && cover?.value === "true") break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const totalMs = Math.round((performance.now() - start) * 10) / 10;
      console.log(`[bench] deferred boot total background work: ${totalMs} ms`);
      expect(scheduled.length).toBeGreaterThanOrEqual(3);
      cancel();
    } finally {
      database.close();
      await database.delete();
    }
  }, 600_000);
});
