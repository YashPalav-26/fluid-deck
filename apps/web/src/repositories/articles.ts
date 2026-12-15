/**
 * Reader article + highlight repository (Stage 1 — Features #2 & #3).
 *
 * `resourceArticles` is a separate 1:1 store keyed by `resourceId`, so the main
 * resources grid never reads article bodies. Highlights live beside the article
 * and are preserved when new article text arrives.
 */
import {
  articleHighlightSchema,
  MAX_ARTICLE_LENGTH,
  MAX_NAME_LENGTH,
  resourceArticleSchema,
  type ArticleHighlight,
  type ResourceArticle,
} from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { parseOrThrow, parsePersisted } from "./errors.ts";

export interface ArticleContentInput {
  articleText?: string;
  articleHtml?: string;
  byline?: string;
  siteName?: string;
  wordCount?: number;
}

export interface ArticleHighlightInput {
  text: string;
  note?: string;
}

export function countArticleWords(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length;
}

function cap(value: string): string {
  return value.length > MAX_ARTICLE_LENGTH ? value.slice(0, MAX_ARTICLE_LENGTH) : value;
}

function cleanShort(value: string | undefined): string {
  return typeof value === "string" ? value.trim().slice(0, MAX_NAME_LENGTH) : "";
}

export async function getResourceArticle(
  database: FluidDeckDatabase,
  resourceId: string,
): Promise<ResourceArticle | null> {
  const raw = await database.resourceArticles.get(resourceId);
  if (!raw) return null;
  return parsePersisted(resourceArticleSchema, raw, "resourceArticles", resourceId);
}

/**
 * Creates or updates the article row. Missing content fields keep their stored
 * value, and existing highlights are always preserved unless passed explicitly.
 */
export async function saveResourceArticle(
  database: FluidDeckDatabase,
  resourceId: string,
  input: ArticleContentInput,
  options: { replaceContent?: boolean } = {},
): Promise<ResourceArticle> {
  return database.transaction("rw", database.resourceArticles, async () => {
    const existingRaw = await database.resourceArticles.get(resourceId);
    const existing = existingRaw
      ? parsePersisted(resourceArticleSchema, existingRaw, "resourceArticles", resourceId)
      : null;
    const fallback = options.replaceContent === true ? "" : (existing?.articleText ?? "");
    const text = cap(input.articleText ?? fallback);
    const htmlFallback = options.replaceContent === true ? "" : (existing?.articleHtml ?? "");
    const html = cap(input.articleHtml ?? htmlFallback);
    const byline = cleanShort(input.byline ?? existing?.byline);
    const siteName = cleanShort(input.siteName ?? existing?.siteName);
    const wordCount =
      input.wordCount !== undefined
        ? Math.max(0, Math.floor(input.wordCount))
        : input.articleText !== undefined
          ? countArticleWords(text)
          : (existing?.wordCount ?? countArticleWords(text));
    const row = parseOrThrow(
      resourceArticleSchema,
      {
        resourceId,
        articleText: text,
        articleHtml: html,
        byline,
        siteName,
        wordCount,
        highlights: existing?.highlights ?? [],
        updatedAt: Date.now(),
      },
      "resource article",
    );
    await database.resourceArticles.put(row);
    return row;
  });
}

export async function addArticleHighlight(
  database: FluidDeckDatabase,
  resourceId: string,
  input: ArticleHighlightInput,
): Promise<ResourceArticle> {
  const highlight = parseOrThrow(
    articleHighlightSchema,
    {
      id: crypto.randomUUID(),
      text: cap(input.text.trim()),
      ...(input.note !== undefined && input.note.trim() !== ""
        ? { note: input.note.trim().slice(0, MAX_NAME_LENGTH) }
        : {}),
      createdAt: Date.now(),
    },
    "highlight",
  );
  return database.transaction("rw", database.resourceArticles, async () => {
    const existingRaw = await database.resourceArticles.get(resourceId);
    const existing = existingRaw
      ? parsePersisted(resourceArticleSchema, existingRaw, "resourceArticles", resourceId)
      : null;
    const now = Date.now();
    const row = parseOrThrow(
      resourceArticleSchema,
      {
        resourceId,
        articleText: existing?.articleText ?? "",
        articleHtml: existing?.articleHtml ?? "",
        byline: existing?.byline ?? "",
        siteName: existing?.siteName ?? "",
        wordCount: existing?.wordCount ?? 0,
        highlights: [...(existing?.highlights ?? []), highlight],
        updatedAt: now,
      },
      "resource article",
    );
    await database.resourceArticles.put(row);
    return row;
  });
}

export async function deleteArticleHighlight(
  database: FluidDeckDatabase,
  resourceId: string,
  highlightId: string,
): Promise<ResourceArticle | null> {
  return database.transaction("rw", database.resourceArticles, async () => {
    const existingRaw = await database.resourceArticles.get(resourceId);
    if (!existingRaw) return null;
    const existing = parsePersisted(
      resourceArticleSchema,
      existingRaw,
      "resourceArticles",
      resourceId,
    );
    if (!existing) return null;
    const highlights = existing.highlights.filter((item) => item.id !== highlightId);
    if (highlights.length === existing.highlights.length) return existing;
    const row = parseOrThrow(
      resourceArticleSchema,
      { ...existing, highlights, updatedAt: Date.now() },
      "resource article",
    );
    await database.resourceArticles.put(row);
    return row;
  });
}

export async function deleteResourceArticle(
  database: FluidDeckDatabase,
  resourceId: string,
): Promise<void> {
  await database.resourceArticles.delete(resourceId);
}

export type { ArticleHighlight };
