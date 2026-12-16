/** Canonicalizes http(s) URLs; interior path casing is preserved and no host aliasing is done. */

export class UrlNormalizationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "UrlNormalizationError";
  }
}

/** Hosts whose fragment is part of the URL identity (hash-routed SPAs); empty by default. */
export const HASH_ROUTE_EXCEPTION_HOSTS: readonly string[] = [];

const TRACKING_PARAM_PATTERNS: readonly RegExp[] = [
  /^utm_/i,
  /^fbclid$/i,
  /^gclid$/i,
  /^msclkid$/i,
  /^mc_/i,
  /^igshid$/i,
  /^yclid$/i,
];

function isTrackingParam(name: string): boolean {
  return TRACKING_PARAM_PATTERNS.some((pattern) => pattern.test(name));
}

function stripWww(hostname: string): string {
  return hostname.startsWith("www.") ? hostname.slice(4) : hostname;
}

function isHashRouteHost(hostname: string, exceptions: readonly string[]): boolean {
  const host = stripWww(hostname.toLowerCase());
  return exceptions.some((entry) => {
    const allowed = stripWww(entry.toLowerCase());
    return host === allowed || host.endsWith(`.${allowed}`);
  });
}

export interface CanonicalizeOptions {
  hashRouteExceptionHosts?: readonly string[];
}

export function canonicalizeUrl(raw: string, options: CanonicalizeOptions = {}): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch (error) {
    throw new UrlNormalizationError(`Not an absolute URL: ${raw}`, { cause: error });
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UrlNormalizationError(`Unsupported URL scheme: ${url.protocol}`);
  }

  if (url.hostname === "") {
    throw new UrlNormalizationError(`URL has no host: ${raw}`);
  }

  url.hostname = stripWww(url.hostname);
  // Default ports are dropped by the URL parser on serialization.

  const exceptions = options.hashRouteExceptionHosts ?? HASH_ROUTE_EXCEPTION_HOSTS;
  if (!isHashRouteHost(url.hostname, exceptions)) {
    url.hash = "";
  }

  const kept = [...url.searchParams.entries()].filter(([name]) => !isTrackingParam(name));
  const sorted = new URLSearchParams();
  for (const [name, value] of kept.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    sorted.append(name, value);
  }
  url.search = sorted.toString();

  // `URL` already serializes the root path as `/` and preserves interior path casing.
  return url.toString();
}

export function extractDomain(canonicalUrl: string): string {
  try {
    return stripWww(new URL(canonicalUrl).hostname.toLowerCase());
  } catch (error) {
    throw new UrlNormalizationError(`Not an absolute URL: ${canonicalUrl}`, { cause: error });
  }
}
