/**
 * M3 — rule-based resource type detection.
 *
 * Pure and deterministic: no DOM, no network, no clock. Every rule is a string
 * match on the URL or on metadata the extension already extracted, and the
 * first match wins. The returned `reason` is machine-readable so a caller can
 * record why a type was chosen and a test can assert it.
 *
 * Priority is deliberate: URL shape is the strongest signal because it needs
 * nothing but the URL (the manual add dialog has no page to read), and a known
 * host beats a generic `og:type` — a GitHub repo with `og:type: website` is
 * still a GitHub repo.
 */
import type { ResourceType } from "./constants.ts";

export interface TypeSignals {
  /** The page URL. Required: every rule starts from it. */
  url: string;
  /** `og:type`, when the page declared one. */
  ogType?: string;
  /** `twitter:card`, when the page declared one. */
  twitterCard?: string;
  /** `og:site_name`, when the page declared one. */
  siteName?: string;
  /** True when Readability extracted readable prose from the page. */
  hasArticleText?: boolean;
  /** Response content type, when known (e.g. `application/pdf`). */
  contentType?: string;
}

export interface TypeDetectionResult {
  type: ResourceType;
  /** Machine-readable rule id, e.g. `url:github` or `fallback:other`. */
  reason: string;
}

const GITHUB_HOSTS = ["github.com", "gist.github.com"];
const PACKAGE_REGISTRY_HOSTS = ["npmjs.com", "npm.im", "pypi.org"];
const VIDEO_HOSTS = ["youtube.com", "youtu.be", "vimeo.com"];
const DESIGN_HOSTS = ["figma.com", "dribbble.com", "behance.net", "codepen.io"];

/** Hostname is `host` or a subdomain of it. */
function hostMatches(hostname: string, host: string): boolean {
  return hostname === host || hostname.endsWith(`.${host}`);
}

function anyHost(hostname: string, hosts: readonly string[]): boolean {
  return hosts.some((host) => hostMatches(hostname, host));
}

function parseUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** Pathname contains one of the given segments, e.g. `/docs/`. */
function pathHas(pathname: string, segments: readonly string[]): boolean {
  const lower = pathname.toLowerCase();
  return segments.some((segment) => lower.includes(segment));
}

function lower(value: string | undefined): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/**
 * Classifies a resource from its URL and optional page metadata.
 * Never throws: an unparseable URL simply falls through to `other`.
 */
export function detectResourceType(signals: TypeSignals): TypeDetectionResult {
  const parsed = parseUrl(signals.url);
  const hostname = parsed?.hostname.toLowerCase() ?? "";
  const pathname = parsed?.pathname ?? "";

  // 1. URL shape — strongest, works without a DOM or a fetch.
  if (hostname !== "") {
    if (anyHost(hostname, GITHUB_HOSTS)) return { type: "github", reason: "url:github" };
    if (anyHost(hostname, PACKAGE_REGISTRY_HOSTS)) {
      return { type: "npm", reason: "url:package-registry" };
    }
    if (pathname.toLowerCase().endsWith(".pdf")) return { type: "pdf", reason: "url:pdf" };
    if (anyHost(hostname, VIDEO_HOSTS)) return { type: "video", reason: "url:video" };
    if (anyHost(hostname, DESIGN_HOSTS)) return { type: "design", reason: "url:design" };

    // `docs.*` host, or a documentation/API path on any host.
    if (hostname.startsWith("docs.") || pathHas(pathname, ["/docs/", "/api/", "/reference/"])) {
      return { type: "tool", reason: "url:docs-api" };
    }

    // A Substack publication, or a blog/post path on any host.
    if (
      hostname.endsWith(".substack.com") ||
      pathHas(pathname, ["/blog/", "/posts/", "/articles/"])
    ) {
      return { type: "article", reason: "url:article-path" };
    }
  }

  // A declared PDF content type is as strong as a `.pdf` path.
  if (signals.contentType?.toLowerCase().includes("application/pdf") === true) {
    return { type: "pdf", reason: "url:pdf" };
  }

  // 2. Page metadata and reader signals (extension capture path).
  const ogType = lower(signals.ogType);
  if (ogType.startsWith("article") || ogType.startsWith("blog")) {
    return { type: "article", reason: "meta:og-type" };
  }
  if (ogType.startsWith("video") || lower(signals.twitterCard) === "player") {
    return { type: "video", reason: "meta:video" };
  }
  if (lower(signals.siteName).includes("github")) {
    return { type: "github", reason: "meta:site-name" };
  }
  if (signals.hasArticleText === true) {
    return { type: "article", reason: "reader:article-text" };
  }

  // 3. Fallback. `og:type: website` is intentionally ignored: it is the default
  // most sites ship and carries no information, so it falls through cleanly.
  return { type: "other", reason: "fallback:other" };
}
