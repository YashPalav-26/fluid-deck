/** Streaming JSON export in 500-record chunks; Raindrop-compatible envelope with collectionIds preserving all memberships. */
import { sanitizeThumbnail, type Resource } from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { CHECKSUM_FIELD, computeSha256Bytes } from "../services/integrity.ts";
import type { ExportFile, ExportScope, ExportSource } from "./source.ts";
import { exportFilename, loadExportSource, selectExportResources } from "./source.ts";

export const EXPORT_FORMAT_VERSION = 1;
export const EXPORT_CHUNK_SIZE = 500;
/** Above this estimated size the dialog warns that the backup is large. */
export const EXPORT_LARGE_WARNING_BYTES = 50 * 1024 * 1024;
/** Above this size the checksum is omitted instead of materializing a second full copy. */
export const EXPORT_CHECKSUM_MAX_BYTES = 100 * 1024 * 1024;
/** Explicit envelope value for very large backups where the checksum is skipped. */
export const EXPORT_CHECKSUM_OMITTED = "omitted (size limit)";

export type JsonExport = ExportFile;

interface ExportItem {
  _id: string;
  link: string;
  title: string;
  description: string;
  note: string;
  cover: string;
  /** Captured local thumbnail data URL; optional so older backups still parse. */
  thumbnail?: string;
  /** Persisted cover swatch ID; optional so older backups stay clean. */
  coverColor?: string;
  faviconUrl: string;
  canonicalUrl: string;
  domain: string;
  type: Resource["type"];
  source: Resource["source"];
  extractionStatus: Resource["extractionStatus"];
  extractionNotes: string[];
  created: string;
  lastUpdate: string;
  lastOpenedAt: string | null;
  collectionIds: string[];
  /** Raindrop's single-folder field; the parser reads this one back. */
  collection: { $id: string } | null;
  tags: string[];
  article?: {
    text: string;
    html: string;
    byline: string;
    siteName: string;
    wordCount: number;
    highlights: Array<{ id: string; text: string; note?: string; createdAt: number }>;
  };
}

function toItem(resource: Resource, source: ExportSource, includeThumbnails: boolean): ExportItem {
  const collectionIds = source.collectionIds.get(resource.id) ?? [];
  const primaryCollection = collectionIds[0];
  const article = source.articles.get(resource.id);
  const thumbnail = includeThumbnails ? sanitizeThumbnail(resource.thumbnail) : undefined;
  return {
    _id: resource.id,
    link: resource.url,
    title: resource.title,
    description: resource.description,
    note: resource.notes,
    cover: resource.thumbnailUrl,
    ...(thumbnail === undefined ? {} : { thumbnail }),
    ...(resource.coverColor === undefined ? {} : { coverColor: resource.coverColor }),
    faviconUrl: resource.faviconUrl,
    canonicalUrl: resource.canonicalUrl,
    domain: resource.domain,
    type: resource.type,
    source: resource.source,
    extractionStatus: resource.extractionStatus,
    extractionNotes: resource.extractionNotes,
    created: new Date(resource.createdAt).toISOString(),
    lastUpdate: new Date(resource.updatedAt).toISOString(),
    lastOpenedAt:
      resource.lastOpenedAt === null ? null : new Date(resource.lastOpenedAt).toISOString(),
    collectionIds,
    collection: primaryCollection === undefined ? null : { $id: primaryCollection },
    tags: source.tagNames.get(resource.id) ?? [],
    ...(article === undefined
      ? {}
      : {
          article: {
            text: article.articleText,
            html: article.articleHtml,
            byline: article.byline,
            siteName: article.siteName,
            wordCount: article.wordCount,
            highlights: article.highlights,
          },
        }),
  };
}

/** SHA-256 of the file text with the checksum value emptied, or null without Web Crypto. */
async function checksumOf(parts: readonly BlobPart[]): Promise<string | null> {
  try {
    const bytes = new Uint8Array(await new Blob([...parts]).arrayBuffer());
    return await computeSha256Bytes(bytes);
  } catch {
    // An old browser or a locked-down context: the file is written without a
    // checksum, and import treats that as "not verifiable", never as corruption.
    return null;
  }
}

const encoder = new TextEncoder();

function utf8ByteLength(text: string): number {
  return encoder.encode(text).length;
}

