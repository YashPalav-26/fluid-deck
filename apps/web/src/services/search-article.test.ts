import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { resourceSchema } from "@fluid-deck/core";
import type { Resource } from "@fluid-deck/core";
import { FluidDeckDatabase } from "../persistence/db.ts";
import { createResource } from "../repositories/resources.ts";
import { saveResourceArticle } from "../repositories/articles.ts";
import { createSearchIndex, rebuildSearchIndex, searchFaceted, searchIndex } from "./search.ts";
import { extractMatchedSnippet } from "./search-engine.ts";

const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function makeResource(id: number, title: string): Resource {
  return resourceSchema.parse({
    id: UUID(id),
    url: `https://example.com/article-${id}`,
    canonicalUrl: `https://example.com/article-${id}`,
    title,
    description: "",
    thumbnailUrl: "",
    faviconUrl: "",
    domain: "example.com",
    type: "article",
    source: "extension",
    notes: "",
    extractionStatus: "complete",
    extractionNotes: [],
    createdAt: 1000 + id,
    updatedAt: 1000 + id,
    lastOpenedAt: null,
    deletedAt: null,
  });
}

describe("full-text article search", () => {
  it("indexes articleText and returns a matchedSnippet for body matches", () => {
    const resource = makeResource(1, "Field Notes");
    const context = {
      articleTextByResourceId: new Map([
        [UUID(1), "The pelagic zone begins below the sunlight layer of the ocean."],
      ]),
    };
    const index = createSearchIndex([resource], context);
    const { hits } = searchIndex(index, "pelagic");
    expect(hits).toHaveLength(1);
    expect(hits[0]!.matchedSnippet).toContain("pelagic");
    expect(hits[0]!.matchedSnippet).toContain("zone");
  });

  it("boosts title matches above article body matches", () => {
    const titleMatch = makeResource(1, "Pelagic Guide");
    const bodyMatch = makeResource(2, "Other Title");
    const index = createSearchIndex([titleMatch, bodyMatch], {
      articleTextByResourceId: new Map([[UUID(2), "A long text about pelagic ecosystems."]]),
    });
    const { hits } = searchIndex(index, "pelagic");
    expect(hits[0]!.resource.id).toBe(UUID(1));
    // The title hit has no body match, so it carries no snippet.
    expect(hits[0]!.matchedSnippet).toBeUndefined();
    expect(hits[1]!.matchedSnippet).toContain("pelagic");
  });

  it("returns no snippet when the query is absent from the body", () => {
    expect(extractMatchedSnippet("plain body text", "missing")).toBeUndefined();
    expect(extractMatchedSnippet("", "anything")).toBeUndefined();
  });

  it("rebuilds from the resourceArticles store and exposes snippets in faceted search", async () => {
    const database = new FluidDeckDatabase(`fluid-deck-article-search-${crypto.randomUUID()}`);
    await database.open();
    try {
      const { resource } = await createResource(database, {
        url: "https://ocean.example/pelagic",
        title: "Ocean Notes",
      });
      await saveResourceArticle(database, resource.id, {
        articleText: "The pelagic zone is the open ocean water column.",
      });
      await rebuildSearchIndex(database);
      const result = await searchFaceted(database, { q: "pelagic" });
      expect(result.map((item) => item.id)).toEqual([resource.id]);
      expect(result.snippets[resource.id]).toContain("pelagic");
    } finally {
      database.close();
      await database.delete();
    }
  });
});
