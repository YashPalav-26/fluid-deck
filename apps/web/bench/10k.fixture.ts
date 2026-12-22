/** 10k-resource benchmark fixture: collections, joins, tags, max-size thumbnails and large articles. */
import {
  MAX_ARTICLE_LENGTH,
  THUMBNAIL_MAX_CHARS,
  type Collection,
  type Resource,
  type ResourceArticle,
  type ResourceCollection,
  type ResourceTag,
  type Tag,
} from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../src/persistence/db.ts";

export const BENCH_RESOURCE_COUNT = 10_000;
export const BENCH_THUMBNAIL = `data:image/webp;base64,${"A".repeat(
  THUMBNAIL_MAX_CHARS - "data:image/webp;base64,".length,
)}`;
const BASE_TIME = Date.UTC(2025, 0, 1);

function uuid(index: number): string {
  return `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`;
}

export interface BenchSeed {
  liveCount: number;
  trashedCount: number;
  githubCount: number;
  collectionCount: number;
  unorganizedLiveCount: number;
}

/** Raw bulk writes skip repository transactions so seeding stays fast and deterministic. */
export async function seedBenchDatabase(
  database: FluidDeckDatabase,
  count: number = BENCH_RESOURCE_COUNT,
): Promise<BenchSeed> {
  const collections: Collection[] = Array.from({ length: 20 }, (_, index) => ({
    id: uuid(1_000_000 + index),
    name: `Collection ${index + 1}`,
    parentId: index >= 15 ? uuid(1_000_000 + (index - 15)) : null,
    orderIndex: index,
    createdAt: BASE_TIME + index,
    updatedAt: BASE_TIME + index,
  }));

  const tags: Tag[] = Array.from({ length: 20 }, (_, index) => ({
    id: uuid(2_000_000 + index),
    name: `tag-${index}`,
    normalizedName: `tag-${index}`,
    usageCount: 0,
    createdAt: BASE_TIME + index,
  }));

  const resources: Resource[] = [];
  const joins: ResourceCollection[] = [];
  const resourceTags: ResourceTag[] = [];
  const articleIds: string[] = [];
  const tagUsage = new Map<string, number>();
  let trashedCount = 0;
  let githubCount = 0;
  let unorganizedLiveCount = 0;

  for (let index = 0; index < count; index += 1) {
    const id = uuid(index + 1);
    const github = index % 5 === 0;
    const url = github
      ? `https://github.com/org-${index % 50}/repo-${index}`
      : `https://site-${index % 200}.example.com/articles/${index}`;
    const createdAt = BASE_TIME + index * 1000;
    const trashed = index % 50 === 0;
    if (trashed) trashedCount += 1;
    if (!trashed && index % 3 === 0) unorganizedLiveCount += 1;
    if (github) githubCount += 1;

    resources.push({
      id,
      url,
      canonicalUrl: url,
      title: `Benchmark resource ${index}`,
      description: `Description for benchmark resource ${index}`,
      thumbnailUrl: "",
      thumbnail: BENCH_THUMBNAIL,
      faviconUrl: "",
      domain: github ? "github.com" : `site-${index % 200}.example.com`,
      type: github ? "github" : "article",
      source: index % 2 === 0 ? "extension" : "import",
      notes: "",
      extractionStatus: "complete",
      extractionNotes: [],
      createdAt,
      updatedAt: createdAt,
      lastOpenedAt: null,
      deletedAt: trashed ? createdAt + 500 : null,
    });

    // Leave one in three resources unorganized so Inbox and collection counts differ.
    if (index % 3 !== 0) {
      const first = collections[index % 15]!;
      joins.push({ resourceId: id, collectionId: first.id, addedAt: createdAt });
      if (index % 7 === 0) {
        const second = collections[(index + 3) % 15]!;
        joins.push({ resourceId: id, collectionId: second.id, addedAt: createdAt });
      }
    }

    if (index % 4 === 0) {
      const tag = tags[index % tags.length]!;
      resourceTags.push({ resourceId: id, tagId: tag.id });
      tagUsage.set(tag.id, (tagUsage.get(tag.id) ?? 0) + 1);
    }
    if (index % 6 === 0) {
      const secondTag = tags[(index + 5) % tags.length]!;
      resourceTags.push({ resourceId: id, tagId: secondTag.id });
      tagUsage.set(secondTag.id, (tagUsage.get(secondTag.id) ?? 0) + 1);
    }

    if (index % 2000 === 0) articleIds.push(id);
  }
  for (const tag of tags) tag.usageCount = tagUsage.get(tag.id) ?? 0;

  const articles: ResourceArticle[] = articleIds.map((resourceId, index) => ({
    resourceId,
    articleText: `benchmark body ${index} `.padEnd(MAX_ARTICLE_LENGTH - 100, "x"),
    articleHtml: `<p>${"benchmark html ".padEnd(MAX_ARTICLE_LENGTH - 100, "y")}</p>`,
    byline: "Bench",
    siteName: "Site",
    wordCount: 40_000,
    highlights: [],
    updatedAt: BASE_TIME,
  }));

  await database.transaction(
    "rw",
    [
      database.resources,
      database.collections,
      database.tags,
      database.resourceCollections,
      database.resourceTags,
      database.resourceArticles,
    ],
    async () => {
      await database.resources.bulkAdd(resources);
      await database.collections.bulkAdd(collections);
      await database.tags.bulkAdd(tags);
      await database.resourceCollections.bulkAdd(joins);
      await database.resourceTags.bulkAdd(resourceTags);
      await database.resourceArticles.bulkAdd(articles);
    },
  );

  return {
    liveCount: count - trashedCount,
    trashedCount,
    githubCount,
    collectionCount: collections.length,
    unorganizedLiveCount,
  };
}
