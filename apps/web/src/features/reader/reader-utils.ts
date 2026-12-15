/**
 * Reader View helpers (Stage 1 — Features #2 & #3).
 *
 * All article HTML is sanitized through DOMPurify before it reaches the DOM.
 * Highlight rendering works on text nodes only, so stored markup can never be
 * rewritten by a highlight.
 */
import DOMPurify from "dompurify";
import type { ArticleHighlight } from "@fluid-deck/core";

export const READER_SANITIZE_CONFIG = {
  ALLOWED_TAGS: [
    "p",
    "br",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "blockquote",
    "pre",
    "code",
    "ul",
    "ol",
    "li",
    "a",
    "strong",
    "em",
    "b",
    "i",
    "u",
    "s",
    "del",
    "hr",
    "figure",
    "figcaption",
    "img",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "span",
    "div",
    "section",
    "article",
    "sup",
    "sub",
  ],
  ALLOWED_ATTR: ["href", "src", "alt", "title", "target", "rel"],
  FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "svg", "math"],
  FORBID_ATTR: ["style", "srcset", "srcdoc"],
  ALLOW_DATA_ATTR: false,
};

export function sanitizeArticleHtml(html: string): string {
  if (typeof html !== "string" || html === "") return "";
  return DOMPurify.sanitize(html, READER_SANITIZE_CONFIG);
}

/**
 * Sanitizes a full archived HTML document before it is handed to a `srcDoc`
 * iframe with an empty sandbox. It keeps document structure, inline styles and
 * images for offline readability, while removing active content and forms.
 */
export const ARCHIVE_SANITIZE_CONFIG = {
  WHOLE_DOCUMENT: true,
  FORBID_TAGS: [
    "script",
    "noscript",
    "iframe",
    "frame",
    "frameset",
    "object",
    "embed",
    "applet",
    "form",
    "input",
    "button",
    "select",
    "textarea",
    "base",
    "meta",
    "link",
    "template",
    "svg",
    "math",
  ],
  FORBID_ATTR: ["srcdoc", "srcset", "formaction", "action"],
  ALLOW_DATA_ATTR: false,
};

export function sanitizeArchiveSnapshot(html: string): string {
  if (typeof html !== "string" || html === "") return "";
  return DOMPurify.sanitize(html, ARCHIVE_SANITIZE_CONFIG);
}

const WORDS_PER_MINUTE = 200;

export function readingTimeMinutes(wordCount: number, text = ""): number {
  const words = wordCount > 0 ? wordCount : text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
}

export function splitParagraphs(text: string): string[] {
  return text
    .split(/\n{2,}|\r\n\r\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter((paragraph) => paragraph.length > 0);
}

export function normalizeSelectionText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

const MARK_SELECTOR = "mark[data-highlight-id]";

function unwrapHighlights(root: HTMLElement): void {
  for (const mark of Array.from(root.querySelectorAll(MARK_SELECTOR))) {
    const parent = mark.parentNode;
    if (!parent) continue;
    parent.replaceChild(document.createTextNode(mark.textContent ?? ""), mark);
  }
  root.normalize();
}

function collectTextNodes(root: Node, output: Text[]): void {
  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === 3) {
      output.push(child as Text);
    } else if (child.nodeType === 1 && !(child as Element).matches(MARK_SELECTOR)) {
      collectTextNodes(child, output);
    }
  }
}

function wrapFirstOccurrence(root: HTMLElement, highlight: ArticleHighlight): boolean {
  const needle = normalizeSelectionText(highlight.text);
  if (needle === "") return false;
  const nodes: Text[] = [];
  collectTextNodes(root, nodes);
  for (const text of nodes) {
    const index = text.data.indexOf(needle);
    if (index === -1) continue;
    const parent = text.parentNode;
    if (!parent) return false;
    const before = text.data.slice(0, index);
    const match = text.data.slice(index, index + needle.length);
    const after = text.data.slice(index + needle.length);
    const fragment = document.createDocumentFragment();
    if (before !== "") fragment.appendChild(document.createTextNode(before));
    const mark = document.createElement("mark");
    mark.dataset.highlightId = highlight.id;
    if (highlight.note) mark.title = highlight.note;
    mark.textContent = match;
    fragment.appendChild(mark);
    if (after !== "") fragment.appendChild(document.createTextNode(after));
    parent.replaceChild(fragment, text);
    return true;
  }
  return false;
}

/** Wraps each stored highlight in a `<mark>` inside the rendered content. */
export function applyHighlightMarks(
  root: HTMLElement,
  highlights: readonly ArticleHighlight[],
): void {
  unwrapHighlights(root);
  if (highlights.length === 0) return;
  const sorted = [...highlights].sort((a, b) => b.text.length - a.text.length);
  for (const highlight of sorted) wrapFirstOccurrence(root, highlight);
}
