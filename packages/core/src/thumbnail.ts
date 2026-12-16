/** Viewport captures are base64 WebP/JPEG data URLs, capped on the encoded string to stay inside the bridge envelope. */
export const THUMBNAIL_WIDTH = 640;
export const THUMBNAIL_HEIGHT = 400;
export const THUMBNAIL_MAX_CHARS = 45_000;

/** Only raster encoders we produce; SVG in a data URL would be markup, not a picture. */
export const THUMBNAIL_PREFIXES = ["data:image/webp;base64,", "data:image/jpeg;base64,"] as const;

const BASE64_PAYLOAD = /^[A-Za-z0-9+/]+={0,2}$/;

export function isThumbnailDataUrl(value: string): boolean {
  if (value.length > THUMBNAIL_MAX_CHARS) return false;
  const prefix = THUMBNAIL_PREFIXES.find((candidate) => value.startsWith(candidate));
  if (prefix === undefined) return false;
  const payload = value.slice(prefix.length);
  return payload.length > 0 && BASE64_PAYLOAD.test(payload);
}

export function sanitizeThumbnail(value: unknown): string | undefined {
  return typeof value === "string" && isThumbnailDataUrl(value) ? value : undefined;
}
