/** Deterministic cover art for resources without a thumbnail; hue comes from the domain only, no network. */
import type { CSSProperties } from "react";
import { httpUrlSchema } from "@fluid-deck/core";

/** Hues spread around the wheel but kept low-chroma: content, not decoration. */
const HUES = [172, 196, 218, 254, 292, 326, 22, 44, 96];

function domainHue(domain: string): number {
  let hash = 0;
  for (let index = 0; index < domain.length; index += 1) {
    hash = (hash * 31 + domain.charCodeAt(index)) % 100000;
  }
  return HUES[hash % HUES.length]!;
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

export function coverStyle(domain: string): CSSProperties {
  const hue = domainHue(domain);
  return {
    backgroundImage: [
      `repeating-linear-gradient(135deg, oklch(1 0 0 / 7%) 0 1px, transparent 1px 9px)`,
      `linear-gradient(155deg, oklch(0.56 0.045 ${hue}) 0%, oklch(0.38 0.035 ${hue}) 100%)`,
    ].join(", "),
    color: `oklch(0.97 0.02 ${hue})`,
  };
}

export function safeImageUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  return httpUrlSchema.safeParse(raw).success ? raw : undefined;
}
