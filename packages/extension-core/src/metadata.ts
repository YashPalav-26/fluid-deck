/**
 * Metadata extraction: Open Graph → Twitter Card → title/canonical/favicon → URL slug; degrades to fallbackMetadata, never throws.
 */
import {
  MAX_EXTRACTION_NOTES,
  MAX_TEXT_LENGTH,
  canonicalizeUrl,
  cleanGitHubDescription,
  cleanGitHubPageTitle,
  httpUrlSchema,
  isGitHubRepoLike,
  parseGitHubUrl,
  suggestGitHubTitle,
  type ExtractionStatus,
  type GitHubUrlInfo,
} from "@fluid-deck/core";

export interface CaptureMetadata {
  title: string;
  description?: string;
  /** Display-only; the bridge draft has no site-name field. */
  siteName?: string;
  canonicalUrl?: string;
  faviconUrl?: string;
  /** og:image / twitter:image, consumed as `thumbnailUrl`. */
  imageUrl?: string;
  status: ExtractionStatus;
  /** Machine-readable degradation steps — never page content. */
  notes: string[];
  articleText?: string;
  articleHtml?: string;
  byline?: string;
  wordCount?: number;
  ogType?: string;
  twitterCard?: string;
}

export const EXTRACTION_TIMEOUT_MS = 5_000;
export const EXTRACTION_MAX_BYTES = 512 * 1024;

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

/** True when a title is empty or just the URL, so a hydrated SPA title can win over it. */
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

function textFromFirst(document: Document, selectors: readonly string[]): string | undefined {
  for (const selector of selectors) {
    let elements: NodeListOf<Element>;
    try {
      elements = document.querySelectorAll(selector);
    } catch {
      continue;
    }
    for (const element of elements) {
      const text = clean(element.textContent?.slice(0, MAX_COPY_SCAN_LENGTH));
      if (text) return text;
    }
  }
  return undefined;
}

function repeatsRepoName(text: string, info: GitHubUrlInfo): boolean {
  const value = text.trim().toLowerCase();
  return value === info.fullName.toLowerCase() || value === info.repo.toLowerCase();
}

function readGitHubAbout(document: Document): string | undefined {
  return textFromFirst(document, [
    'p[itemprop="description"]',
    '[data-testid="repo-about"] p',
    'section[aria-label="About"] p',
  ]);
}

function readGitHubReadmeParagraph(document: Document): string | undefined {
  for (const selector of [
    "article.markdown-body p",
    '[data-testid="readme"] p',
    ".markdown-body p",
  ]) {
    let elements: NodeListOf<Element>;
    try {
      elements = document.querySelectorAll(selector);
    } catch {
      continue;
    }
    for (const element of elements) {
      const text = clean(element.textContent?.slice(0, MAX_COPY_SCAN_LENGTH));
      if (!text || text.length < MIN_PARAGRAPH_LENGTH || text.length > MAX_DESCRIPTION_LENGTH * 2) {
        continue;
      }
      // Badge rows are images with a few words, not a summary paragraph.
      if (element.querySelector("img") !== null && text.length < 120) continue;
      return text.slice(0, MAX_DESCRIPTION_LENGTH);
    }
  }
  return undefined;
}

