import { describe, expect, it } from "vitest";
import { EMPTY_VIEW_STATE } from "@fluid-deck/core";
import type { ViewState } from "@fluid-deck/core";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { createResource } from "../repositories/resources.ts";
import { createCollection } from "../repositories/collections.ts";
import { createTag } from "../repositories/tags.ts";
import { addResourceToCollection, addTagToResource } from "../repositories/relationships.ts";
import {
  getCollectionSummaries,
  getLibraryResources,
  nextWindowSize,
  windowedResources,
  GRID_WINDOW_SIZE,
  RESOURCE_GRID_CAP,
  viewDateBounds,
} from "./library.ts";

const fixture = useTestDatabase();

function input(url: string, title: string) {
  return {
    url,
    title,
    description: "",
    thumbnailUrl: "",
    faviconUrl: "",
    type: "article" as const,
    source: "other" as const,
    notes: "",
    extractionStatus: "complete" as const,
    extractionNotes: [],
  };
}

describe("getLibraryResources", () => {
  it("returns live resources newest-first and excludes trashed", async () => {
    const first = await createResource(fixture.db, input("https://example.com/a", "First"));
    await createResource(fixture.db, input("https://example.com/b", "Second"));
    const view = await getLibraryResources(fixture.db, EMPTY_VIEW_STATE);
    expect(view.map((r) => r.title)).toEqual(["Second", "First"]);
    expect(view.map((r) => r.id)).toContain(first.resource.id);
  });

  it("filters by type, collection and tag (tags OR together)", async () => {
    const { collection } = await createCollection(fixture.db, { name: "Reading", parentId: null });
    const { tag: react } = await createTag(fixture.db, "react");
    const { tag: css } = await createTag(fixture.db, "css");
    const inCollection = await createResource(
      fixture.db,
      input("https://example.com/c", "In collection"),
    );
    const tagged = await createResource(fixture.db, input("https://example.com/d", "Tagged"));
    await createResource(fixture.db, input("https://example.com/e", "Plain"));
    await addResourceToCollection(fixture.db, inCollection.resource.id, collection.id);
    await addTagToResource(fixture.db, tagged.resource.id, react.id);
    await addTagToResource(fixture.db, tagged.resource.id, css.id);

    const byCollection = await getLibraryResources(fixture.db, {
      ...EMPTY_VIEW_STATE,
      collection: collection.id,
    });
    expect(byCollection.map((r) => r.id)).toEqual([inCollection.resource.id]);

    const byTags = await getLibraryResources(fixture.db, {
      ...EMPTY_VIEW_STATE,
      tags: ["react", "css"],
    });
    expect(byTags.map((r) => r.id)).toEqual([tagged.resource.id]);

    const byType: ViewState = { ...EMPTY_VIEW_STATE, type: "video" };
    expect(await getLibraryResources(fixture.db, byType)).toEqual([]);
  });

  it("sorts by title and caps at 500", async () => {
    await createResource(fixture.db, input("https://example.com/z", "Zebra"));
    await createResource(fixture.db, input("https://example.com/a", "Apple"));
    const sorted = await getLibraryResources(fixture.db, {
      ...EMPTY_VIEW_STATE,
      sort: "title-asc",
    });
    expect(sorted.map((r) => r.title)).toEqual(["Apple", "Zebra"]);
    expect(RESOURCE_GRID_CAP).toBe(500);
  });

  // Browse path also honours the domain and unorganized facets.
  it("filters by domain and by unorganized", async () => {
    const { collection } = await createCollection(fixture.db, { name: "Reading", parentId: null });
    const filed = await createResource(fixture.db, input("https://one.example.com/a", "Filed"));
    const loose = await createResource(fixture.db, input("https://two.example.org/b", "Loose"));
    await addResourceToCollection(fixture.db, filed.resource.id, collection.id);

    const byDomain = await getLibraryResources(fixture.db, {
      ...EMPTY_VIEW_STATE,
      domain: "two.example.org",
    });
    expect(byDomain.map((r) => r.id)).toEqual([loose.resource.id]);

    const unorganized = await getLibraryResources(fixture.db, {
      ...EMPTY_VIEW_STATE,
      unorganized: true,
    });
    expect(unorganized.map((r) => r.id)).toEqual([loose.resource.id]);
  });
});

