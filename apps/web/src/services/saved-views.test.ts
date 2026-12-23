import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  EMPTY_VIEW_STATE,
  encodeViewState,
  MAX_SAVED_VIEW_NAME_LENGTH,
  parseSavedViewJson,
  type SavedSearch,
  type ViewState,
} from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { FluidDeckDatabase as Database } from "../persistence/db.ts";
import { useTestDatabase } from "../testing/database-fixture.ts";
import {
  createSavedSearch,
  deleteSavedSearch,
  listSavedSearches,
  renameSavedSearch,
} from "../repositories/saved-searches.ts";
import { createResource } from "../repositories/resources.ts";
import { exportJson } from "../export/json.ts";
import { commitImport, memoryCheckpointStore } from "../import/commit.ts";
import { validateRaindropImport } from "../import/validate.ts";
import {
  parseSavedView,
  readSavedViews,
  sanitizeSavedView,
  savedViewMatches,
  serializeSavedView,
  validateSavedViewName,
} from "./saved-views.ts";

const fixture = useTestDatabase();
let db: FluidDeckDatabase;
beforeEach(() => {
  db = fixture.db;
});

describe("saved view encoding", () => {
  it("round-trips a full ViewState through the canonical codec", () => {
    const view: ViewState = {
      ...EMPTY_VIEW_STATE,
      q: "react hooks",
      type: "article",
      collection: "123e4567-e89b-12d3-a456-426614174000",
      tags: ["react", "types"],
      date: "month",
      source: "extension",
      domain: "example.com",
      unorganized: true,
      sort: "relevance",
    };
    const raw = serializeSavedView(view);
    expect(raw).toBe(JSON.stringify(encodeViewState(view)));
    expect(parseSavedView(raw)).toEqual(view);
    expect(savedViewMatches(view, parseSavedView(raw)!)).toBe(true);
  });

  it("handles invalid stored values and deleted collections or tags gracefully", () => {
    expect(parseSavedView(JSON.stringify("type=bogus"))).toBeNull();
    expect(parseSavedView("not json")).toBeNull();
    expect(parseSavedViewJson(JSON.stringify("q=old&type=article"))).toEqual({
      ...EMPTY_VIEW_STATE,
      q: "old",
      type: "article",
    });

    const view: ViewState = {
      ...EMPTY_VIEW_STATE,
      q: "kept",
      collection: "123e4567-e89b-12d3-a456-426614174000",
      tags: ["react", "deleted-tag"],
    };
    const sanitized = sanitizeSavedView(view, [], [{ normalizedName: "react" }]);
    expect(sanitized).toEqual({ ...view, collection: undefined, tags: ["react"] });
    expect(
      sanitizeSavedView(
        view,
        [{ id: "123e4567-e89b-12d3-a456-426614174000" }],
        [{ normalizedName: "react" }],
      ),
    ).toEqual({ ...view, collection: view.collection, tags: ["react"] });
  });

  it("validates names as trimmed, non-empty and at most the max length", () => {
    expect(validateSavedViewName("  Reading  ")).toEqual({ ok: true, name: "Reading" });
    expect(validateSavedViewName("   ").ok).toBe(false);
    expect(validateSavedViewName("x".repeat(MAX_SAVED_VIEW_NAME_LENGTH)).ok).toBe(true);
    expect(validateSavedViewName("x".repeat(MAX_SAVED_VIEW_NAME_LENGTH + 1)).ok).toBe(false);
  });

  it("skips malformed rows when reading views for navigation", () => {
    const good: SavedSearch = {
      id: "123e4567-e89b-12d3-a456-426614174000",
      name: "Good",
      filterStateJson: JSON.stringify("q=react"),
      createdAt: 1,
      alertEnabled: false,
    };
    const bad: SavedSearch = {
      ...good,
      id: "123e4567-e89b-12d3-a456-426614174001",
      name: "Bad",
      filterStateJson: JSON.stringify("junk"),
    };
    expect(readSavedViews([good, bad]).map((item) => item.saved.name)).toEqual(["Good"]);
  });
});

