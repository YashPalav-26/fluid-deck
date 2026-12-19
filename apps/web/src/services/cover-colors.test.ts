import { beforeEach, describe, expect, it } from "vitest";
import {
  COVER_PALETTE_IDS,
  isValidCoverColor,
  resourceSchema,
  type Resource,
} from "@fluid-deck/core";
// Imported before the database module so fake-indexeddb is installed first.
import { useTestDatabase } from "../testing/database-fixture.ts";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { FluidDeckDatabase as Database } from "../persistence/db.ts";
import { createResource, createResourceWithMembers } from "../repositories/resources.ts";
import { exportJson } from "../export/json.ts";
import { commitImport, memoryCheckpointStore } from "../import/commit.ts";
import { validateRaindropImport } from "../import/validate.ts";
import {
  COVER_COLORS_REBALANCED_KEY,
  backfillCoverColors,
  backfillMissingCoverColors,
  startCoverColorInit,
} from "./cover-colors.ts";

const fixture = useTestDatabase();
let db: FluidDeckDatabase;
beforeEach(() => {
  db = fixture.db;
});

function rawResource(
  id: string,
  url: string,
  createdAt: number,
  overrides: Partial<Resource> = {},
): Resource {
  return resourceSchema.parse({
    id,
    url,
    canonicalUrl: url,
    title: id,
    description: "",
    thumbnailUrl: "",
    faviconUrl: "",
    domain: new URL(url).hostname.replace(/^www\./, ""),
    type: "github",
    source: "import",
    notes: "",
    extractionStatus: "complete",
    extractionNotes: [],
    createdAt,
    updatedAt: createdAt,
    lastOpenedAt: null,
    deletedAt: null,
    ...overrides,
  });
}

function repoUrl(index: number): string {
  return `https://github.com/org/repo-${index}`;
}

describe("backfillCoverColors", () => {
  it("assigns a non-repeating rotation to qualifying GitHub rows and sets the flag", async () => {
    const ids: string[] = Array.from({ length: 18 }, () => crypto.randomUUID());
    const rows = ids.map((id, index) => rawResource(id, repoUrl(index), 1000 + index));
    // Insert out of order to prove createdAt sorting drives the rotation.
    await db.resources.bulkAdd([...rows].reverse());
    const profileId = crypto.randomUUID();
    const reservedId = crypto.randomUUID();
    const detailId = crypto.randomUUID();
    const siteId = crypto.randomUUID();
    await db.resources.bulkAdd([
      rawResource(profileId, "https://github.com/YashPalav-26", 1),
      rawResource(reservedId, "https://github.com/topics/ai", 2),
      rawResource(detailId, "https://github.com/org/repo-0/issues/1", 3),
      rawResource(siteId, "https://example.com/page", 4, { type: "article" }),
    ]);

    const result = await backfillCoverColors(db);
    expect(result.updated).toBe(18);
    expect((await db.preferences.get(COVER_COLORS_REBALANCED_KEY))?.value).toBe("true");

    const stored = await db.resources.toArray();
    const qualifying = stored
      .filter((row) => ids.includes(row.id))
      .sort((a, b) => a.createdAt - b.createdAt);
    const colors = qualifying.map((row) => row.coverColor);
    for (const color of colors) expect(isValidCoverColor(color)).toBe(true);
    for (let start = 0; start + 16 <= colors.length; start += 1) {
      expect(new Set(colors.slice(start, start + 16)).size).toBe(16);
    }
    const untouchedIds: string[] = [profileId, reservedId, detailId, siteId];
    const untouchedRows = stored.filter((row) => untouchedIds.includes(row.id));
    expect(untouchedRows).toHaveLength(4);
    for (const row of untouchedRows) expect(row.coverColor).toBeUndefined();
  });

  it("is a no-op on a second run and never shifts colors after a deletion", async () => {
    const ids: string[] = Array.from({ length: 20 }, () => crypto.randomUUID());
    await db.resources.bulkAdd(
      ids.map((id, index) => rawResource(id, repoUrl(index), 2000 + index)),
    );
    await backfillCoverColors(db);
    const before = new Map<string, string | undefined>(
      (await db.resources.toArray()).map((row) => [row.id, row.coverColor]),
    );

    const second = await backfillCoverColors(db);
    expect(second).toEqual({ updated: 0, ids: [] });
    const afterSecond = new Map<string, string | undefined>(
      (await db.resources.toArray()).map((row) => [row.id, row.coverColor]),
    );
    expect(afterSecond).toEqual(before);

    const deletedId = ids[7]!;
    await db.resources.delete(deletedId);
    await backfillMissingCoverColors(db);
    const afterDelete = new Map<string, string | undefined>(
      (await db.resources.toArray()).map((row) => [row.id, row.coverColor]),
    );
    before.delete(deletedId);
    expect(afterDelete).toEqual(before);

    const next = await createResource(db, { url: repoUrl(99), title: "New" });
    expect(isValidCoverColor(next.resource.coverColor)).toBe(true);
    expect(before.get(deletedId)).toBeUndefined();
  });

  it("starts once through the init hook", async () => {
    await db.resources.bulkAdd([rawResource(crypto.randomUUID(), repoUrl(1), 1)]);
    await startCoverColorInit(db);
    expect((await db.preferences.get(COVER_COLORS_REBALANCED_KEY))?.value).toBe("true");
    expect((await db.resources.toArray())[0]?.coverColor).toBeDefined();
  });
});

