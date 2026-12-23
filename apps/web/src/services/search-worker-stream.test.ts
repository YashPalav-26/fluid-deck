import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resourceSchema } from "@fluid-deck/core";
import type { Resource } from "@fluid-deck/core";
import { FluidDeckDatabase } from "../persistence/db.ts";
import { addArticleHighlight, saveResourceArticle } from "../repositories/articles.ts";
import { SEARCH_WORKER_BATCH_SIZE, streamBuildDocuments } from "./search-build-stream.ts";
import { SearchWorkerCore } from "./search-worker-core.ts";
import type { WorkerSearchDocument, WorkerSearchRequest } from "./search-worker-protocol.ts";
import {
  getSearchIndexState,
  rebuildSearchIndex,
  searchFaceted,
  searchIndex,
  startSearch,
  type SearchWorkerLike,
} from "./search.ts";

const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function makeResource(id: number, title: string, overrides: Partial<Resource> = {}): Resource {
  const now = 1000 + id;
  return resourceSchema.parse({
    id: UUID(id),
    url: `https://example.com/${id}`,
    canonicalUrl: `https://example.com/${id}`,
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
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: null,
    deletedAt: null,
    ...overrides,
  });
}

class RecordingWorker implements SearchWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  private readonly core = new SearchWorkerCore();
  private terminated = false;
  readonly chunkSizes: number[] = [];

  postMessage(request: WorkerSearchRequest): void {
    if (request.type === "build:chunk") this.chunkSizes.push(request.documents.length);
    if (this.terminated) return;
    for (const response of this.core.handle(request)) {
      queueMicrotask(() => {
        if (!this.terminated) this.onmessage?.({ data: response } as MessageEvent<unknown>);
      });
    }
  }

  terminate(): void {
    this.terminated = true;
  }
}

let database: FluidDeckDatabase;

beforeEach(async () => {
  database = new FluidDeckDatabase(`fluid-deck-test-${crypto.randomUUID()}`);
  await database.open();
});

afterEach(async () => {
  database.close();
  await database.delete();
});

describe("bounded worker build streaming", () => {
  it("posts batches at or below the bound, drops each batch, and clears the snapshot", () => {
    const resources = Array.from({ length: 450 }, (_, index) =>
      makeResource(index + 1, `Resource ${index + 1}`),
    );
    const tagNamesByResourceId = new Map(
      resources.map((resource) => [resource.id, [`tag-${resource.id}`]]),
    );
    const collectionNamesByResourceId = new Map(
      resources.map((resource) => [resource.id, [`collection-${resource.id}`]]),
    );
    const articleTextByResourceId = new Map(
      resources.map((resource) => [resource.id, `article body for ${resource.id}`]),
    );
    const resourcesById = new Map(resources.map((resource) => [resource.id, resource]));
    const snapshot = {
      resources: [...resources],
      context: { tagNamesByResourceId, collectionNamesByResourceId, articleTextByResourceId },
      resourcesById,
    };
    const batches: WorkerSearchDocument[][] = [];
    const sizes: number[] = [];
    const seqs: number[] = [];
    const postChunk = vi.fn((documents: WorkerSearchDocument[], seq: number) => {
      sizes.push(documents.length);
      batches.push(documents);
      seqs.push(seq);
    });

    const sent = streamBuildDocuments(snapshot, postChunk);

    expect(sent).toBe(3);
    expect(seqs).toEqual([0, 1, 2]);
    expect(sizes).toEqual([SEARCH_WORKER_BATCH_SIZE, SEARCH_WORKER_BATCH_SIZE, 50]);
    expect(sizes.every((size) => size <= SEARCH_WORKER_BATCH_SIZE)).toBe(true);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(450);
    // Each posted array is emptied right after the post returns.
    expect(batches.every((batch) => batch.length === 0)).toBe(true);
    expect(snapshot.resources).toHaveLength(0);
    expect(snapshot.resourcesById.size).toBe(0);
    expect(tagNamesByResourceId.size).toBe(0);
    expect(collectionNamesByResourceId.size).toBe(0);
    expect(articleTextByResourceId.size).toBe(0);
  });

  it("projects plain notes and highlights without raw resource or article objects", () => {
    const resource = makeResource(1, "Field Notes", { notes: "<b>private</b> notes" });
    const snapshot = {
      resources: [resource],
      context: {
        articleTextByResourceId: new Map([[resource.id, "body text"]]),
        highlightsTextByResourceId: new Map([[resource.id, "quoted phrase"]]),
      },
    };
    let posted: WorkerSearchDocument[] = [];
    streamBuildDocuments(snapshot, (documents) => {
      posted = documents.map((document) => ({ ...document }));
    });

    expect(Object.keys(posted[0]!).sort()).toEqual(
      [
        "articleText",
        "collectionsText",
        "description",
        "highlightsText",
        "id",
        "notesText",
        "tagsText",
        "title",
        "typeText",
        "updatedAt",
        "urlText",
      ].sort(),
    );
    expect(posted[0]!.notesText).toBe("private notes");
    expect(posted[0]!.highlightsText).toBe("quoted phrase");
    expect(posted[0]).not.toHaveProperty("notes");
    expect(posted[0]).not.toHaveProperty("highlights");
  });

  it("uploads a large library through the worker in bounded chunks", async () => {
    const rows = Array.from({ length: 205 }, (_, index) =>
      makeResource(index + 1, `Guide ${index + 1}`),
    );
    await database.resources.bulkAdd(rows);
    await database.resources.add(makeResource(206, "Ocean Notes"));
    await saveResourceArticle(database, UUID(206), {
      articleText: "The pelagic zone is the open ocean water column with pelagic life.",
    });

    const worker = new RecordingWorker();
    await startSearch(database, { workerFactory: () => worker });

    expect(getSearchIndexState().engine).toBe("worker");
    expect(worker.chunkSizes.length).toBe(2);
    expect(worker.chunkSizes.every((size) => size <= SEARCH_WORKER_BATCH_SIZE)).toBe(true);
    expect(worker.chunkSizes.reduce((sum, size) => sum + size, 0)).toBe(206);
  });
});

