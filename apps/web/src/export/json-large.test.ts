// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { addArticleHighlight, saveResourceArticle } from "../repositories/articles.ts";
import { createCollection } from "../repositories/collections.ts";
import { addResourceToCollection, addTagToResource } from "../repositories/relationships.ts";
import { createResource } from "../repositories/resources.ts";
import { createTag } from "../repositories/tags.ts";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { validateRaindropImport } from "../import/validate.ts";
import { verifyExportChecksum } from "../services/integrity.ts";
import { EXPORT_CHECKSUM_OMITTED, estimateExportBytes, exportJson } from "./json.ts";

const fixture = useTestDatabase();
const CAPTURED = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";

async function seedLarge() {
  const folder = await createCollection(fixture.db, { name: "Reading", parentId: null });
  const tag = await createTag(fixture.db, "large");
  const saved = [];
  for (let index = 0; index < 5; index += 1) {
    const created = await createResource(fixture.db, {
      url: `https://large.example/${index}`,
      title: `Large item ${index}`,
      description: `Description ${index}`,
      notes: `Note ${index}`,
      thumbnail: CAPTURED,
      type: index % 2 === 0 ? "article" : "video",
    });
    saved.push(created.resource);
  }
  await addResourceToCollection(fixture.db, saved[0]!.id, folder.collection.id);
  await addTagToResource(fixture.db, saved[0]!.id, tag.tag.id);
  await saveResourceArticle(fixture.db, saved[0]!.id, {
    articleText: "Long article body for the large export estimate.",
    articleHtml: "<p>Long article body for the large export estimate.</p>",
    byline: "Ada",
    siteName: "Example",
    wordCount: 8,
  });
  await addArticleHighlight(fixture.db, saved[0]!.id, { text: "article body", note: "keep" });
  return saved;
}

describe("large JSON export safety", () => {
  it("estimates payload weight from stored lengths within tolerance", async () => {
    await seedLarge();
    const scope = { kind: "all" as const };
    const estimate = await estimateExportBytes(fixture.db, scope, { includeThumbnails: true });
    const exported = await exportJson(fixture.db, scope);
    const actual = exported.blob.size;

    expect(estimate.resourceCount).toBe(5);
    expect(Math.abs(estimate.bytes - actual) / actual).toBeLessThan(0.25);

    const withoutThumbnails = await estimateExportBytes(fixture.db, scope, {
      includeThumbnails: false,
    });
    expect(withoutThumbnails.bytes).toBeLessThan(estimate.bytes);
  });

  it("keeps captured thumbnails on by default with a valid checksum", async () => {
    await seedLarge();
    const exported = await exportJson(fixture.db, { kind: "all" });
    const text = await exported.blob.text();
    const data = JSON.parse(text) as { items: Array<{ thumbnail?: string }>; checksum?: string };

    expect(data.items[0]?.thumbnail).toBe(CAPTURED);
    expect(data.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(await verifyExportChecksum(text)).toBe("valid");
  });

  it("omits the checksum above the cap and still imports without throwing", async () => {
    const saved = await seedLarge();
    const exported = await exportJson(fixture.db, { kind: "all" }, { checksumMaxBytes: 1 });
    const text = await exported.blob.text();
    const data = JSON.parse(text) as {
      checksum?: string;
      items: Array<{ thumbnail?: string }>;
    };

    expect(data.checksum).toBe(EXPORT_CHECKSUM_OMITTED);
    expect(await verifyExportChecksum(text)).toBe("missing");

    let validated: ReturnType<typeof validateRaindropImport> | undefined;
    expect(() => {
      validated = validateRaindropImport(text);
    }).not.toThrow();
    expect(validated?.resources).toHaveLength(5);
    expect(validated?.resources[0]?.input.thumbnail).toBe(CAPTURED);
    expect(validated?.warnings.some((warning) => /checksum/i.test(warning.reason))).toBe(false);
    expect(saved[0]?.id).toBeTruthy();
  });
});
