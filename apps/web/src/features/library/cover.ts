/** Deterministic cover art for resources without a thumbnail; hue comes from the repo or domain only, no network. */
import type { CSSProperties } from "react";
import {
  httpUrlSchema,
  isGitHubRepoLike,
  parseGitHubUrl,
  type GitHubUrlInfo,
} from "@fluid-deck/core";

export interface CoverSwatch {
  hue: number;
  lightness: number;
  chroma: number;
}

/**
 * Twelve OKLCH swatches for the dark UI; each top lightness is tuned so the
 * white foreground and 70%-opacity subline clear 4.5:1 on the cover gradient.
 */
export const COVER_PALETTE: readonly CoverSwatch[] = [
  { hue: 164, lightness: 0.39, chroma: 0.12 }, // emerald
  { hue: 190, lightness: 0.39, chroma: 0.12 }, // cyan
  { hue: 214, lightness: 0.395, chroma: 0.13 }, // sapphire
  { hue: 240, lightness: 0.405, chroma: 0.15 }, // cobalt
  { hue: 268, lightness: 0.43, chroma: 0.15 }, // indigo
  { hue: 296, lightness: 0.43, chroma: 0.15 }, // violet
  { hue: 326, lightness: 0.43, chroma: 0.15 }, // plum
  { hue: 352, lightness: 0.42, chroma: 0.15 }, // rose
  { hue: 22, lightness: 0.42, chroma: 0.15 }, // coral
  { hue: 52, lightness: 0.42, chroma: 0.14 }, // amber
  { hue: 86, lightness: 0.42, chroma: 0.13 }, // ochre
  { hue: 128, lightness: 0.4, chroma: 0.13 }, // forest
];

export interface CoverResource {
  url?: string;
  domain: string;
  github?: GitHubUrlInfo | null;
}

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a is synchronous and stable across browsers, so cards never flicker or drift. */
function hashString(value: string): number {
  let hash = FNV_OFFSET;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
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
  const identity = coverIdentity(resource);
  return COVER_PALETTE[hashString(identity) % COVER_PALETTE.length]!;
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

export function coverStyle(source: string | CoverResource): CSSProperties {
  const swatch =
    typeof source === "string" ? pickCoverColor({ domain: source }) : pickCoverColor(source);
  const hue = swatch.hue;
  const bottomLightness = Math.round((swatch.lightness - 0.11) * 1000) / 1000;
  const bottomChroma = Math.round(swatch.chroma * 0.8 * 1000) / 1000;
  return {
    backgroundImage: [
      `repeating-linear-gradient(135deg, oklch(1 0 0 / 7%) 0 1px, transparent 1px 9px)`,
      `linear-gradient(155deg, oklch(${swatch.lightness} ${swatch.chroma} ${hue}) 0%, oklch(${bottomLightness} ${bottomChroma} ${hue}) 100%)`,
    ].join(", "),
    color: `oklch(0.97 0.02 ${hue})`,
  };
}

export function safeImageUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  return httpUrlSchema.safeParse(raw).success ? raw : undefined;
}
