import { beforeEach, describe, expect, it } from "vitest";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { createResource, getResource } from "../repositories/resources.ts";
import { getPreference, setPreference } from "../repositories/preferences.ts";
import {
  TYPE_BACKFILL_PREFERENCE_KEY,
  TYPE_CLASSIFIER_VERSION,
  backfillResourceTypes,
  backfillResourceTypesOnce,
  planTypeBackfill,
} from "./type-backfill.ts";

const fixture = useTestDatabase();
let db: FluidDeckDatabase;
beforeEach(() => {
  db = fixture.db;
});

describe("planTypeBackfill", () => {
  it("names an untyped GitHub bookmark and keeps its other notes", () => {
    expect(
      planTypeBackfill({
        url: "https://github.com/org/repo",
        type: "other",
        extractionNotes: ["title:url-derived", "type:fallback:other"],
      }),
    ).toEqual({ type: "github", notes: ["title:url-derived", "type:detected:github"] });
  });

  it("leaves typed rows, manual overrides and unknown URLs alone", () => {
    expect(
      planTypeBackfill({
        url: "https://github.com/org/repo",
        type: "github",
        extractionNotes: [],
      }),
    ).toBeNull();
    expect(
      planTypeBackfill({
        url: "https://github.com/org/repo",
        type: "other",
        extractionNotes: ["type:override:other"],
      }),
    ).toBeNull();
    expect(
      planTypeBackfill({
        url: "https://example.com/",
        type: "other",
        extractionNotes: [],
      }),
    ).toBeNull();
  });

  it("uses a stored site name when the URL alone is generic", () => {
    expect(
      planTypeBackfill(
        { url: "https://example.com/page", type: "other", extractionNotes: [] },
        "GitHub",
      ),
    ).toEqual({ type: "github", notes: ["type:detected:github"] });
  });
});

describe("backfillResourceTypes", () => {
  it("upgrades old bookmarks once and leaves the rest untouched", async () => {
    const github = await createResource(db, {
      url: "https://github.com/org/repo",
      type: "other",
      extractionNotes: [],
    });
    const chatgpt = await createResource(db, {
      url: "https://chatgpt.com/c/abc",
      type: "other",
      extractionNotes: [],
    });
    const manual = await createResource(db, {
      url: "https://gitlab.com/group/project",
      type: "other",
      extractionNotes: ["type:override:other"],
    });
    const article = await createResource(db, {
      url: "https://example.com/post",
      type: "article",
      extractionNotes: ["type:detected:article"],
    });
    const unknown = await createResource(db, {
      url: "https://example.com/",
      type: "other",
      extractionNotes: [],
    });

    const result = await backfillResourceTypes(db, { now: () => 5 });
    expect(result.updated).toBe(2);
    expect((await getResource(db, github.resource.id))?.type).toBe("github");
    expect((await getResource(db, github.resource.id))?.extractionNotes).toEqual([
      "type:detected:github",
    ]);
    expect((await getResource(db, chatgpt.resource.id))?.type).toBe("chat");
    expect((await getResource(db, manual.resource.id))?.type).toBe("other");
    expect((await getResource(db, article.resource.id))?.type).toBe("article");
    expect((await getResource(db, unknown.resource.id))?.type).toBe("other");

    expect((await backfillResourceTypes(db)).updated).toBe(0);
  });

  it("uses the saved article site name when one is stored", async () => {
    const created = await createResource(db, {
      url: "https://example.com/page",
      type: "other",
      extractionNotes: [],
    });
    await db.resourceArticles.put({
      resourceId: created.resource.id,
      articleText: "Body",
      articleHtml: "<p>Body</p>",
      byline: "",
      siteName: "GitHub",
      wordCount: 1,
      highlights: [],
      updatedAt: 1,
    });

    await backfillResourceTypes(db);
    expect((await getResource(db, created.resource.id))?.type).toBe("github");
  });
});

describe("backfillResourceTypesOnce", () => {
  it("runs once per classifier version and skips later boots", async () => {
    const github = await createResource(db, {
      url: "https://github.com/org/repo",
      type: "other",
      extractionNotes: [],
    });

    const first = await backfillResourceTypesOnce(db);
    expect(first.updated).toBe(1);
    expect((await getResource(db, github.resource.id))?.type).toBe("github");
    expect(await getPreference(db, TYPE_BACKFILL_PREFERENCE_KEY)).toBe(TYPE_CLASSIFIER_VERSION);

    await createResource(db, {
      url: "https://chatgpt.com/c/abc",
      type: "other",
      extractionNotes: [],
    });
    const second = await backfillResourceTypesOnce(db);
    expect(second).toEqual({ updated: 0, ids: [] });

    await setPreference(db, TYPE_BACKFILL_PREFERENCE_KEY, "older-ruleset");
    const rerun = await backfillResourceTypesOnce(db);
    expect(rerun.updated).toBe(1);
    expect(await getPreference(db, TYPE_BACKFILL_PREFERENCE_KEY)).toBe(TYPE_CLASSIFIER_VERSION);
  });
});
