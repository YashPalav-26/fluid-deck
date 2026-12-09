/**
 * EXT-009 — deterministic domain cover for surfaces without a thumbnail.
 *
 * Mirrors `apps/web/src/features/library/cover.ts`: same hue table, same hash,
 * same mosaic. A domain therefore looks identical in the library and in the
 * popup, and the fallback never depends on the network.
 *
 * The web app owns the original; this copy lives in the shared extension
 * package because the extension does not depend on `apps/web`. Keep the two
 * in step — a divergence shows up as the same domain wearing two colours.
 */

/** Hues spread around the wheel but kept low-chroma: content, not decoration. */
const HUES = [172, 196, 218, 254, 292, 326, 22, 44, 96];

function domainHue(domain: string): number {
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

/** The gradient the library paints for a resource without a thumbnail. */
export function domainCoverStyle(domain: string): { backgroundImage: string; color: string } {
  const hue = domainHue(domain);
  return {
    backgroundImage: [
      `repeating-linear-gradient(135deg, oklch(1 0 0 / 7%) 0 1px, transparent 1px 9px)`,
      `linear-gradient(155deg, oklch(0.56 0.045 ${hue}) 0%, oklch(0.38 0.035 ${hue}) 100%)`,
    ].join(", "),
    color: `oklch(0.97 0.02 ${hue})`,
  };
}
