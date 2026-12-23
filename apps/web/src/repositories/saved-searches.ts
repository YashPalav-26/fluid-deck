/** Saved searches store ships schema-complete; alertEnabled is stored but no alerts exist yet. */
import {
  parseSavedViewJson,
  savedSearchInputSchema,
  savedSearchSchema,
  type SavedSearch,
  type SavedSearchInput,
} from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { parseOrThrow, RepositoryError } from "./errors.ts";

function assertSavedViewState(filterStateJson: string): void {
  if (parseSavedViewJson(filterStateJson) === null) {
    throw new RepositoryError(
      "VALIDATION",
      "Invalid saved search: filterStateJson is not a valid view",
    );
  }
}

export async function createSavedSearch(
  database: FluidDeckDatabase,
  input: SavedSearchInput,
): Promise<SavedSearch> {
  const valid = parseOrThrow(savedSearchInputSchema, input, "saved search");
  assertSavedViewState(valid.filterStateJson);
  const savedSearch = parseOrThrow(
    savedSearchSchema,
    { ...valid, id: crypto.randomUUID(), createdAt: Date.now() },
    "saved search",
  );
  await database.savedSearches.add(savedSearch);
  return savedSearch;
}

export async function renameSavedSearch(
  database: FluidDeckDatabase,
  id: string,
  name: string,
): Promise<SavedSearch> {
  const existing = await database.savedSearches.get(id);
  if (!existing) throw new RepositoryError("NOT_FOUND", `Saved search not found: ${id}`);
  const validName = parseOrThrow(savedSearchSchema.shape.name, name, "saved search name");
  const updated = parseOrThrow(savedSearchSchema, { ...existing, name: validName }, "saved search");
  await database.savedSearches.put(updated);
  return updated;
}

export async function listSavedSearches(database: FluidDeckDatabase): Promise<SavedSearch[]> {
  return database.savedSearches.orderBy("name").toArray();
}

export async function deleteSavedSearch(database: FluidDeckDatabase, id: string): Promise<void> {
  const existing = await database.savedSearches.get(id);
  if (!existing) throw new RepositoryError("NOT_FOUND", `Saved search not found: ${id}`);
  await database.savedSearches.delete(id);
}
