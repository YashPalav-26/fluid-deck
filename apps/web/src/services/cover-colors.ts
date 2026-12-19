/** Persisted cover colors: one-time library backfill, save-time rotation and post-import missing fill. */
import {
  COVER_COOLDOWN_WINDOW,
  COVER_PALETTE_IDS,
  isGitHubRepoLike,
  isValidCoverColor,
  parseGitHubUrl,
  pickNextCoverColor,
  type Resource,
} from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";

export const COVER_COLORS_REBALANCED_KEY = "coverColorsRebalancedV1";

export interface CoverColorBackfillResult {
  updated: number;
  ids: string[];
}

const initPromises = new WeakMap<FluidDeckDatabase, Promise<void>>();

/** True only for repo, tree/blob and skill URLs; profiles, detail pages and other sites stay untouched. */
export function isCoverColorGitHubUrl(url: string): boolean {
  return isGitHubRepoLike(parseGitHubUrl(url));
}

function byCreatedAt(a: Resource, b: Resource): number {
  return a.createdAt - b.createdAt || a.id.localeCompare(b.id);
}

function pushRecent(recent: string[], color: string): void {
  recent.push(color);
  if (recent.length > COVER_COOLDOWN_WINDOW) recent.shift();
}

async function assignMissingInTransaction(
  database: FluidDeckDatabase,
): Promise<CoverColorBackfillResult> {
  const rows = (await database.resources.toArray())
    .filter((row) => isCoverColorGitHubUrl(row.url))
    .sort(byCreatedAt);
  const recent: string[] = [];
  const updates: Array<{ id: string; coverColor: string }> = [];

  for (const row of rows) {
    if (isValidCoverColor(row.coverColor)) {
      pushRecent(recent, row.coverColor);
      continue;
    }
    const coverColor = pickNextCoverColor(recent, COVER_PALETTE_IDS, row.canonicalUrl || row.url);
    updates.push({ id: row.id, coverColor });
    pushRecent(recent, coverColor);
  }

  for (const update of updates) {
    await database.resources.update(update.id, { coverColor: update.coverColor });
  }
  return { updated: updates.length, ids: updates.map((update) => update.id) };
}

/** Missing-only backfill used after import; rows that already have a color never change. */
export async function backfillMissingCoverColors(
  database: FluidDeckDatabase,
): Promise<CoverColorBackfillResult> {
  return database.transaction("rw", [database.resources], async () =>
    assignMissingInTransaction(database),
  );
}

/** One-time backfill; the flag and the updates commit in one transaction, so a second run is a no-op. */
export async function backfillCoverColors(
  database: FluidDeckDatabase,
): Promise<CoverColorBackfillResult> {
  return database.transaction("rw", [database.resources, database.preferences], async () => {
    const flag = await database.preferences.get(COVER_COLORS_REBALANCED_KEY);
    if (flag?.value === "true") return { updated: 0, ids: [] };

    const result = await assignMissingInTransaction(database);
    await database.preferences.put({ key: COVER_COLORS_REBALANCED_KEY, value: "true" });
    return result;
  });
}

/** Library init starts the backfill once; save paths await this same promise before assigning. */
export function startCoverColorInit(database: FluidDeckDatabase): Promise<void> {
  const existing = initPromises.get(database);
  if (existing) return existing;
  const promise = backfillCoverColors(database)
    .then(() => undefined)
    .catch((error) => {
      console.error("[Fluid Deck] cover color backfill failed", error);
    });
  initPromises.set(database, promise);
  return promise;
}

export function waitForCoverColorInit(database: FluidDeckDatabase): Promise<void> {
  return initPromises.get(database) ?? Promise.resolve();
}

/** Next rotation color for a new qualifying GitHub save; seed only chooses the wheel start. */
export async function nextCoverColorForGitHubSave(
  database: FluidDeckDatabase,
  url: string,
  seed: string,
): Promise<string | undefined> {
  if (!isCoverColorGitHubUrl(url)) return undefined;
  const rows = await database.resources
    .orderBy("createdAt")
    .reverse()
    .filter((row) => isCoverColorGitHubUrl(row.url) && isValidCoverColor(row.coverColor))
    .limit(COVER_COOLDOWN_WINDOW)
    .toArray();
  const recent = rows
    .reverse()
    .flatMap((row) => (isValidCoverColor(row.coverColor) ? [row.coverColor] : []));
  return pickNextCoverColor(recent, COVER_PALETTE_IDS, seed);
}
