/** Backfills types only for `other` rows without a user override; rerunning is a no-op. */
import {
  detectResourceType,
  MAX_EXTRACTION_NOTES,
  type Resource,
  type ResourceType,
} from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { getPreference, setPreference } from "../repositories/preferences.ts";

/** Bump when the classifier rules change so stored rows get reclassified once. */
export const TYPE_CLASSIFIER_VERSION = "1";
export const TYPE_BACKFILL_PREFERENCE_KEY = "typeBackfillVersion";

const onceInFlight = new WeakMap<FluidDeckDatabase, Promise<TypeBackfillResult>>();

export interface TypeBackfillPlan {
  type: ResourceType;
  notes: string[];
}

export function planTypeBackfill(
  resource: Pick<Resource, "url" | "type" | "extractionNotes">,
  siteName?: string,
): TypeBackfillPlan | null {
  if (resource.type !== "other") return null;
  if (resource.extractionNotes.some((note) => note.startsWith("type:override:"))) return null;

  const detection = detectResourceType({ url: resource.url, siteName });
  if (detection.type === "other") return null;

  const notes = resource.extractionNotes.filter(
    (note) => !note.startsWith("type:detected:") && !note.startsWith("type:fallback:"),
  );
  notes.push(`type:detected:${detection.type}`);
  return { type: detection.type, notes: notes.slice(0, MAX_EXTRACTION_NOTES) };
}

export interface TypeBackfillResult {
  updated: number;
  ids: string[];
}

export async function backfillResourceTypes(
  database: FluidDeckDatabase,
  options: { now?: () => number } = {},
): Promise<TypeBackfillResult> {
  const now = options.now ?? Date.now;
  const rows = await database.resources.toArray();
  if (rows.length === 0) return { updated: 0, ids: [] };

  const articles = await database.resourceArticles.toArray();
  const siteNameById = new Map(
    articles.flatMap((article) =>
      article.siteName ? [[article.resourceId, article.siteName] as const] : [],
    ),
  );

  const at = now();
  const plans: Array<{ id: string; plan: TypeBackfillPlan; updatedAt: number }> = [];
  for (const row of rows) {
    const plan = planTypeBackfill(row, siteNameById.get(row.id));
    // `updatedAt` must not predate `createdAt` (the persisted row schema).
    if (plan !== null) {
      plans.push({ id: row.id, plan, updatedAt: Math.max(at, row.createdAt) });
    }
  }
  if (plans.length === 0) return { updated: 0, ids: [] };

  await database.transaction("rw", database.resources, async () => {
    for (const { id, plan, updatedAt } of plans) {
      await database.resources.update(id, {
        type: plan.type,
        extractionNotes: plan.notes,
        updatedAt,
      });
    }
  });
  return { updated: plans.length, ids: plans.map((entry) => entry.id) };
}

/** Versioned boot gate: the classifier runs at most once per ruleset version. */
export function backfillResourceTypesOnce(
  database: FluidDeckDatabase,
): Promise<TypeBackfillResult> {
  const existing = onceInFlight.get(database);
  if (existing) return existing;
  const run = (async (): Promise<TypeBackfillResult> => {
    const current = await getPreference(database, TYPE_BACKFILL_PREFERENCE_KEY).catch(
      () => undefined,
    );
    if (current === TYPE_CLASSIFIER_VERSION) return { updated: 0, ids: [] };
    const result = await backfillResourceTypes(database);
    await setPreference(database, TYPE_BACKFILL_PREFERENCE_KEY, TYPE_CLASSIFIER_VERSION).catch(
      () => undefined,
    );
    return result;
  })().finally(() => {
    onceInFlight.delete(database);
  });
  onceInFlight.set(database, run);
  return run;
}
