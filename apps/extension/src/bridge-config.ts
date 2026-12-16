/** Exact bridge origin allowlist; never wildcard or parent-domain matching. */
export const APP_ORIGINS = ["http://127.0.0.1:5199", "http://localhost:5199"] as const;

export const APP_URL_PATTERNS: string[] = APP_ORIGINS.map((origin) => `${origin}/*`);

export const CUSTOM_ORIGIN_STORAGE_KEY = "fluid-deck:app-origin";

/** Normalizes a user-entered URL to an https origin, dropping path, query and fragment. */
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

export function urlPatternsFor(origins: readonly string[]): string[] {
  return origins.map((origin) => `${origin}/*`);
}

/** Allowed origins: dev origins plus optional custom one, deduplicated. */
export function resolveAppOrigins(custom: string | null | undefined): string[] {
  const origins: string[] = [...APP_ORIGINS];
  const normalized = normalizeAppOrigin(custom);
  if (normalized !== null && !origins.includes(normalized)) origins.push(normalized);
  return origins;
}

export function isAllowedAppUrl(origins: readonly string[], url: string): boolean {
  try {
    return origins.includes(new URL(url).origin);
  } catch {
    return false;
  }
}
