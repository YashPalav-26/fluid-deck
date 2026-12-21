import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Resource } from "@fluid-deck/core";
import { useTestDatabase } from "../testing/database-fixture.ts";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { listQuarantined } from "../persistence/quarantine.ts";
import { getPreference, setPreference } from "../repositories/preferences.ts";
import { COVER_COLORS_REBALANCED_KEY } from "./cover-colors.ts";
import { TYPE_BACKFILL_PREFERENCE_KEY, TYPE_CLASSIFIER_VERSION } from "./type-backfill.ts";
import { LAST_INTEGRITY_CHECK_KEY, runBootIntegrityCheck, startDeferredBootWork } from "./boot.ts";

const fixture = useTestDatabase();
let db: FluidDeckDatabase;
beforeEach(() => {
  db = fixture.db;
});

describe("runBootIntegrityCheck", () => {
  it("skips the scan when the last check is under 24 hours old", async () => {
    const now = 10_000_000_000;
    await setPreference(db, LAST_INTEGRITY_CHECK_KEY, String(now - 60 * 60 * 1000));
    await db.resources.add({
      id: crypto.randomUUID(),
      url: "not-a-url",
    } as unknown as Resource);

    const skipped = await runBootIntegrityCheck(db, { now: () => now });

    expect(skipped).toBeNull();
    expect(listQuarantined()).toEqual([]);
    expect(await getPreference(db, LAST_INTEGRITY_CHECK_KEY)).toBe(String(now - 60 * 60 * 1000));
  });

  it("runs the full scan after 24 hours and persists the check time", async () => {
    const now = 10_000_000_000;
    const later = now + 25 * 60 * 60 * 1000;
    await setPreference(db, LAST_INTEGRITY_CHECK_KEY, String(now));
    await db.resources.add({
      id: crypto.randomUUID(),
      url: "not-a-url",
    } as unknown as Resource);

    const report = await runBootIntegrityCheck(db, { now: () => later });

    expect(report?.ok).toBe(false);
    expect(listQuarantined()).toHaveLength(1);
    expect(await getPreference(db, LAST_INTEGRITY_CHECK_KEY)).toBe(String(later));
  });
});

describe("startDeferredBootWork", () => {
  it("schedules every task on idle and runs nothing before the callback fires", async () => {
    const scheduled: Array<() => void> = [];
    const queryClient = new QueryClient();
    const cancel = startDeferredBootWork(db, {
      queryClient,
      schedule: (cb) => {
        scheduled.push(cb);
        return () => undefined;
      },
    });

    expect(scheduled).toHaveLength(3);
    expect(await getPreference(db, TYPE_BACKFILL_PREFERENCE_KEY)).toBeUndefined();
    expect(await getPreference(db, COVER_COLORS_REBALANCED_KEY)).toBeUndefined();

    for (const callback of scheduled) callback();
    await vi.waitFor(async () =>
      expect(Number(await getPreference(db, LAST_INTEGRITY_CHECK_KEY))).toBeGreaterThan(0),
    );
    await vi.waitFor(async () =>
      expect(await getPreference(db, TYPE_BACKFILL_PREFERENCE_KEY)).toBe(TYPE_CLASSIFIER_VERSION),
    );
    await vi.waitFor(async () =>
      expect(await getPreference(db, COVER_COLORS_REBALANCED_KEY)).toBe("true"),
    );
    cancel();
  });

  it("cancels pending idle work cleanly", async () => {
    const scheduled: Array<() => void> = [];
    const queryClient = new QueryClient();
    const cancel = startDeferredBootWork(db, {
      queryClient,
      schedule: (cb) => {
        scheduled.push(cb);
        return () => undefined;
      },
    });

    cancel();
    for (const callback of scheduled) callback();
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(await getPreference(db, TYPE_BACKFILL_PREFERENCE_KEY)).toBeUndefined();
    expect(await getPreference(db, COVER_COLORS_REBALANCED_KEY)).toBeUndefined();
    expect(listQuarantined()).toEqual([]);
  });

  it("runs an in-flight task only once when scheduled twice", async () => {
    const scheduled: Array<() => void> = [];
    const queryClient = new QueryClient();
    const options = {
      queryClient,
      schedule: (cb: () => void) => {
        scheduled.push(cb);
        return () => undefined;
      },
    };
    startDeferredBootWork(db, options);
    startDeferredBootWork(db, options);

    for (const callback of scheduled) callback();
    await vi.waitFor(async () =>
      expect(Number(await getPreference(db, LAST_INTEGRITY_CHECK_KEY))).toBeGreaterThan(0),
    );
    await vi.waitFor(async () =>
      expect(await getPreference(db, COVER_COLORS_REBALANCED_KEY)).toBe("true"),
    );
    // The shared in-flight guard keeps the second scheduling from scanning again.
    expect(scheduled).toHaveLength(6);
  });
});