describe("getCollectionSummaries covers", () => {
  const captured = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";

  it("prefers a capture over a remote image, then a gradient, and caps at four", async () => {
    const { collection } = await createCollection(fixture.db, { name: "Mosaic", parentId: null });
    const older = await createResource(fixture.db, {
      ...input("https://a.example.com/1", "Captured"),
      thumbnail: captured,
    });
    const remote = await createResource(fixture.db, {
      ...input("https://b.example.com/2", "Remote"),
      thumbnailUrl: "https://cdn.example.com/og.png",
    });
    const plains = await Promise.all(
      ["c", "d", "e"].map((label) =>
        createResource(fixture.db, input(`https://${label}.example.com/3`, `Plain ${label}`)),
      ),
    );

    for (const created of [older, remote, ...plains]) {
      await addResourceToCollection(fixture.db, created.resource.id, collection.id);
    }

    const summary = (await getCollectionSummaries(fixture.db)).find(
      (entry) => entry.collection.id === collection.id,
    );

    expect(summary?.covers).toHaveLength(4);
    expect(summary?.covers[0]).toMatchObject({
      domain: "a.example.com",
      thumbnail: captured,
      title: "Captured",
    });
    expect(summary?.covers[1]).toMatchObject({
      domain: "b.example.com",
      thumbnailUrl: "https://cdn.example.com/og.png",
    });
    // Text-only members keep the mosaic full, but never outrank a real image.
    expect(summary?.covers[2]?.thumbnail).toBeUndefined();
    expect(summary?.covers[2]?.thumbnailUrl).toBeUndefined();
    expect(summary?.count).toBe(5);
  });
});

describe("getCollectionSummaries GitHub covers", () => {
  const captured = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";

  it("skips legacy images for GitHub repo and skill matches but keeps profiles and other sites", async () => {
    const { collection } = await createCollection(fixture.db, { name: "GitHub", parentId: null });
    const repo = await createResource(fixture.db, {
      ...input("https://github.com/org/repo", "Repo"),
      thumbnail: captured,
      thumbnailUrl: "https://cdn.example.com/repo.png",
    });
    const skill = await createResource(fixture.db, {
      ...input("https://github.com/org/skills/tree/main/.claude/skills/pdf", "Skill"),
      thumbnailUrl: "https://cdn.example.com/skill.png",
    });
    const profile = await createResource(fixture.db, {
      ...input("https://github.com/org", "Profile"),
      thumbnail: captured,
    });
    const site = await createResource(fixture.db, {
      ...input("https://example.com/article", "Site"),
      thumbnailUrl: "https://cdn.example.com/site.png",
    });

    for (const created of [repo, skill, profile, site]) {
      await addResourceToCollection(fixture.db, created.resource.id, collection.id);
    }

    const summary = (await getCollectionSummaries(fixture.db)).find(
      (entry) => entry.collection.id === collection.id,
    );
    const byTitle = new Map(summary?.covers.map((cover) => [cover.title, cover]));
    expect(byTitle.get("Repo")?.thumbnail).toBeUndefined();
    expect(byTitle.get("Repo")?.thumbnailUrl).toBeUndefined();
    expect(byTitle.get("Skill")?.thumbnailUrl).toBeUndefined();
    expect(byTitle.get("Profile")?.thumbnail).toBe(captured);
    expect(byTitle.get("Site")?.thumbnailUrl).toBe("https://cdn.example.com/site.png");
  });

  it("carries the persisted coverColor into each mosaic cover", async () => {
    const { collection } = await createCollection(fixture.db, { name: "Colors", parentId: null });
    const created = await Promise.all(
      ["Repo", "Site"].map((title, index) =>
        createResource(fixture.db, input(`https://github.com/org/${title.toLowerCase()}`, title)),
      ),
    );
    await fixture.db.resources.update(created[0]!.resource.id, { coverColor: "terracotta" });
    await fixture.db.resources.update(created[1]!.resource.id, { coverColor: "emerald" });
    for (const item of created) {
      await addResourceToCollection(fixture.db, item.resource.id, collection.id);
    }

    const summary = (await getCollectionSummaries(fixture.db)).find(
      (entry) => entry.collection.id === collection.id,
    );
    const byTitle = new Map(summary?.covers.map((cover) => [cover.title, cover]));
    expect(byTitle.get("Repo")?.coverColor).toBe("terracotta");
    expect(byTitle.get("Site")?.coverColor).toBe("emerald");
  });
});

describe("viewDateBounds", () => {
  it("maps presets to open-ended lower bounds and parses custom ranges", () => {
    const week = viewDateBounds("week");
    expect(week).not.toBeNull();
    expect(week!.to).toBe(Number.POSITIVE_INFINITY);
    expect(week!.from).toBeLessThanOrEqual(Date.now());
    expect(week!.from).toBeGreaterThan(Date.now() - 8 * 24 * 60 * 60 * 1000);

    expect(viewDateBounds("custom:1000:2000")).toEqual({ from: 1000, to: 2000 });
    expect(viewDateBounds(undefined)).toBeNull();
  });
});

describe("windowing", () => {
  it("renders a 50-card window that grows to the cap", () => {
    const items = Array.from({ length: 600 }, (_, i) => i);
    expect(windowedResources(items, GRID_WINDOW_SIZE)).toHaveLength(50);
    expect(nextWindowSize(50)).toBe(100);
    expect(nextWindowSize(490)).toBe(500);
    expect(windowedResources(items, 500)).toHaveLength(500);
  });
});
