/** Deterministic cover art for resources without a thumbnail; stored coverColor wins, otherwise the identity hashes to a swatch. */
import type { CSSProperties } from "react";
import {
  COVER_FOREGROUND_CHROMA,
  COVER_FOREGROUND_LIGHTNESS,
  COVER_PALETTE,
  COVER_PALETTE_IDS,
  COVER_SUBLINE_OPACITY,
  COVER_TEXTURE_ALPHA,
  COVER_TEXTURE_STEP,
  hashKeyToCoverColor,
  httpUrlSchema,
  isGitHubRepoLike,
  isValidCoverColor,
  parseGitHubUrl,
  type CoverSwatch,
  type GitHubUrlInfo,
} from "@fluid-deck/core";

export type { CoverSwatch } from "@fluid-deck/core";
export { COVER_PALETTE } from "@fluid-deck/core";

export interface CoverResource {
  url?: string;
  domain: string;
  github?: GitHubUrlInfo | null;
  coverColor?: string;
}

const SWATCHES_BY_ID = new Map<string, CoverSwatch>(
  COVER_PALETTE.map((swatch) => [swatch.id, swatch]),
);

function swatchById(id: string): CoverSwatch {
  return SWATCHES_BY_ID.get(id) ?? COVER_PALETTE[0];
}

function coverIdentity(resource: CoverResource): string {
  const github = resource.github ?? (resource.url ? parseGitHubUrl(resource.url) : null);
  if (isGitHubRepoLike(github)) {
    const repo = `${github.owner}/${github.repo}`.toLowerCase();
    if (github.kind === "skill" && github.targetName) {
      return `${repo}/${github.targetName}`.toLowerCase();
    }
    return repo;
  }
  return resource.domain.trim().toLowerCase();
}

export function pickCoverColor(resource: CoverResource): CoverSwatch {
  if (isValidCoverColor(resource.coverColor)) return swatchById(resource.coverColor);
  return swatchById(hashKeyToCoverColor(coverIdentity(resource), COVER_PALETTE_IDS));
}

/** First letter of the registrable label (www.figma.com -> F), for compact frames. */
export function monogramFor(domain: string): string {
  const label = domain.replace(/^www\./, "").split(".")[0] ?? "";
  return (label.charAt(0) || "?").toUpperCase();
}

/** Drops subdomains so the fallback names the brand (api.empero.org -> empero.org). */
function registrableLabels(domain: string): string[] {
  const cleaned = domain
    .trim()
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^www\./, "");
  if (cleaned === "") return [];
  const labels = cleaned.split(".").filter((label) => label !== "");
  return labels.length > 2 ? labels.slice(-2) : labels;
}

/** Short brand label: four characters or fewer are upper-cased, longer words get a capital. */
export function brandLabelFor(domain: string): string {
  const [brand = ""] = registrableLabels(domain);
  if (brand === "") return "";
  return brand.length <= 4 ? brand.toUpperCase() : brand.charAt(0).toUpperCase() + brand.slice(1);
}

/** Site names as they read on the page: ` - `, ` – `, ` — `, ` | `, ` · `. */
const TITLE_SEPARATORS = [" – ", " — ", " | ", " · ", " - "];

/** The page's own words, cut at the site suffix a browser title usually carries. */
function cleanTitle(title: string): string {
  const collapsed = title.replace(/\s+/g, " ").trim();
  if (collapsed === "") return "";
  const cut = TITLE_SEPARATORS.map((separator) => collapsed.indexOf(separator))
    .filter((index) => index >= 2)
    .sort((a, b) => a - b)[0];
  return cut === undefined ? collapsed : collapsed.slice(0, cut).trim();
}

function isUrlLike(value: string, domain: string): boolean {
  const lower = value.toLowerCase();
  const host = domain
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  if (/^https?:\/\//.test(lower) || /^www\./.test(lower)) return true;
  if (host === "") return false;
  return lower === host || lower === domain.trim().toLowerCase() || lower.startsWith(`${host}/`);
}

/** Cover title prefers the page title; a missing, URL-like or host-only title falls back to the domain word. */
export function siteNameFor(title: string, domain: string): string {
  const labels = registrableLabels(domain);
  const fallback = [brandLabelFor(domain), ...labels.slice(1)]
    .filter((label) => label !== "")
    .join(".");

  const candidate = cleanTitle(title);
  // A name needs letters; digits alone (`123`) name nothing.
  if (candidate.length < 2 || !/[a-z]/i.test(candidate)) return fallback;
  return isUrlLike(candidate, domain) ? fallback : candidate;
}

export interface CoverStyle extends CSSProperties {
  "--cover-subline": string;
}

export function coverStyle(source: string | CoverResource): CoverStyle {
  const swatch =
    typeof source === "string"
      ? swatchById(hashKeyToCoverColor(source, COVER_PALETTE_IDS))
      : pickCoverColor(source);
  const hue = swatch.hue;
  const bottomLightness = Math.round((swatch.lightness - 0.11) * 1000) / 1000;
  const bottomChroma = Math.round(swatch.chroma * 0.8 * 1000) / 1000;
  const textureAlpha = Math.round(COVER_TEXTURE_ALPHA * 100);
  const sublineAlpha = Math.round(COVER_SUBLINE_OPACITY * 100);
  return {
    backgroundImage: [
      `repeating-linear-gradient(135deg, oklch(1 0 0 / ${textureAlpha}%) 0 1px, transparent 1px ${COVER_TEXTURE_STEP}px)`,
      `linear-gradient(155deg, oklch(${swatch.lightness} ${swatch.chroma} ${hue}) 0%, oklch(${bottomLightness} ${bottomChroma} ${hue}) 100%)`,
    ].join(", "),
    color: `oklch(${COVER_FOREGROUND_LIGHTNESS} ${COVER_FOREGROUND_CHROMA} ${hue})`,
    "--cover-subline": `oklch(${COVER_FOREGROUND_LIGHTNESS} ${COVER_FOREGROUND_CHROMA} ${hue} / ${sublineAlpha}%)`,
  };
}

export function safeImageUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  return httpUrlSchema.safeParse(raw).success ? raw : undefined;
}
