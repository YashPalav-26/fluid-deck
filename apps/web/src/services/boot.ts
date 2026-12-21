/** Post-paint boot work: idle scheduling, 24h integrity scan, versioned type backfill, cover-color init. */
import type { QueryClient } from "@tanstack/react-query";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { checkIntegrity, type IntegrityReport } from "../persistence/integrity.ts";
import { getPreference, setPreference } from "../repositories/preferences.ts";
import { setBootIntegrityReport } from "./boot-status.ts";
import { startCoverColorInit } from "./cover-colors.ts";
import { backfillResourceTypesOnce, type TypeBackfillResult } from "./type-backfill.ts";

export const LAST_INTEGRITY_CHECK_KEY = "lastIntegrityCheckAt";
export const INTEGRITY_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const IDLE_TIMEOUT_MS = 2000;

const integrityInFlight = new WeakMap<FluidDeckDatabase, Promise<IntegrityReport | null>>();

export interface IdleScheduler {
  (callback: () => void): () => void;
}

/** requestIdleCallback when present, otherwise a setTimeout fallback; both return a cancel hook. */
export function scheduleIdle(callback: () => void): () => void {
  const idle = (
    globalThis as {
      requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    }
  ).requestIdleCallback;
  if (typeof idle === "function") {
    const handle = idle(callback, { timeout: IDLE_TIMEOUT_MS });
    return () => {
      (globalThis as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(handle);
    };
  }
  const timer = setTimeout(callback, 0);
  return () => clearTimeout(timer);
}

async function checkIntegrityOnce(
  database: FluidDeckDatabase,
  options: { now?: () => number },
): Promise<IntegrityReport | null> {
  const now = options.now ?? Date.now;
  const stored = await getPreference(database, LAST_INTEGRITY_CHECK_KEY).catch(() => "");
  const last = Number(stored);
  const at = now();
  if (Number.isFinite(last) && last > 0 && at - last < INTEGRITY_CHECK_INTERVAL_MS) return null;

  const report = await checkIntegrity(database);
  await setPreference(database, LAST_INTEGRITY_CHECK_KEY, String(at)).catch(() => undefined);
  return report;
}

/** Runs the read-only scan unless the last persisted check is under 24 hours old. */
export function runBootIntegrityCheck(
  database: FluidDeckDatabase,
  options: { now?: () => number } = {},
): Promise<IntegrityReport | null> {
  const existing = integrityInFlight.get(database);
  if (existing) return existing;
  const run = checkIntegrityOnce(database, options).finally(() => {
    integrityInFlight.delete(database);
  });
  integrityInFlight.set(database, run);
  return run;
}

export interface DeferredBootOptions {
  queryClient: QueryClient;
  now?: () => number;
  schedule?: IdleScheduler;
}

/** Schedules each post-paint task independently; cleanup cancels every pending idle callback. */
export function startDeferredBootWork(
  database: FluidDeckDatabase,
  options: DeferredBootOptions,
): () => void {
  const schedule = options.schedule ?? scheduleIdle;
  let cancelled = false;
  const cancels: Array<() => void> = [];

  cancels.push(
    schedule(() => {
      if (cancelled) return;
      void runBootIntegrityCheck(database, { now: options.now })
        .then((report) => {
          if (cancelled || report === null) return;
          setBootIntegrityReport(report);
        })
        .catch((error) => console.error("[Fluid Deck] integrity check failed", error));
    }),
  );

  cancels.push(
    schedule(() => {
      if (cancelled) return;
      void backfillResourceTypesOnce(database)
        .then((result: TypeBackfillResult) => {
          if (cancelled || result.updated === 0) return;
          // Types feed filters and search facets, so refresh them once the rare backfill lands.
          void options.queryClient.invalidateQueries({ queryKey: ["resources"] });
          void options.queryClient.invalidateQueries({ queryKey: ["search"] });
        })
        .catch((error) => console.error("[Fluid Deck] type backfill failed", error));
    }),
  );

  cancels.push(
    schedule(() => {
      if (cancelled) return;
      void startCoverColorInit(database)
        .then(() => {
          if (cancelled) return;
          // Cards used the hash fallback until the persisted colors settled.
          void options.queryClient.invalidateQueries({ queryKey: ["resources"] });
          void options.queryClient.invalidateQueries({ queryKey: ["inbox"] });
          void options.queryClient.invalidateQueries({ queryKey: ["collection-summaries"] });
        })
        .catch((error) => console.error("[Fluid Deck] cover color init failed", error));
    }),
  );

  return () => {
    cancelled = true;
    for (const cancel of cancels) cancel();
  };
}
