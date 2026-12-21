/** Opt-in 10k benchmark; `pnpm test` skips it unless FLUID_DECK_BENCH=1. */
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { FluidDeckDatabase } from "../src/persistence/db.ts";
import { checkIntegrity } from "../src/persistence/integrity.ts";
import { backfillResourceTypes } from "../src/services/type-backfill.ts";
import { startCoverColorInit } from "../src/services/cover-colors.ts";
import { getCollectionSummaries, getInboxCount } from "../src/services/library.ts";
import { seedBenchDatabase } from "./10k.fixture.ts";

const runBench = process.env.FLUID_DECK_BENCH === "1";

async function timed<T>(label: string, fn: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const start = performance.now();
  const value = await fn();
  const ms = Math.round((performance.now() - start) * 10) / 10;
  console.log(`[bench] ${label}: ${ms} ms`);
  return { value, ms };
}

describe.skipIf(!runBench)("10k benchmark", () => {
  it("measures baseline queries and boot work", async () => {
    const database = new FluidDeckDatabase(`fluid-deck-bench-${crypto.randomUUID()}`);
    await database.open();
    try {
      const seed = await timed("seed 10k", () => seedBenchDatabase(database));
      console.log(`[bench] seed: ${JSON.stringify(seed.value)}`);

      const summaries = await timed("collection summaries", () =>
        getCollectionSummaries(database),
      );
      const summed = summaries.value.reduce((total, entry) => total + entry.count, 0);
      console.log(`[bench] summary count total: ${summed}`);

      const inbox = await timed("inbox count", () => getInboxCount(database));
      expect(inbox.value).toBe(seed.value.liveCount);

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
});
