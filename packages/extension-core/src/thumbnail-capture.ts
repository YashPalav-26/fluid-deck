/** Pure thumbnail geometry and encoder budget; fill 640×400 and crop from the top to match object-cover object-top. */
import {
  THUMBNAIL_HEIGHT,
  THUMBNAIL_MAX_CHARS,
  THUMBNAIL_WIDTH,
  isThumbnailDataUrl,
  sanitizeThumbnail,
} from "@fluid-deck/core";

export {
  THUMBNAIL_HEIGHT,
  THUMBNAIL_MAX_CHARS,
  THUMBNAIL_WIDTH,
  isThumbnailDataUrl,
  sanitizeThumbnail,
};

/** Tried in order until the encoded string fits the budget. */
export const THUMBNAIL_QUALITY_LADDER = [0.85, 0.72, 0.62, 0.52, 0.44] as const;
/** WebP first; JPEG is the fallback for encoders that refuse WebP. */
export const THUMBNAIL_ENCODINGS = ["image/webp", "image/jpeg"] as const;

export interface CropBox {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/** Top-anchored 640×400 crop; null for unusable dimensions so callers fall back. */
export function cropBox(sourceWidth: number, sourceHeight: number): CropBox | null {
  if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight)) return null;
  if (sourceWidth < 1 || sourceHeight < 1) return null;

  const scale = Math.max(THUMBNAIL_WIDTH / sourceWidth, THUMBNAIL_HEIGHT / sourceHeight);
  const width = Math.min(sourceWidth, THUMBNAIL_WIDTH / scale);
  const height = Math.min(sourceHeight, THUMBNAIL_HEIGHT / scale);

  const sw = Math.max(1, Math.round(width));
  const sh = Math.max(1, Math.round(height));
  const maxSx = Math.max(0, sourceWidth - sw);
  const sx = Math.min(Math.max(0, Math.round((sourceWidth - sw) / 2)), maxSx);

  return { sx, sy: 0, sw, sh };
}

export function outputGeometry(): { width: number; height: number } {
  return { width: THUMBNAIL_WIDTH, height: THUMBNAIL_HEIGHT };
}

export function qualityAt(index: number): number | undefined {
  return THUMBNAIL_QUALITY_LADDER[index];
}
