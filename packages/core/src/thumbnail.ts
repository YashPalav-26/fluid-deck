/**
 * CORE-003 — captured page thumbnails.
 *
 * A capture thumbnail is the page viewport, cropped to the card's 16:10 frame
 * and encoded as a base64 WebP (JPEG when the encoder refuses WebP). It is
 * stored as one string data URL: the resource/inbox schema already carries
 * string image fields, and a string survives Dexie, the JSON bridge and React
 * rendering without a second conversion step.
 *
 * The budget is measured on the encoded string, not on the decoded bytes: the
 * bridge envelope is capped at 64 KiB (`MAX_ENVELOPE_BYTES`) for the whole
 * payload, and base64 costs ~4/3 of the binary size. 45,000 characters leaves
 * room for the rest of the draft while still allowing ~33 KB of WebP, which is
 * plenty for 640×400.
 *
 * One validation function, used by the Zod schema, the extension encoder and the
 * web inbox, so the three cannot drift apart.
 */

export const THUMBNAIL_WIDTH = 640;
export const THUMBNAIL_HEIGHT = 400;
/** Encoded data-URL characters allowed per thumbnail. */
export const THUMBNAIL_MAX_CHARS = 45_000;

/** Only raster encoders we produce; SVG in a data URL would be markup, not a picture. */
export const THUMBNAIL_PREFIXES = ["data:image/webp;base64,", "data:image/jpeg;base64,"] as const;

const BASE64_PAYLOAD = /^[A-Za-z0-9+/]+={0,2}$/;

/** True for a bounded, non-empty base64 WebP/JPEG data URL. */
export function isThumbnailDataUrl(value: string): boolean {
  if (value.length > THUMBNAIL_MAX_CHARS) return false;
  const prefix = THUMBNAIL_PREFIXES.find((candidate) => value.startsWith(candidate));
  if (prefix === undefined) return false;
  const payload = value.slice(prefix.length);
  return payload.length > 0 && BASE64_PAYLOAD.test(payload);
}

/** Boundary helper: anything that is not a usable thumbnail becomes `undefined`. */
export function sanitizeThumbnail(value: unknown): string | undefined {
  return typeof value === "string" && isThumbnailDataUrl(value) ? value : undefined;
}