describe("saved view repository", () => {
  it("creates, renames and deletes views and rejects malformed ViewState strings", async () => {
    const created = await createSavedSearch(db, {
      name: "  React reading  ",
      filterStateJson: serializeSavedView({ ...EMPTY_VIEW_STATE, q: "react", type: "article" }),
      alertEnabled: false,
    });
    expect(created.name).toBe("React reading");
    expect((await listSavedSearches(db)).map((row) => row.name)).toEqual(["React reading"]);

    const renamed = await renameSavedSearch(db, created.id, "  React queue ");
    expect(renamed.name).toBe("React queue");
    expect((await listSavedSearches(db))[0]?.name).toBe("React queue");

    await deleteSavedSearch(db, created.id);
    expect(await listSavedSearches(db)).toEqual([]);
    await expect(renameSavedSearch(db, created.id, "Gone")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      createSavedSearch(db, {
        name: "Too long",
        filterStateJson: JSON.stringify("x".repeat(MAX_SAVED_VIEW_NAME_LENGTH + 1)),
        alertEnabled: false,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      createSavedSearch(db, {
        name: "x".repeat(MAX_SAVED_VIEW_NAME_LENGTH + 1),
        filterStateJson: serializeSavedView(EMPTY_VIEW_STATE),
        alertEnabled: false,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

describe("saved views backup parity", () => {
  it("exports and re-imports saved views through a fresh database", async () => {
    const view: ViewState = {
      ...EMPTY_VIEW_STATE,
      type: "article",
      tags: ["react"],
      sort: "title-asc",
    };
    await createSavedSearch(db, {
      name: "React articles",
      filterStateJson: serializeSavedView(view),
      alertEnabled: false,
    });
    await createResource(db, { url: "https://backup.example/one", title: "One" });
    const exported = await exportJson(db, { kind: "all" });
    const payload = JSON.parse(await exported.blob.text()) as {
      savedSearches: Array<{ name: string; filterStateJson: string }>;
    };
    expect(payload.savedSearches).toHaveLength(1);
    expect(payload.savedSearches[0]?.name).toBe("React articles");

    const validated = validateRaindropImport(await exported.blob.text());
    expect(validated.savedSearches).toHaveLength(1);

    const fresh = new Database(`fluid-deck-saved-import-${crypto.randomUUID()}`);
    await fresh.open();
    try {
      await commitImport(fresh, validated, { checkpointStore: memoryCheckpointStore() });
      const stored = await listSavedSearches(fresh);
      expect(stored.map((row) => row.name)).toEqual(["React articles"]);
      expect(parseSavedView(stored[0]!.filterStateJson)).toEqual(view);

      // Re-importing the same file does not duplicate saved views.
      await commitImport(fresh, validated, { checkpointStore: memoryCheckpointStore() });
      expect(await fresh.savedSearches.count()).toBe(1);
    } finally {
      fresh.close();
      await fresh.delete();
    }
  });

  it("rejects malformed saved views and still accepts older backups without the field", async () => {
    const withBad = validateRaindropImport(
      JSON.stringify({
        items: [],
        savedSearches: [
          { name: "Broken", filterStateJson: JSON.stringify("not-a-view") },
          { name: "Not json", filterStateJson: "{" },
          { name: "", filterStateJson: serializeSavedView(EMPTY_VIEW_STATE) },
          { name: "Valid", filterStateJson: serializeSavedView({ ...EMPTY_VIEW_STATE, q: "ok" }) },
        ],
      }),
    );
    expect(withBad.savedSearches?.map((item) => item.name)).toEqual(["Valid"]);
    expect(withBad.warnings.filter((warning) => warning.kind === "savedSearch")).toHaveLength(3);

    const older = validateRaindropImport(
      JSON.stringify({ items: [{ link: "https://old.example/", title: "Old" }] }),
    );
    expect(older.savedSearches).toEqual([]);
    expect(older.warnings).toEqual([]);
  });
});
