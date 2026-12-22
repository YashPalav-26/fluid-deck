/** Capture inbox views: dated (live unorganized, newest first) and linked (filed) resources. */
import { EMPTY_VIEW_STATE, type Resource } from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { listResources } from "../repositories/resources.ts";
import { filterAndSortResources } from "./library.ts";

/** The actionable inbox base: live resources with no collection membership. */
export async function getDatedResources(database: FluidDeckDatabase): Promise<Resource[]> {
  return filterAndSortResources(database, {
    ...EMPTY_VIEW_STATE,
    unorganized: true,
    sort: "newest",
  });
}

/** Filed view behind the Linked tab; resources leave the unorganized base once filed. */
export async function getLinkedResources(database: FluidDeckDatabase): Promise<Resource[]> {
  const [resources, joins] = await Promise.all([
    listResources(database),
    database.resourceCollections.toArray(),
  ]);
  const linkedIds = new Set(joins.map((join) => join.resourceId));
  return resources
    .filter((resource) => linkedIds.has(resource.id))
    .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
}
