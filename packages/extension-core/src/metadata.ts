/**
 * EXT-002 — metadata extraction (M1).
 *
 * Precedence is the approved fallback chain in SYSTEM_ARCHITECTURE §7:
 * Open Graph → Twitter Card → `<title>`/meta description/canonical/favicon →
 * URL-derived title. First hit wins per field; steps that miss fall through.
 * Step 4 (first `<img>`) is thumbnail work and belongs to EXT-003.
 *
 * Two acquire paths, one extractor:
 * - `readMetadata(document)` for the live page (content script / offscreen document).
 * - `extractMetadata(url)` for captures with no live DOM, with timeout, size and
 *   content-type guards. Every failure degrades to `fallbackMetadata`, never throws.
 *
 * Everything here treats the page as untrusted text: no script execution, no HTML
 * injection, http(s)-only URLs, size-capped fields.
 */
import {
  MAX_EXTRACTION_NOTES,
  MAX_TEXT_LENGTH,
  canonicalizeUrl,
  httpUrlSchema,
  type ExtractionStatus,
} from "@fluid-deck/core";

/** Fields EXT-002 can produce; `type` stays unset (rule-based detection is M3, CORE-side). */
export interface CaptureMetadata {
  title: string;
  description?: string;
  /** Display-only; the frozen R-2 draft has no site-name field. */
  siteName?: string;
  /** Canonicalized absolute http(s) URL, advisory (`canonicalUrlHint`). */
  canonicalUrl?: string;
  faviconUrl?: string;
  /** og:image / twitter:image; consumed as `thumbnailUrl` (EXT-003 owns fetching it). */
  imageUrl?: string;
  status: ExtractionStatus;
  /** Machine-readable degradation steps — never page content. */
  notes: string[];
  /** Optional reader metadata extracted from a readable article page. */
  articleText?: string;
  articleHtml?: string;
  byline?: string;
  wordCount?: number;
  /** Opt-in single-file HTML snapshot (capped by the shared archive budget). */
  archiveHtml?: string;
  /** Why the snapshot was skipped, e.g. `size_cap_exceeded`. */
  archiveTruncatedReason?: string;
  /** `og:type`, when the page declared one. Feeds type detection (M3). */
  ogType?: string;
  /** `twitter:card`, when the page declared one. Feeds type detection (M3). */
  twitterCard?: string;
}

export const EXTRACTION_TIMEOUT_MS = 5_000;
export const EXTRACTION_MAX_BYTES = 512 * 1024;

/** Longest excerpt taken from page copy when no meta description exists. */
export const MAX_DESCRIPTION_LENGTH = 240;
/** Copy is bounded before whitespace collapsing, so a huge SPA stays cheap. */
const MAX_COPY_SCAN_LENGTH = 4_000;
/** Shorter text is usually chrome (cookie bars, captions), not the page's summary. */
const MIN_PARAGRAPH_LENGTH = 40;
/** A hydrated SPA can set its title after `document_idle`; poll briefly for it. */
export const METADATA_HYDRATION_WAIT_MS = 1_000;
export const METADATA_HYDRATION_POLL_MS = 100;

export interface ExtractMetadataOptions {
  fetchImpl?: typeof fetch;
  parseHtml?: (html: string) => Document | null;
  timeoutMs?: number;
  maxBytes?: number;
}

/** Collapses whitespace, drops control characters, caps at the shared text limit. */
function clean(value: string | null | undefined): string | undefined {
  const text = value
    ?.replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text ? text.slice(0, MAX_TEXT_LENGTH) : undefined;
}

function resolveUrl(raw: string | undefined, base: string): string | undefined {
  if (!raw) return undefined;
  try {
    const absolute = new URL(raw.trim(), base).href;
    return httpUrlSchema.safeParse(absolute).success ? absolute : undefined;
  } catch {
    return undefined;
  }
}

function hostOf(rawUrl: string): string | undefined {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "") || undefined;
  } catch {
    return undefined;
  }
}

/** Step 5: domain + path slug, so a title always exists. */
function deriveTitle(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.replace(/^www\./, "");
    let slug: string | undefined;
    try {
      slug = decodeURIComponent(url.pathname).split("/").filter(Boolean).pop();
    } catch {
      slug = url.pathname.split("/").filter(Boolean).pop();
    }
    const words = clean(slug?.replace(/[-_]+/g, " "));
    return words ? `${host} — ${words}` : host || rawUrl.trim().slice(0, MAX_TEXT_LENGTH);
  } catch {
    return rawUrl.trim().slice(0, MAX_TEXT_LENGTH);
  }
}

function collectMeta(document: Document): Map<string, string> {
  const found = new Map<string, string>();
  for (const element of document.querySelectorAll("meta")) {
    const key = (element.getAttribute("property") ?? element.getAttribute("name") ?? "")
      .trim()
      .toLowerCase();
    const content = element.getAttribute("content");
    if (key && content && !found.has(key)) found.set(key, content);
  }
  return found;
}

