/** Share Target intake: normalizes share-sheet params into a canonical URL and saves through the same repository path as the extension bridge. */
import {
  canonicalizeUrl,
  detectResourceType,
  httpUrlSchema,
  isGitHubRepoLike,
  parseGitHubUrl,
  suggestGitHubTitle,
  type Resource,
} from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { createResourceWithMembers, restoreResource } from "../repositories/resources.ts";

export interface SharedPayload {
  url: string;
  title: string;
  description: string;
}

export interface RawShareParams {
  title?: string | null;
  text?: string | null;
  url?: string | null;
}

/** First `http(s)://` token inside a blob of text, if any. */
const EMBEDDED_URL = /https?:\/\/[^\s<>"']+/i;

function clean(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function validHttpUrl(candidate: string): string | null {
  const trimmed = candidate.trim();
  if (trimmed === "") return null;
  return httpUrlSchema.safeParse(trimmed).success ? trimmed : null;
}

/** Never throws; returns null when no usable http(s) URL is present. */
export function parseSharedPayload(params: RawShareParams): SharedPayload | null {
  const rawUrl = clean(params.url);
  const text = clean(params.text);
  const title = clean(params.title);

  let candidate = validHttpUrl(rawUrl);

  // Android frequently sends `text: "Page title https://example.com/a"` with an
  // empty `url`; the link is inside the text. Strip trailing punctuation that
  // prose tends to carry.
  if (candidate === null && text !== "") {
    const match = EMBEDDED_URL.exec(text);
    if (match) {
      candidate = validHttpUrl(match[0].replace(/[).,;:!?]+$/, ""));
    }
  }

  if (candidate === null) return null;

  let canonical: string;
  try {
    canonical = canonicalizeUrl(candidate);
  } catch {
    return null;
  }

  // The note is the shared text with the URL removed; if nothing is left it is
  // not a note, it is just the link again.
  const remainder = text.replace(EMBEDDED_URL, " ").replace(/\s+/g, " ").trim();
  const description = remainder !== "" && remainder !== candidate ? remainder : "";
  const githubInfo = parseGitHubUrl(canonical);
  const githubTitle = isGitHubRepoLike(githubInfo) ? suggestGitHubTitle(githubInfo) : "";

  return {
    url: canonical,
    title:
      title !== ""
        ? title
        : remainder !== ""
          ? remainder
          : githubTitle !== ""
            ? githubTitle
            : canonical,
    description,
  };
}

export interface ShareSaveResult {
  outcome: "created" | "duplicate";
  resource: Resource;
}

/** Existing canonical URL is a duplicate, not an error; a trashed row is restored. */
export async function saveSharedResource(
  database: FluidDeckDatabase,
  payload: SharedPayload,
): Promise<ShareSaveResult> {
  const detection = detectResourceType({ url: payload.url });
  const typeNote =
    detection.reason === "fallback:other"
      ? "type:fallback:other"
      : `type:detected:${detection.type}`;
  const result = await createResourceWithMembers(database, {
    url: payload.url,
    title: payload.title,
    description: payload.description,
    type: detection.type,
    source: "share",
    extractionNotes: [typeNote],
  });

  if (result.duplicate) {
    if (result.resource.deletedAt !== null) {
      const restored = await restoreResource(database, result.resource.id);
      return { outcome: "duplicate", resource: restored };
    }
    return { outcome: "duplicate", resource: result.resource };
  }

  return { outcome: "created", resource: result.resource };
}

/** True for /share or any URL with share=1 (manual fallback). */
export function isShareLanding(pathname: string, search: string): boolean {
  if (pathname === "/share" || pathname.endsWith("/share")) return true;
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return params.get("share") === "1";
}
