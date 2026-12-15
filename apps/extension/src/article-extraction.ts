/**
 * Stage 1 — Readability extraction for the active-tab capture script.
 *
 * Runs in the content script (the only place with a live DOM). Readability is
 * given a copy of the document so the page itself is never mutated. Output is
 * bounded and stripped of executable markup before it leaves the page; the web
 * app still sanitizes with DOMPurify before rendering.
 */
import { Readability } from "@mozilla/readability";
import { MAX_ARTICLE_LENGTH } from "@fluid-deck/core";

export interface ExtractedArticle {
  articleText: string;
  articleHtml: string;
  byline?: string;
  siteName?: string;
  wordCount: number;
}

/** Shorter extractions are usually navigation chrome, not an article. */
export const MIN_ARTICLE_CHARS = 200;

const FORBIDDEN_TAGS = "script,style,iframe,object,embed,form,link,meta,noscript,template";
const URL_ATTRS = new Set(["href", "src", "xlink:href", "action", "formaction"]);

function stripUnsafeMarkup(html: string, document: Document): string {
  const host = document.createElement("div");
  host.innerHTML = html;
  for (const element of host.querySelectorAll(FORBIDDEN_TAGS)) element.remove();
  for (const element of host.querySelectorAll("*")) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on") || name === "style" || name === "srcdoc") {
        element.removeAttribute(attribute.name);
        continue;
      }
      if (URL_ATTRS.has(name) && /^\s*javascript:/i.test(attribute.value)) {
        element.removeAttribute(attribute.name);
      }
    }
  }
  return host.innerHTML;
}

function countWords(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length;
}

/**
 * Extracts clean article text/HTML. Returns null for non-article pages
 * (dashboards, media players, very short pages) instead of throwing.
 */
export function extractReadableArticle(document: Document): ExtractedArticle | null {
  try {
    const clone = document.cloneNode(true) as Document;
    const parsed = new Readability(clone, { charThreshold: MIN_ARTICLE_CHARS }).parse();
    if (!parsed) return null;

    const text = (parsed.textContent ?? "").replace(/\s+/g, " ").trim();
    if (text.length < MIN_ARTICLE_CHARS) return null;

    const html = stripUnsafeMarkup(parsed.content ?? "", document).trim();
    const articleText = text.slice(0, MAX_ARTICLE_LENGTH);
    const articleHtml = html.slice(0, MAX_ARTICLE_LENGTH);
    const byline = parsed.byline?.trim();
    const siteName = parsed.siteName?.trim();

    return {
      articleText,
      articleHtml,
      ...(byline ? { byline: byline.slice(0, 200) } : {}),
      ...(siteName ? { siteName: siteName.slice(0, 200) } : {}),
      wordCount: countWords(articleText),
    };
  } catch {
    // Malformed DOM or Readability refusal: the bookmark still lands without
    // reader metadata.
    return null;
  }
}