function collectLinks(document: Document): {
  canonical?: string;
  /** `rel="icon"` / `rel="shortcut icon"`, then Apple touch icons, in DOM order. */
  icons: string[];
} {
  const links: { canonical?: string; icons: string[] } = { icons: [] };
  const touchIcons: string[] = [];
  for (const element of document.querySelectorAll("link")) {
    const href = element.getAttribute("href");
    if (!href) continue;
    const rels = (element.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
    if (links.canonical === undefined && rels.includes("canonical")) links.canonical = href;
    if (rels.includes("icon")) {
      links.icons.push(href);
    } else if (rels.includes("apple-touch-icon") || rels.includes("apple-touch-icon-precomposed")) {
      touchIcons.push(href);
    }
  }
  links.icons.push(...touchIcons);
  return links;
}

/** A page with no declared icon still has the conventional root favicon. */
function defaultFavicon(pageUrl: string): string | undefined {
  try {
    const candidate = new URL("/favicon.ico", pageUrl).href;
    return httpUrlSchema.safeParse(candidate).success ? candidate : undefined;
  } catch {
    return undefined;
  }
}

function firstHeading(document: Document): string | undefined {
  for (const selector of ["h1", "main h2", "article h2"]) {
    for (const element of document.querySelectorAll(selector)) {
      const text = clean(element.textContent);
      if (text) return text;
    }
  }
  return undefined;
}

/**
 * True when a document title carries no information — empty, the URL itself,
 * or the URL-derived form ("example.com — page"). SPAs often leave one of these
 * in place while the real title hydrates, so it must not win over `<h1>`.
 */
function isUrlLikeTitle(title: string, pageUrl: string): boolean {
  const value = title.trim().toLowerCase();
  if (value === "") return true;
  if (/^https?:\/\//.test(value)) return true;
  try {
    const url = new URL(pageUrl);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "") return false;
    if (value === host || value === url.host.toLowerCase()) return true;
    const firstToken = value.split(/[\s|—–-]+/)[0] ?? "";
    return firstToken === host;
  } catch {
    return false;
  }
}

/** First meaningful paragraph, then `<main>`/`<article>` copy as a last resort. */
function pageDescription(document: Document): string | undefined {
  for (const selector of ["main p", "article p", '[role="main"] p', "p"]) {
    for (const element of document.querySelectorAll(selector)) {
      const text = clean(element.textContent?.slice(0, MAX_COPY_SCAN_LENGTH));
      if (text && text.length >= MIN_PARAGRAPH_LENGTH) {
        return text.slice(0, MAX_DESCRIPTION_LENGTH);
      }
    }
  }
  for (const selector of ["main", "article", '[role="main"]']) {
    const element = document.querySelector(selector);
    const text = clean(element?.textContent?.slice(0, MAX_COPY_SCAN_LENGTH));
    if (text && text.length >= MIN_PARAGRAPH_LENGTH) {
      return text.slice(0, MAX_DESCRIPTION_LENGTH);
    }
  }
  return undefined;
}

/** Pure DOM extraction — the approved mechanism (no network, no parsing library). */
export function readMetadata(document: Document, pageUrl: string): CaptureMetadata {
  const metas = collectMeta(document);
  const links = collectLinks(document);

  const pick = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = clean(metas.get(key));
      if (value) return value;
    }
    return undefined;
  };

  // A URL-ish <title> ("api.empero.org — models") is a placeholder, not a name.
  const pageTitle = clean(document.title);
  const usablePageTitle =
    pageTitle !== undefined && !isUrlLikeTitle(pageTitle, pageUrl) ? pageTitle : undefined;
  const ogTitle = pick("og:title");
  const twitterTitle = pick("twitter:title");
  const heading = firstHeading(document);
  const title = ogTitle ?? twitterTitle ?? usablePageTitle ?? heading ?? deriveTitle(pageUrl);
  const titleFromUrl = title === deriveTitle(pageUrl);

  const description =
    pick("og:description", "twitter:description", "description") ?? pageDescription(document);
  const imageUrl =
    resolveUrl(pick("og:image", "og:image:url"), pageUrl) ??
    resolveUrl(pick("twitter:image", "twitter:image:src"), pageUrl);
  const siteName = pick("og:site_name") ?? hostOf(pageUrl);
  const ogType = pick("og:type");
  const twitterCard = pick("twitter:card");

  const rawCanonical = resolveUrl(pick("og:url"), pageUrl) ?? resolveUrl(links.canonical, pageUrl);
  // A page without a declared canonical is its own identity (canonicalized at enqueue).
  let canonicalUrl: string | undefined;
  try {
    canonicalUrl = canonicalizeUrl(rawCanonical ?? pageUrl);
  } catch {
    canonicalUrl = rawCanonical;
  }

  const declaredIcons = links.icons
    .map((href) => resolveUrl(href, pageUrl))
    .filter((href): href is string => href !== undefined);
  const faviconUrl =
    declaredIcons[0] ?? (links.icons.length === 0 ? defaultFavicon(pageUrl) : undefined);

  const notes: string[] = [];
  if (titleFromUrl) notes.push("title:url-derived");

  return {
    title,
    description,
    siteName,
    canonicalUrl,
    faviconUrl,
    imageUrl,
    ...(ogType === undefined ? {} : { ogType }),
    ...(twitterCard === undefined ? {} : { twitterCard }),
    status: !titleFromUrl && description && imageUrl ? "complete" : "partial",
    notes: notes.slice(0, MAX_EXTRACTION_NOTES),
  };
}

