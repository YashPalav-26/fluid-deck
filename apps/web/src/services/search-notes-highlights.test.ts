import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { resourceSchema } from "@fluid-deck/core";
import type { Resource } from "@fluid-deck/core";
import { FluidDeckDatabase } from "../persistence/db.ts";
import { createResource, updateResource } from "../repositories/resources.ts";
import {
  addArticleHighlight,
  deleteArticleHighlight,
  saveResourceArticle,
} from "../repositories/articles.ts";
import {
  buildSearchDocument,
  createSearchIndex,
  extractMatchedSnippet,
  getSearchIndexState,
  rebuildSearchIndex,
  searchFaceted,
  searchIndex,
  searchResources,
  syncResource,
  toHighlightsSearchText,
  toPlainSearchText,
} from "./search.ts";

const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function makeResource(id: number, title: string, overrides: Partial<Resource> = {}): Resource {
  return resourceSchema.parse({
    id: UUID(id),
    url: `https://example.com/note-${id}`,
    canonicalUrl: `https://example.com/note-${id}`,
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
    ...overrides,
  });
}

describe("notes and highlights search", () => {
  it("returns a resource with a note snippet when only its note matches", () => {
    const resource = makeResource(1, "Ocean Guide", {
      notes: "The abyssal plain holds manganese nodules.",
    });
    const index = createSearchIndex([resource]);
    const { hits } = searchIndex(index, "manganese");
    expect(hits).toHaveLength(1);
    expect(hits[0]!.matchedSnippet).toMatch(/^Note: /);
    expect(hits[0]!.matchedSnippet).toContain("manganese nodules");
  });

  it("returns a highlight snippet for quoted text and highlight annotations", () => {
    const resource = makeResource(1, "Deep Sea Notes");
    const highlights = toHighlightsSearchText([
      { text: "Hydrothermal vents host unique life", note: "compare with feldspar" },
    ]);
    const index = createSearchIndex([resource], {
      highlightsTextByResourceId: new Map([[resource.id, highlights]]),
    });

    const quote = searchIndex(index, "hydrothermal").hits[0]!;
    expect(quote.matchedSnippet).toMatch(/^Highlight: /);
    expect(quote.matchedSnippet).toContain("Hydrothermal vents");

    const annotation = searchIndex(index, "feldspar").hits[0]!;
    expect(annotation.matchedSnippet).toMatch(/^Highlight: /);
    expect(annotation.matchedSnippet).toContain("feldspar");
  });

  it("keeps exact title matches first and gives them no note snippet", () => {
    const titled = makeResource(1, "Pelagic", { notes: "pelagic note" });
    const noteOnly = makeResource(2, "Other", { notes: "pelagic deep note" });
    const index = createSearchIndex([titled, noteOnly]);
    const hits = searchIndex(index, "pelagic").hits;
    expect(hits[0]!.resource.id).toBe(UUID(1));
    expect(hits[0]!.matchedSnippet).toBeUndefined();
    expect(hits[1]!.matchedSnippet).toMatch(/^Note: /);
  });

  it("never indexes HTML tags or markup from notes and highlights", () => {
    const resource = makeResource(1, "Doc", {
      notes: "<marker>alphaword</marker><script>evilword</script>",
    });
    expect(toPlainSearchText(resource.notes)).toBe("alphaword");
    expect(
      toHighlightsSearchText([{ text: "<em>quotedword</em>", note: "<b>annotword</b>" }]),
    ).toBe("quotedword annotword");

    const doc = buildSearchDocument(resource, {
      highlightsTextByResourceId: new Map([
        [
          resource.id,
          toHighlightsSearchText([{ text: "<em>quotedword</em>", note: "<b>annotword</b>" }]),
        ],
      ]),
    });
    expect(doc.notesText).toBe("alphaword");
    expect(doc.highlightsText).toBe("quotedword annotword");
    expect(doc.notesText).not.toContain("<");
    expect(doc.highlightsText).not.toContain("<");

    const index = createSearchIndex([resource], {
      highlightsTextByResourceId: new Map([[resource.id, doc.highlightsText]]),
    });
    expect(searchResources(index, "marker")).toEqual([]);
    expect(searchResources(index, "evilword")).toEqual([]);
    expect(searchResources(index, "em")).toEqual([]);
    expect(searchIndex(index, "alphaword").hits[0]!.matchedSnippet).not.toContain("<");
    expect(searchIndex(index, "quotedword").hits[0]!.matchedSnippet).toBeDefined();
    expect(searchIndex(index, "quotedword").hits[0]!.matchedSnippet).not.toContain("<");
    expect(searchIndex(index, "annotword").hits[0]!.matchedSnippet).toMatch(/^Highlight: /);
  });

  it("extracts note and highlight snippets without matching body text", () => {
    expect(extractMatchedSnippet("plain text", "missing")).toBeUndefined();
    expect(toPlainSearchText(undefined)).toBe("");
    expect(toHighlightsSearchText([])).toBe("");
  });

  it("updates the index incrementally when notes change and stop matching", async () => {
    const database = new FluidDeckDatabase(`fluid-deck-note-search-${crypto.randomUUID()}`);
    await database.open();
    try {
      const { resource } = await createResource(database, {
        url: "https://notes.example/page",
        title: "Lab Notes",
        notes: "obsidian clue",
      });
      await rebuildSearchIndex(database);

      const initial = await searchFaceted(database, { q: "obsidian" });
      expect(initial.snippets[resource.id]).toMatch(/^Note: /);

      await updateResource(database, resource.id, { notes: "granite clue" });
      await syncResource(database, resource.id);

      const afterEdit = await searchFaceted(database, { q: "granite" });
      expect(afterEdit.ids).toEqual([resource.id]);
      expect(afterEdit.snippets[resource.id]).toContain("granite clue");
      expect((await searchFaceted(database, { q: "obsidian" })).ids).toEqual([]);

      await updateResource(database, resource.id, { notes: "" });
      await syncResource(database, resource.id);
      expect((await searchFaceted(database, { q: "granite" })).ids).toEqual([]);
      expect((await searchFaceted(database, { q: "obsidian" })).ids).toEqual([]);
    } finally {
      database.close();
      await database.delete();
    }
  });

  it("updates the index incrementally when highlights are added and deleted", async () => {
    const database = new FluidDeckDatabase(`fluid-deck-highlight-search-${crypto.randomUUID()}`);
    await database.open();
    try {
      const { resource } = await createResource(database, {
        url: "https://highlights.example/page",
        title: "Field Report",
      });
      await saveResourceArticle(database, resource.id, {
        articleText: "Basalt columns line the coast.",
      });
      await rebuildSearchIndex(database);

      const withHighlight = await addArticleHighlight(database, resource.id, {
        text: "basalt clue",
        note: "feldspar annotation",
      });
      await syncResource(database, resource.id);

      const quote = await searchFaceted(database, { q: "basalt" });
      expect(quote.ids).toEqual([resource.id]);
      expect(quote.snippets[resource.id]).toMatch(/^Highlight: /);
      expect(quote.snippets[resource.id]).toContain("basalt clue");

      const note = await searchFaceted(database, { q: "feldspar" });
      expect(note.ids).toEqual([resource.id]);
      expect(note.snippets[resource.id]).toMatch(/^Highlight: /);

      const highlightId = withHighlight.highlights[0]!.id;
      await deleteArticleHighlight(database, resource.id, highlightId);
      await syncResource(database, resource.id);

      expect((await searchFaceted(database, { q: "feldspar" })).ids).toEqual([]);
      // The article body remains searchable after the highlight is removed.
      const body = await searchFaceted(database, { q: "basalt" });
      expect(body.ids).toEqual([resource.id]);
      expect(body.snippets[resource.id]).toContain("Basalt columns");
      expect(getSearchIndexState().index?.mini.documentCount).toBe(1);
    } finally {
      database.close();
      await database.delete();
    }
  });
});