/** Checksum is SHA-256 of the file text with an empty checksum field, so import verifies bytes without re-serializing. */
async function serialize(
  source: ExportSource,
  includeThumbnails: boolean,
  checksumMaxBytes: number,
): Promise<Blob> {
  const header = {
    result: true,
    version: source.meta.version,
    exportedAt: source.meta.exportedAt,
    resourceCount: source.meta.resourceCount,
    truncated: source.meta.truncated,
  };
  const headerOpen = `${JSON.stringify(header).slice(0, -1)},"${CHECKSUM_FIELD}":"`;
  const parts: string[] = [];
  let totalBytes = utf8ByteLength(headerOpen) + 1;
  const push = (part: string) => {
    parts.push(part);
    totalBytes += utf8ByteLength(part);
  };
  push(
    `,"collections":${JSON.stringify(
      source.collections.map((collection) => ({
        _id: collection.id,
        title: collection.name,
        parent: collection.parentId === null ? null : { $id: collection.parentId },
        sort: collection.orderIndex,
      })),
    )}`,
  );
  push(
    `,"tags":${JSON.stringify(
      source.tags.map((tag) => ({ _id: tag.id, tag: tag.name, count: tag.count })),
    )}`,
  );
  // Optional user metadata: older backups without this field still import.
  push(
    `,"savedSearches":${JSON.stringify(
      source.savedSearches.map((saved) => ({
        _id: saved.id,
        name: saved.name,
        filterStateJson: saved.filterStateJson,
        createdAt: saved.createdAt,
        alertEnabled: saved.alertEnabled,
      })),
    )}`,
  );
  push(`,"items":[`);

  let first = true;
  for (let index = 0; index < source.resources.length; index += EXPORT_CHUNK_SIZE) {
    const chunk = source.resources.slice(index, index + EXPORT_CHUNK_SIZE);
    const items = chunk.map((resource) => toItem(resource, source, includeThumbnails));
    // `JSON.stringify` of the chunk, minus its brackets.
    const body = JSON.stringify(items).slice(1, -1);
    if (body.length > 0) push(first ? body : `,${body}`);
    first = false;
    // Drop the mapped chunk and its rows before building the next one.
    items.length = 0;
    chunk.length = 0;
  }
  push(`]}`);

  // Release loaded rows and article bodies before hashing so only the parts stay alive.
  source.resources.length = 0;
  source.articles.clear();
  source.collectionIds.clear();
  source.tagNames.clear();
  source.collections.length = 0;
  source.tags.length = 0;
  source.savedSearches.length = 0;

  if (totalBytes > checksumMaxBytes) {
    // Very large backup: skip the second full copy and say so in the envelope.
    return new Blob([headerOpen, EXPORT_CHECKSUM_OMITTED, '"', ...parts], {
      type: "application/json",
    });
  }
  // Hash the exact text with the value empty, then fill the value in.
  const payloadParts = [headerOpen, '"', ...parts];
  const checksum = await checksumOf(payloadParts);
  if (checksum === null) return new Blob(payloadParts, { type: "application/json" });
  return new Blob([headerOpen, checksum, '"', ...parts], { type: "application/json" });
}

export async function exportJson(
  database: FluidDeckDatabase,
  scope: ExportScope,
  options: { now?: number; includeThumbnails?: boolean; checksumMaxBytes?: number } = {},
): Promise<JsonExport> {
  const source = await loadExportSource(database, scope, {
    now: options.now,
    version: EXPORT_FORMAT_VERSION,
  });
  const includeThumbnails = options.includeThumbnails !== false;

  return {
    blob: await serialize(
      source,
      includeThumbnails,
      options.checksumMaxBytes ?? EXPORT_CHECKSUM_MAX_BYTES,
    ),
    filename: exportFilename(source.meta, "json"),
    meta: source.meta,
  };
}

export interface ExportSizeEstimate {
  bytes: number;
  resourceCount: number;
}

const ITEM_OVERHEAD_BYTES = 420;
const ARTICLE_OVERHEAD_BYTES = 110;
const HIGHLIGHT_OVERHEAD_BYTES = 70;
const ENVELOPE_OVERHEAD_BYTES = 260;

/** Sums stored string lengths without materializing JSON; articles stream so bodies are never arrayed. */
export async function estimateExportBytes(
  database: FluidDeckDatabase,
  scope: ExportScope,
  options: { includeThumbnails?: boolean } = {},
): Promise<ExportSizeEstimate> {
  const includeThumbnails = options.includeThumbnails !== false;
  const resources = await selectExportResources(database, scope);
  const resourceCount = resources.length;
  const resourceIds = new Set<string>();
  let bytes = ENVELOPE_OVERHEAD_BYTES;
  for (const resource of resources) {
    resourceIds.add(resource.id);
    bytes +=
      ITEM_OVERHEAD_BYTES +
      resource.id.length +
      resource.url.length +
      resource.title.length +
      resource.description.length +
      resource.notes.length +
      resource.thumbnailUrl.length +
      resource.faviconUrl.length +
      resource.canonicalUrl.length +
      resource.domain.length +
      resource.type.length +
      resource.source.length +
      resource.extractionStatus.length +
      resource.extractionNotes.join("").length +
      (resource.coverColor === undefined ? 0 : resource.coverColor.length + 16) +
      (includeThumbnails ? (sanitizeThumbnail(resource.thumbnail)?.length ?? 0) : 0);
  }
  resources.length = 0;
  await database.resourceArticles.each((article) => {
    if (!resourceIds.has(article.resourceId)) return;
    bytes +=
      ARTICLE_OVERHEAD_BYTES +
      article.articleText.length +
      article.articleHtml.length +
      article.byline.length +
      article.siteName.length;
    for (const highlight of article.highlights) {
      bytes += HIGHLIGHT_OVERHEAD_BYTES + highlight.text.length + (highlight.note?.length ?? 0);
    }
  });
  resourceIds.clear();
  return { bytes: Math.ceil(bytes), resourceCount };
}