function readGitHubTopics(document: Document): string[] {
  const topics: string[] = [];
  const seen = new Set<string>();
  let elements: NodeListOf<Element>;
  try {
    elements = document.querySelectorAll('[data-octo-click="topic_click"], a.topic-tag');
  } catch {
    return topics;
  }
  for (const element of elements) {
    const text = clean(element.textContent)?.replace(/^#\s*/, "");
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    topics.push(text);
    if (topics.length >= 12) break;
  }
  return topics;
}

const DESCRIPTION_SEPARATORS = [
  " - ",
  " – ",
  " — ",
  " | ",
  " · ",
  ": ",
  ":",
  " -",
  " –",
  " —",
  " |",
  " ·",
];

function descriptionCollides(description: string, title: string): boolean {
  const value = description.trim().toLowerCase();
  const titleValue = title.trim().toLowerCase();
  if (value === "" || titleValue === "") return false;
  if (value === titleValue) return true;
  return DESCRIPTION_SEPARATORS.some((separator) => value.startsWith(`${titleValue}${separator}`));
}

function pickGitHubDescription(
  title: string,
  candidates: readonly (string | undefined)[],
): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const text = clean(candidate);
    if (!text || descriptionCollides(text, title)) continue;
    return text.slice(0, MAX_DESCRIPTION_LENGTH);
  }
  return undefined;
}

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

  const githubInfo = parseGitHubUrl(pageUrl);
  const github = isGitHubRepoLike(githubInfo) ? githubInfo : null;
  let title: string;
  let description: string | undefined;
  let imageUrl: string | undefined;
  let titleFromUrl: boolean;
  let githubHasDescription = false;

  if (github) {
    // Repo pages ignore og:image banners and use repo text instead of page boilerplate.
    const metaDescription = cleanGitHubDescription(
      pick("og:description", "twitter:description", "description") ?? "",
    );
    const rawPageTitle = pick("og:title") ?? clean(document.title) ?? "";
    const pageTitle = cleanGitHubPageTitle(rawPageTitle, github);
    const headingText = textFromFirst(document, [
      "article.markdown-body h1",
      '[data-testid="readme"] h1',
      "article h1",
      "main h1",
    ]);
    const heading = headingText && !repeatsRepoName(headingText, github) ? headingText : undefined;
    const about = readGitHubAbout(document);
    const readmeParagraph = readGitHubReadmeParagraph(document);
    const topics = readGitHubTopics(document);

    title = suggestGitHubTitle(github, {
      description: metaDescription || about || "",
      pageTitle,
      heading,
      topics,
    });
    const topicsText = topics.length > 0 ? topics.join(" · ") : undefined;
    const context =
      metaDescription !== "" && metaDescription.toLowerCase() !== title.toLowerCase()
        ? metaDescription
        : about;
    description =
      pickGitHubDescription(title, [readmeParagraph, topicsText, context, github.fullName]) ?? "";
    githubHasDescription = description !== "";
    imageUrl = undefined;
    titleFromUrl = false;
  } else {
    // A URL-ish <title> ("api.empero.org — models") is a placeholder, not a name.
    const pageTitle = clean(document.title);
    const usablePageTitle =
      pageTitle !== undefined && !isUrlLikeTitle(pageTitle, pageUrl) ? pageTitle : undefined;
    const ogTitle = pick("og:title");
    const twitterTitle = pick("twitter:title");
    const heading = firstHeading(document);
    title = ogTitle ?? twitterTitle ?? usablePageTitle ?? heading ?? deriveTitle(pageUrl);
    titleFromUrl = title === deriveTitle(pageUrl);

    description =
      pick("og:description", "twitter:description", "description") ?? pageDescription(document);
    imageUrl =
      resolveUrl(pick("og:image", "og:image:url"), pageUrl) ??
      resolveUrl(pick("twitter:image", "twitter:image:src"), pageUrl);
  }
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
    status: github
      ? githubHasDescription
        ? "complete"
        : "partial"
      : !titleFromUrl && description && imageUrl
        ? "complete"
        : "partial",
    notes: notes.slice(0, MAX_EXTRACTION_NOTES),
  };
}

export interface ReadMetadataOptions {
  waitMs?: number;
  pollMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** Poll briefly for a hydrated title on SPAs before falling back. */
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

export function fallbackMetadata(pageUrl: string): CaptureMetadata {
  const githubInfo = parseGitHubUrl(pageUrl);
  if (isGitHubRepoLike(githubInfo)) {
    return {
      title: suggestGitHubTitle(githubInfo),
      siteName: hostOf(pageUrl),
      status: "failed",
      notes: [],
    };
  }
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

/** Reads at most maxBytes bounds; stream errors reject. */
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
