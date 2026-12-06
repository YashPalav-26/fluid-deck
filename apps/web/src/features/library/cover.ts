/**
 * Cover art for resources without a thumbnail.
 *
 * The fallback must be deterministic — the same domain always gets the same
 * cover — so a grid of unillustrated links still reads as a library rather
 * than a wall of identical grey boxes. Hue is derived from the domain string
 * only; nothing here touches the network.
 */
import type { CSSProperties } from "react";
import { httpUrlSchema } from "@fluid-deck/core";

/** Hues spread around the wheel but kept low-chroma: content, not decoration. */
const HUES = [172, 196, 218, 254, 292, 326, 22, 44, 96];

export function domainHue(domain: string): number {
  let hash = 0;
  for (let index = 0; index < domain.length; index += 1) {
    hash = (hash * 31 + domain.charCodeAt(index)) % 100000;
  }
  return HUES[hash % HUES.length]!;
}

/** First letter of the registrable label: `www.figma.com` -> `F`. */
export function monogramFor(domain: string): string {
  const label = domain.replace(/^www\./, "").split(".")[0] ?? "";
  return (label.charAt(0) || "?").toUpperCase();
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

/** Thumbnails and favicons are only ever absolute http(s) URLs. */
export function safeImageUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  return httpUrlSchema.safeParse(raw).success ? raw : undefined;
}