describe("cover colors on save", () => {
  it("assigns rotation colors to new repo, tree/blob and skill saves only", async () => {
    const urls = [
      "https://github.com/org/repo",
      "https://github.com/org/repo/tree/main/src",
      "https://github.com/org/repo/blob/main/index.ts",
      "https://github.com/org/skills/tree/main/.claude/skills/pdf-tools",
      ...Array.from({ length: 14 }, (_, index) => `https://github.com/org/save-${index}`),
    ];
    const created: Resource[] = [];
    for (let index = 0; index < urls.length; index += 1) {
      const result = await createResourceWithMembers(db, { url: urls[index]!, title: `R${index}` });
      await db.resources.update(result.resource.id, {
        createdAt: index + 1,
        updatedAt: index + 1,
      });
      created.push({ ...result.resource, createdAt: index + 1 });
    }

    const colors = created.map((row) => row.coverColor);
    for (const color of colors) expect(isValidCoverColor(color)).toBe(true);
    for (let start = 0; start + 16 <= colors.length; start += 1) {
      expect(new Set(colors.slice(start, start + 16)).size).toBe(16);
    }

    const profile = await createResource(db, {
      url: "https://github.com/YashPalav-26",
      title: "Profile",
    });
    const detail = await createResource(db, {
      url: "https://github.com/org/repo/issues/1",
      title: "Issue",
    });
    const site = await createResource(db, { url: "https://example.com/post", title: "Site" });
    expect(profile.resource.coverColor).toBeUndefined();
    expect(detail.resource.coverColor).toBeUndefined();
    expect(site.resource.coverColor).toBeUndefined();
  });
});

describe("cover colors in JSON export/import", () => {
  it("round-trips a stored coverColor verbatim", async () => {
    const id = crypto.randomUUID();
    await db.resources.bulkAdd([
      rawResource(id, "https://github.com/org/colored", 1, { coverColor: "emerald" }),
    ]);
    const exported = await exportJson(db, { kind: "all" });
    const json = await exported.blob.text();
    const data = JSON.parse(json) as { items: Array<{ coverColor?: string }> };
    expect(data.items[0]?.coverColor).toBe("emerald");

    const validated = validateRaindropImport(json);
    expect(validated.resources[0]?.input.coverColor).toBe("emerald");

    const target = new Database(`fluid-deck-cover-import-${crypto.randomUUID()}`);
    await target.open();
    try {
      await commitImport(target, validated, { checkpointStore: memoryCheckpointStore() });
      const row = await target.resources
        .where("canonicalUrl")
        .equals("https://github.com/org/colored")
        .first();
      expect(row?.coverColor).toBe("emerald");
    } finally {
      target.close();
      await target.delete();
    }
  });

  it("imports older backups without coverColor and fills only missing GitHub rows", async () => {
    const validated = validateRaindropImport(
      JSON.stringify({
        items: [
          { link: "https://github.com/old/repo", title: "Old repo" },
          { link: "https://example.com/old", title: "Old site" },
        ],
      }),
    );
    expect(validated.resources[0]?.input).not.toHaveProperty("coverColor");

    const target = new Database(`fluid-deck-cover-old-${crypto.randomUUID()}`);
    await target.open();
    try {
      await commitImport(target, validated, { checkpointStore: memoryCheckpointStore() });
      const repo = await target.resources
        .where("canonicalUrl")
        .equals("https://github.com/old/repo")
        .first();
      const site = await target.resources
        .where("canonicalUrl")
        .equals("https://example.com/old")
        .first();
      expect(COVER_PALETTE_IDS).toContain(repo?.coverColor);
      expect(site?.coverColor).toBeUndefined();
    } finally {
      target.close();
      await target.delete();
    }
  });

  it("drops an invalid incoming coverColor and assigns a valid one on import", async () => {
    const validated = validateRaindropImport(
      JSON.stringify({
        items: [
          {
            link: "https://github.com/org/invalid-color",
            title: "Invalid",
            coverColor: "not-a-swatch",
          },
        ],
      }),
    );
    expect(validated.resources[0]?.input).not.toHaveProperty("coverColor");

    const target = new Database(`fluid-deck-cover-invalid-${crypto.randomUUID()}`);
    await target.open();
    try {
      await commitImport(target, validated, { checkpointStore: memoryCheckpointStore() });
      const row = await target.resources.toArray();
      expect(isValidCoverColor(row[0]?.coverColor)).toBe(true);
    } finally {
      target.close();
      await target.delete();
    }
  });
});
