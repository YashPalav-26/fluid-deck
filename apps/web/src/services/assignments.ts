/**
 * Bulk collection assignment — one Dexie transaction for the whole batch.
 *
 * `addResourceToCollection` / `removeResourceFromCollection` already own the
 * membership row, its duplicate check and the resource `updatedAt` bump. Calling
 * them inside an outer transaction keeps those rules but makes the batch
 * all-or-nothing: if any id cannot be assigned the whole call throws and no
 * membership is written, so a failed bulk move leaves every resource exactly
 * where it was.
 *
 * The per-resource outcome is returned rather than a count because the UI has to
 * say what happened to each item ("already there" is not a success).
 */
import type { FluidDeckDatabase } from "../persistence/db.ts";
import {
  addResourceToCollection,
  removeResourceFromCollection,
} from "../repositories/relationships.ts";

export type AssignmentMode = "add" | "remove";

export type AssignmentOutcome = "added" | "already" | "removed" | "absent";

export interface AssignmentResult {
  resourceId: string;
  outcome: AssignmentOutcome;
}

export async function assignResources(
  database: FluidDeckDatabase,
  options: { ids: readonly string[]; collectionId: string; mode?: AssignmentMode },
): Promise<AssignmentResult[]> {
  const mode = options.mode ?? "add";
  return database.transaction(
    "rw",
    [database.resources, database.collections, database.resourceCollections],
    async () => {
      const results: AssignmentResult[] = [];
      for (const resourceId of options.ids) {
        if (mode === "add") {
          const { added } = await addResourceToCollection(
            database,
            resourceId,
            options.collectionId,
          );
          results.push({ resourceId, outcome: added ? "added" : "already" });
        } else {
          const { removed } = await removeResourceFromCollection(
            database,
            resourceId,
            options.collectionId,
          );
          results.push({ resourceId, outcome: removed ? "removed" : "absent" });
        }
      }
      return results;
    },
  );
}

/**
 * Toast text for an assignment result. Single-item calls read like a sentence
 * ("Added to "AI Tools""); batches list every outcome that actually happened, so
 * a batch of five where two were already filed never reports five additions.
 */
export function summarizeAssignment(
  results: readonly AssignmentResult[],
  collectionName: string,
): string {
  const counts: Record<AssignmentOutcome, number> = {
    added: 0,
    already: 0,
    removed: 0,
    absent: 0,
  };
  for (const result of results) counts[result.outcome] += 1;

  if (results.length === 1) {
    switch (results[0]!.outcome) {
      case "added":
        return `Added to "${collectionName}"`;
      case "already":
        return `Already in "${collectionName}"`;
      case "removed":
        return `Removed from "${collectionName}"`;
      case "absent":
        return `Not in "${collectionName}"`;
    }
  }

  const parts: string[] = [];
  if (counts.added > 0) parts.push(`Added ${counts.added} to "${collectionName}"`);
  if (counts.already > 0) parts.push(`${counts.already} already there`);
  if (counts.removed > 0) parts.push(`Removed ${counts.removed} from "${collectionName}"`);
  if (counts.absent > 0) parts.push(`${counts.absent} were not in "${collectionName}"`);
  if (parts.length === 0) return `No change to "${collectionName}"`;
  return parts.join(" · ");
}
