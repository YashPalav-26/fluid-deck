/**
 * EXT-004 — exact bridge origin allowlist.
 *
 * The two development origins are always allowed and are baked into the
 * manifest's content-script `matches`. A deployed PWA is opt-in: the user
 * stores one https origin in `browser.storage.local` and grants the matching
 * host permission, and the background injects the relay into that tab itself.
 *
 * Never a wildcard, never a parent-domain match: an origin is compared as an
 * exact string.
 */
export const APP_ORIGINS = ["http://127.0.0.1:5199", "http://localhost:5199"] as const;

/** Content-script/`tabs.query` patterns derived from the same list. */
export const APP_URL_PATTERNS: string[] = APP_ORIGINS.map((origin) => `${origin}/*`);

/** Where the user's optional deployed-PWA origin is stored. */
export const CUSTOM_ORIGIN_STORAGE_KEY = "fluid-deck:app-origin";

/**
 * Normalises a user-entered Fluid Deck URL to an `https:` origin, or `null`
 * when it is not usable. Only the origin is kept: a path, query or fragment
 * would make the allowlist broader than one site.
 */
export function normalizeAppOrigin(input: string | null | undefined): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (trimmed === "") return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "") return null;
  if (url.hostname === "") return null;
  return url.origin;
}

/** `origin/*` patterns for a list of origins. */
export function urlPatternsFor(origins: readonly string[]): string[] {
  return origins.map((origin) => `${origin}/*`);
}

/**
 * Every origin the bridge may talk to: the two dev origins plus the optional
 * custom one, deduplicated. An invalid custom value is ignored rather than
 * widening the allowlist.
 */
export function resolveAppOrigins(custom: string | null | undefined): string[] {
  const origins: string[] = [...APP_ORIGINS];
  const normalized = normalizeAppOrigin(custom);
  if (normalized !== null && !origins.includes(normalized)) origins.push(normalized);
  return origins;
}

/** True when `url` is on one of the allowed origins (exact origin match). */
export function isAllowedAppUrl(origins: readonly string[], url: string): boolean {
  try {
    return origins.includes(new URL(url).origin);
  } catch {
    return false;
  }
}
