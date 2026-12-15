/**
 * Shared MiniSearch engine (SEARCH-002/008). Kept free of Dexie and browser
 * APIs so the same implementation runs on the main thread and in a module
 * worker. MiniSearch's concrete API does not leak past this module.
 */
import MiniSearch from "minisearch";
import { tokenize, SEARCH_FIELD_WEIGHTS } from "@fluid-deck/core";
import type { Resource } from "@fluid-deck/core";

export const SEARCH_FIELDS = [
  "title",
  "tagsText",
  "description",
  "articleText",
  "urlText",
  "collectionsText",
  "typeText",
] as const;

export const SEARCH_STORE_FIELDS = [
  "title",
  "tagsText",
  "description",
  "articleText",
  "urlText",
] as const;

export interface SearchDocument {
  id: string;
  title: string;
  tagsText: string;
  description: string;
  articleText: string;
  urlText: string;
  collectionsText: string;
  typeText: string;
  updatedAt: number;
}

export interface SearchContext {
  tagNamesByResourceId?: Map<string, string[]>;
  collectionNamesByResourceId?: Map<string, string[]>;
  articleTextByResourceId?: Map<string, string>;
}

export interface SearchDocumentMeta {
  id: string;
  title: string;
  updatedAt: number;
}

export function buildSearchDocument(
  resource: Resource,
  context: SearchContext = {},
): SearchDocument {
  const tagNames = context.tagNamesByResourceId?.get(resource.id) ?? [];
  const collectionNames = context.collectionNamesByResourceId?.get(resource.id) ?? [];
  return {
    id: resource.id,
    title: resource.title,
    tagsText: tagNames.join(" "),
    description: resource.description,
    articleText: context.articleTextByResourceId?.get(resource.id) ?? "",
    urlText: `${resource.canonicalUrl} ${resource.domain}`,
    collectionsText: collectionNames.join(" "),
    typeText: resource.type,
    updatedAt: resource.updatedAt,
  };
}

export function createMiniSearch(): MiniSearch<SearchDocument> {
  return new MiniSearch<SearchDocument>({
    fields: [...SEARCH_FIELDS],
    idField: "id",
    storeFields: [...SEARCH_STORE_FIELDS],
    tokenize: (text: string) => tokenize(text),
    searchOptions: {
      boost: { ...SEARCH_FIELD_WEIGHTS },
      prefix: true,
      fuzzy: 0.2,
    },
  });
}

export interface RankedSearchHit {
  id: string;
  score: number;
  matchedTerms: string[];
  matchedSnippet?: string;
}

const SNIPPET_BEFORE = 80;
const SNIPPET_AFTER = 120;

/**
 * Short body excerpt around the first query token found in the article text.
 * Returns undefined when the query does not occur inside the body.
 */
export function extractMatchedSnippet(
  articleText: string | undefined,
  query: string,
): string | undefined {
  if (!articleText) return undefined;
  const lower = articleText.toLowerCase();
  const terms = tokenize(query);
  if (terms.length === 0) return undefined;
  let index = -1;
  let termLength = 0;
  for (const term of terms) {
    const found = lower.indexOf(term);
    if (found !== -1 && (index === -1 || found < index)) {
      index = found;
      termLength = term.length;
    }
  }
  if (index === -1) return undefined;
  const start = Math.max(0, index - SNIPPET_BEFORE);
  const end = Math.min(articleText.length, index + termLength + SNIPPET_AFTER);
  const body = articleText.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${body}${end < articleText.length ? "…" : ""}`;
}

export interface RankedSearchResult {
  hits: RankedSearchHit[];
  partial: boolean;
  total: number;
}

/**
 * MiniSearch query + approved ranking rules. The caller owns the metadata
 * lookup so the main thread can use Resource objects and the worker its
 * compact document metadata without cloning Resources.
 */
export function queryMiniSearch(
  mini: MiniSearch<SearchDocument>,
  query: string,
  metaById: ReadonlyMap<string, SearchDocumentMeta>,
  limit: number,
): RankedSearchResult {
  const trimmed = query.trim();
  if (trimmed.length === 0) return { hits: [], partial: false, total: 0 };

  const normalizedQuery = trimmed.normalize("NFC").toLowerCase();

  let results = mini.search(trimmed, { combineWith: "AND", prefix: true, fuzzy: 0.2 });
  let partial = false;
  if (results.length === 0) {
    results = mini.search(trimmed, { combineWith: "OR", prefix: true, fuzzy: 0.2 });
    partial = results.length > 0;
  }

  const sorted = [...results].sort((a, b) => {
    const ra = metaById.get(String(a.id));
    const rb = metaById.get(String(b.id));
    const aExact = (ra?.title ?? "").normalize("NFC").toLowerCase().trim() === normalizedQuery;
    const bExact = (rb?.title ?? "").normalize("NFC").toLowerCase().trim() === normalizedQuery;
    if (aExact !== bExact) return aExact ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    const ua = ra?.updatedAt ?? 0;
    const ub = rb?.updatedAt ?? 0;
    if (ub !== ua) return ub - ua;
    const ta = ra?.title ?? "";
    const tb = rb?.title ?? "";
    if (ta !== tb) return ta < tb ? -1 : 1;
    const ida = String(a.id);
    const idb = String(b.id);
    return ida < idb ? -1 : ida > idb ? 1 : 0;
  });

  return {
    hits: sorted.slice(0, limit).map((result) => {
      const body = (result as unknown as { articleText?: unknown }).articleText;
      const snippet = typeof body === "string" ? extractMatchedSnippet(body, trimmed) : undefined;
      return {
        id: String(result.id),
        score: result.score,
        matchedTerms: result.terms,
        ...(snippet === undefined ? {} : { matchedSnippet: snippet }),
      };
    }),
    partial,
    total: sorted.length,
  };
}
