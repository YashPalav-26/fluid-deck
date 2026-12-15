import { beforeEach, describe, expect, it } from "vitest";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { createResource, emptyTrash, softDeleteResource } from "./resources.ts";
import {
  addArticleHighlight,
  deleteArticleHighlight,
  deleteResourceArticle,
  getResourceArticle,
  saveResourceArticle,
} from "./articles.ts";

const fixture = useTestDatabase();
let db: FluidDeckDatabase;
beforeEach(() => {
  db = fixture.db;
});

describe("resourceArticles repository", () => {
  it("creates, reads, updates and deletes the 1:1 article row", async () => {
    const { resource } = await createResource(db, { url: "https://example.com/read" });
    expect(await getResourceArticle(db, resource.id)).toBeNull();

    const saved = await saveResourceArticle(db, resource.id, {
      articleText: "One two three",
      articleHtml: "<p>One two three</p>",
      byline: "Ada",
      siteName: "Example",
    });
    expect(saved.resourceId).toBe(resource.id);
    expect(saved.wordCount).toBe(3);
    expect(saved.highlights).toEqual([]);

    const loaded = await getResourceArticle(db, resource.id);
    expect(loaded?.articleHtml).toBe("<p>One two three</p>");
    expect(loaded?.byline).toBe("Ada");

    const updated = await saveResourceArticle(db, resource.id, {
      articleText: "One two three four",
    });
    expect(updated.articleText).toBe("One two three four");
    expect(updated.wordCount).toBe(4);
    // Unspecified fields keep their stored value.
    expect(updated.articleHtml).toBe("<p>One two three</p>");

    await deleteResourceArticle(db, resource.id);
    expect(await getResourceArticle(db, resource.id)).toBeNull();
  });

  it("creates and deletes highlights while preserving article content", async () => {
    const { resource } = await createResource(db, { url: "https://example.com/highlight" });
    await saveResourceArticle(db, resource.id, { articleText: "Important sentence here." });

    const withHighlight = await addArticleHighlight(db, resource.id, {
      text: "Important sentence",
      note: "Key point",
    });
    expect(withHighlight.highlights).toHaveLength(1);
    const highlight = withHighlight.highlights[0]!;
    expect(highlight.text).toBe("Important sentence");
    expect(highlight.note).toBe("Key point");
    expect(withHighlight.articleText).toBe("Important sentence here.");

    const second = await addArticleHighlight(db, resource.id, { text: "here" });
    expect(second.highlights).toHaveLength(2);

    const afterDelete = await deleteArticleHighlight(db, resource.id, highlight.id);
    expect(afterDelete?.highlights.map((item) => item.text)).toEqual(["here"]);

    // Saving new article content keeps existing highlights.
    const updated = await saveResourceArticle(db, resource.id, {
      articleText: "Replacement article text.",
    });
    expect(updated.highlights.map((item) => item.text)).toEqual(["here"]);
  });

  it("cascades article and highlight cleanup when a resource is permanently deleted", async () => {
    const { resource } = await createResource(db, { url: "https://example.com/trash" });
    await saveResourceArticle(db, resource.id, { articleText: "Will be purged" });
    await addArticleHighlight(db, resource.id, { text: "purged" });

    await softDeleteResource(db, resource.id);
    await emptyTrash(db, { confirm: true });

    expect(await db.resources.get(resource.id)).toBeUndefined();
    expect(await getResourceArticle(db, resource.id)).toBeNull();
    expect(await db.resourceArticles.count()).toBe(0);
  });
});
