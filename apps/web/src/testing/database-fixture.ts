import "fake-indexeddb/auto";
import { afterEach, beforeEach } from "vitest";
import { FluidDeckDatabase } from "../persistence/db.ts";
import { clearQuarantine } from "../persistence/quarantine.ts";

/** Throwaway fake-indexeddb database per test, closed and deleted afterwards. */
export function useTestDatabase(): { readonly db: FluidDeckDatabase } {
  let database: FluidDeckDatabase;

  beforeEach(async () => {
    clearQuarantine();
    database = new FluidDeckDatabase(`fluid-deck-test-${crypto.randomUUID()}`);
    await database.open();
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  return {
    get db() {
      return database;
    },
  };
}
