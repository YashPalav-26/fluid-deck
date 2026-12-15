import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import { SCHEMA_VERSION } from "@fluid-deck/core";
import { FluidDeckDatabase, SCHEMA_V1, SCHEMA_V3 } from "./db.ts";

/**
 * DB-004 / DB-007 — migrations are additive and keep every row.
 *
 * The shipped v2 introduces no store and no index (a captured thumbnail is an
 * optional property on `resources`), so the interesting question is not "did the
 * index appear" but "did a v1 database reopen with all of its rows intact".
 */

/** A further additive version on top of whatever ships: a new index on `title`. */
class NextVersionDatabase extends FluidDeckDatabase {
  constructor(name: string) {
    super(name);
    this.version(SCHEMA_VERSION + 1).stores({
      ...SCHEMA_V1,
      resources: `${SCHEMA_V1.resources}, title`,
    });
  }
}

const databases: FluidDeckDatabase[] = [];

function track(database: FluidDeckDatabase): FluidDeckDatabase {
  databases.push(database);
  return database;
}

afterEach(async () => {
  for (const database of databases.splice(0)) {
    database.close();
    await database.delete();
  }
});

const resource = {
  id: crypto.randomUUID(),
  url: "https://example.com/migrate",
  canonicalUrl: "https://example.com/migrate",
  title: "Migrate me",
  description: "",
  thumbnailUrl: "",
  faviconUrl: "",
  domain: "example.com",
  type: "article" as const,
  source: "import" as const,
  notes: "",
  extractionStatus: "complete" as const,
  extractionNotes: [],
  createdAt: 1,
  updatedAt: 1,
  lastOpenedAt: null,
  deletedAt: null,
};

describe("DB-004 migrations", () => {
  it("reopens a v1 database at the current version with every row intact", async () => {
    const name = `fluid-deck-migration-${crypto.randomUUID()}`;

    // A v1 database exactly as the shipped release created it.
    const v1 = new Dexie(name);
    v1.version(1).stores(SCHEMA_V1);
    await v1.open();
    expect(v1.verno).toBe(1);
    await v1.table("resources").add({ ...resource });
    await v1.table("collections").add({
      id: crypto.randomUUID(),
      name: "Kept",
      parentId: null,
      orderIndex: 1024,
      createdAt: 1,
      updatedAt: 1,
    });
    v1.close();

    const upgraded = track(new FluidDeckDatabase(name));
    await upgraded.open();
    expect(upgraded.verno).toBe(SCHEMA_VERSION);
    expect(await upgraded.resources.count()).toBe(1);
    expect(await upgraded.collections.count()).toBe(1);

    // The v1 row keeps its fields and simply has no thumbnail property…
    const stored = await upgraded.resources.get(resource.id);
    expect(stored?.title).toBe("Migrate me");
    expect(stored?.thumbnail).toBeUndefined();
    expect(stored?.canonicalUrl).toBe("https://example.com/migrate");

    // …and writes still work after the upgrade, including the new field.
    const second = {
      ...resource,
      id: crypto.randomUUID(),
      url: "https://example.com/2",
      canonicalUrl: "https://example.com/2",
      thumbnail: "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA",
    };
    await upgraded.resources.add(second);
    expect(await upgraded.resources.count()).toBe(2);
  });

  it("keeps rows when a later additive version adds an index", async () => {
    const name = `fluid-deck-migration-${crypto.randomUUID()}`;

    const current = track(new FluidDeckDatabase(name));
    await current.open();
    await current.resources.add({ ...resource });
    current.close();

    const next = track(new NextVersionDatabase(name));
    await next.open();
    expect(next.verno).toBe(SCHEMA_VERSION + 1);
    expect(await next.resources.count()).toBe(1);

    // The new index is usable, and writes still work after the upgrade.
    expect(await next.resources.where("title").equals("Migrate me").count()).toBe(1);
    const second = { ...resource, id: crypto.randomUUID(), url: "https://example.com/2" };
    second.canonicalUrl = "https://example.com/2";
    await next.resources.add(second);
    expect(await next.resources.count()).toBe(2);
  });

  it("drops the retired resourceArchives store from an existing v4 database", async () => {
    const name = `fluid-deck-migration-${crypto.randomUUID()}`;

    // A database already opened by the dev build that shipped the archive store.
    const v4 = new Dexie(name);
    v4.version(4).stores({ ...SCHEMA_V3, resourceArchives: "resourceId" });
    await v4.open();
    await v4.table("resources").add({ ...resource });
    await v4.table("resourceArchives").add({
      resourceId: resource.id,
      htmlSnapshot: "<html></html>",
      byteSize: 13,
      createdAt: 1,
    });
    v4.close();

    const upgraded = track(new FluidDeckDatabase(name));
    await upgraded.open();
    expect(upgraded.verno).toBe(SCHEMA_VERSION);
    expect(upgraded.tables.map((table) => table.name)).not.toContain("resourceArchives");
    expect(await upgraded.resources.count()).toBe(1);
  });

  it("keeps the stores untouched when no migration is required", async () => {
    const name = `fluid-deck-migration-${crypto.randomUUID()}`;
    const first = track(new FluidDeckDatabase(name));
    await first.open();
    await first.resources.add({ ...resource });
    first.close();

    const reopened = track(new FluidDeckDatabase(name));
    await reopened.open();
    expect(reopened.verno).toBe(SCHEMA_VERSION);
    expect(await reopened.resources.count()).toBe(1);
  });
});