export interface ReadMetadataOptions {
  /** How long to wait for an SPA to hydrate a real title. */
  waitMs?: number;
  /** Poll interval while waiting. */
  pollMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Live-DOM read with a brief hydration wait. SPAs such as chatgpt.com render
 * their `<title>`/Open Graph tags after `document_idle`, so a single immediate
 * read can capture the URL-derived placeholder. Poll until the title becomes
 * informative, or the (default one second) budget expires.
 */
export async function readMetadataWhenReady(
  document: Document,
  pageUrl: string,
  options: ReadMetadataOptions = {},
): Promise<CaptureMetadata> {
  const waitMs = Math.max(0, options.waitMs ?? METADATA_HYDRATION_WAIT_MS);
  const pollMs = Math.max(1, options.pollMs ?? METADATA_HYDRATION_POLL_MS);
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let metadata = readMetadata(document, pageUrl);
  if (!metadata.notes.includes("title:url-derived")) return metadata;

  const deadline = now() + waitMs;
  while (now() < deadline) {
    await sleep(Math.min(pollMs, Math.max(1, deadline - now())));
    metadata = readMetadata(document, pageUrl);
    if (!metadata.notes.includes("title:url-derived")) return metadata;
  }
  return metadata;
}

/** Predictable payload when there is no page to read: URL-derived title only. */
export function fallbackMetadata(pageUrl: string): CaptureMetadata {
  return {
    title: deriveTitle(pageUrl),
    siteName: hostOf(pageUrl),
    status: "failed",
    notes: [],
  };
}

function parseHtmlDocument(html: string): Document | null {
  if (typeof DOMParser === "undefined") return null;
  try {
    return new DOMParser().parseFromString(html, "text/html");
  } catch {
    return null;
  }
}

function isHtmlContentType(contentType: string | null): boolean {
  return contentType !== null && /^(text\/html|application\/xhtml\+xml)\b/i.test(contentType);
}

/**
 * Reads at most `maxBytes` and returns `null` as soon as the limit is crossed,
 * so oversized content never reaches the parser. Stream errors reject.
 */
async function readBoundedText(response: Response, maxBytes: number): Promise<string | null> {
  const body = response.body;
  if (!body) {
    const text = await response.text();
    return new TextEncoder().encode(text).byteLength > maxBytes ? null : text;
  }

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

/** Fetch + parse one HTML document and extract its metadata. Never throws. */
export async function extractMetadata(
  pageUrl: string,
  options: ExtractMetadataOptions = {},
): Promise<CaptureMetadata> {
  const {
    fetchImpl = fetch,
    parseHtml = parseHtmlDocument,
    timeoutMs = EXTRACTION_TIMEOUT_MS,
    maxBytes = EXTRACTION_MAX_BYTES,
  } = options;

  const fail = (note: string): CaptureMetadata => ({
    ...fallbackMetadata(pageUrl),
    status: "failed",
    notes: [note],
  });

  if (!httpUrlSchema.safeParse(pageUrl).success) return fail("url:invalid");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(pageUrl, {
      method: "GET",
      redirect: "follow",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
      headers: { accept: "text/html,application/xhtml+xml" },
    });
    if (!response.ok) return fail(`fetch:http-${response.status}`);
    if (!isHtmlContentType(response.headers.get("content-type"))) {
      return fail("fetch:content-type");
    }
    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) return fail("fetch:too-large");

    const body = await readBoundedText(response, maxBytes);
    if (body === null) return fail("fetch:too-large");
    if (!body.trim()) return fail("fetch:empty");

    const document = parseHtml(body);
    if (!document) return fail("parse:failed");

    // Redirected responses resolve relative metadata against the final URL.
    try {
      return readMetadata(document, response.url || pageUrl);
    } catch {
      return fail("extract:failed");
    }
  } catch {
    return fail(controller.signal.aborted ? "fetch:timeout" : "fetch:error");
  } finally {
    clearTimeout(timer);
  }
}
