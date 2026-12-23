/** Shared MiniSearch engine; no Dexie or browser APIs so it runs on main thread and in the worker, and MiniSearch's API stays internal. */
import MiniSearch from "minisearch";
import { tokenize, SEARCH_FIELD_WEIGHTS } from "@fluid-deck/core";
import type { Resource } from "@fluid-deck/core";

export const SEARCH_FIELDS = [
  "title",
  "tagsText",
  "description",
  "notesText",
  "highlightsText",
  "articleText",
  "urlText",
  "collectionsText",
  "typeText",
] as const;

export const SEARCH_STORE_FIELDS = [
  "title",
  "description",
  "notesText",
  "highlightsText",
  "articleText",
  "urlText",
] as const;

export interface SearchDocument {
  id: string;
  title: string;
  tagsText: string;
  description: string;
  notesText: string;
  highlightsText: string;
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
  highlightsTextByResourceId?: Map<string, string>;
}

/** Strips markup so tags never become searchable text; works without a DOM. */
export function toPlainSearchText(value: unknown): string {
  if (typeof value !== "string" || value === "") return "";
  return value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/gi, (_match, entity: string) => {
      switch (entity.toLowerCase()) {
        case "nbsp":
          return " ";
        case "amp":
          return "&";
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "quot":
          return '"';
        default:
          return "'";
      }
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Joins highlight quotes and annotations into one plain-text field. */
export function toHighlightsSearchText(
  highlights: readonly { text: string; note?: string }[] | undefined,
): string {
  if (!highlights || highlights.length === 0) return "";
  return toPlainSearchText(
    highlights
      .map((highlight) => [highlight.text, highlight.note ?? ""].filter(Boolean).join(" "))
      .join(" "),
  );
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
    notesText: toPlainSearchText(resource.notes),
    highlightsText: toPlainSearchText(context.highlightsTextByResourceId?.get(resource.id) ?? ""),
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

/** Short article excerpt around the first query token, or undefined when absent. */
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

/** Query and ranking rules; the caller owns metadata lookup. */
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
      const stored = result as unknown as {
        title?: unknown;
        description?: unknown;
        notesText?: unknown;
        highlightsText?: unknown;
        articleText?: unknown;
      };
      const title = typeof stored.title === "string" ? stored.title : "";
      const description = typeof stored.description === "string" ? stored.description : "";
      // Title/description wins: notes and highlights only lend a snippet when
      // the visible text did not match the query itself.
      const visibleMatch = mentionsQuery(title, description, trimmed);
      let snippet: string | undefined;
      if (!visibleMatch) {
        const noteSnippet = extractMatchedSnippet(
          typeof stored.notesText === "string" ? stored.notesText : undefined,
          trimmed,
        );
        if (noteSnippet) {
          snippet = `Note: ${noteSnippet}`;
        } else {
          const highlightSnippet = extractMatchedSnippet(
            typeof stored.highlightsText === "string" ? stored.highlightsText : undefined,
            trimmed,
          );
          if (highlightSnippet) snippet = `Highlight: ${highlightSnippet}`;
        }
      }
      if (snippet === undefined && typeof stored.articleText === "string") {
        snippet = extractMatchedSnippet(stored.articleText, trimmed);
      }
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

function mentionsQuery(...args: string[]): boolean {
  const query = args[args.length - 1] ?? "";
  const terms = tokenize(query);
  if (terms.length === 0) return false;
  const fields = args.slice(0, -1).map((value) => value.toLowerCase());
  return terms.some((term) => fields.some((field) => field.includes(term)));
}