describe("worker build parity with the main-thread index", () => {
  async function compare(query: string) {
    await database.resources.clear();
    await database.resourceArticles.clear();
    const rows = [
      makeResource(1, "Pelagic Guide"),
      makeResource(2, "Other Title"),
      makeResource(3, "Pelagic Deep"),
    ];
    await database.resources.bulkAdd(rows);
    await saveResourceArticle(database, UUID(2), {
      articleText: "A long text about pelagic ecosystems and the pelagic zone.",
    });
    await addArticleHighlight(database, UUID(2), {
      text: "pelagic zone quote",
      note: "remember this",
    });
    await database.resources.update(UUID(3), { notes: "pelagic field note" });

    const baseline = await rebuildSearchIndex(database);
    const expected = searchIndex(baseline, query).hits.map((hit) => ({
      id: hit.resource.id,
      snippet: hit.matchedSnippet,
    }));

    const worker = new RecordingWorker();
    await startSearch(database, { workerFactory: () => worker });
    const result = await searchFaceted(database, { q: query });
    return {
      expected,
      actual: result.ids.map((id) => ({ id, snippet: result.snippets[id] })),
    };
  }

  it("returns the same matches, ranking and snippets for title and body queries", async () => {
    const first = await compare("pelagic");
    expect(first.actual).toEqual(first.expected);
    expect(first.actual).toHaveLength(3);
    expect(first.actual.find((hit) => hit.id === UUID(2))?.snippet).toContain("pelagic");

    const second = await compare("other");
    expect(second.actual).toEqual(second.expected);
    expect(second.actual.map((hit) => hit.id)).toEqual([UUID(2)]);

    const note = await compare("field note");
    expect(note.actual).toEqual(note.expected);
    expect(note.actual.find((hit) => hit.id === UUID(3))?.snippet).toContain("Note:");

    const highlight = await compare("remember this");
    expect(highlight.actual).toEqual(highlight.expected);
    expect(highlight.actual.find((hit) => hit.id === UUID(2))?.snippet).toContain("Highlight:");
  });
});
