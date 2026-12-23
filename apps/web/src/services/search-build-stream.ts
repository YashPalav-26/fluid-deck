/** Bounded worker build streaming: projects one batch at a time and releases the snapshot after the last post. */
import type { Resource } from "@fluid-deck/core";
import { buildSearchDocument } from "./search-engine.ts";
import type { SearchContext } from "./search-engine.ts";
import type { WorkerSearchDocument } from "./search-worker-protocol.ts";

/** Upper bound of documents sent in one postMessage; keeps peak main-thread memory flat. */
export const SEARCH_WORKER_BATCH_SIZE = 200;

export interface SearchBuildSnapshot {
  resources: Resource[];
  context: SearchContext;
  resourcesById?: Map<string, Resource>;
}

export interface StreamBuildOptions {
  batchSize?: number;
  checkCurrent?: () => void;
}

function clearSnapshot(snapshot: SearchBuildSnapshot): void {
  snapshot.resources.length = 0;
  snapshot.resourcesById?.clear();
  snapshot.context.tagNamesByResourceId?.clear();
  snapshot.context.collectionNamesByResourceId?.clear();
  snapshot.context.articleTextByResourceId?.clear();
  snapshot.context.highlightsTextByResourceId?.clear();
}

/** Posts bounded document batches, drops each batch reference at once, then clears the snapshot. */
export function streamBuildDocuments(
  snapshot: SearchBuildSnapshot,
  postChunk: (documents: WorkerSearchDocument[], seq: number) => void,
  options: StreamBuildOptions = {},
): number {
  const total = snapshot.resources.length;
  const batchSize = Math.max(1, options.batchSize ?? SEARCH_WORKER_BATCH_SIZE);
  let seq = 0;
  try {
    for (let index = 0; index < total; index += batchSize) {
      options.checkCurrent?.();
      const end = Math.min(index + batchSize, total);
      const batch: WorkerSearchDocument[] = [];
      for (let cursor = index; cursor < end; cursor += 1) {
        batch.push(buildSearchDocument(snapshot.resources[cursor]!, snapshot.context));
      }
      postChunk(batch, seq);
      // postMessage clones synchronously, so dropping the batch now lets GC reclaim it.
      batch.length = 0;
      seq += 1;
    }
  } finally {
    clearSnapshot(snapshot);
  }
  return seq;
}
