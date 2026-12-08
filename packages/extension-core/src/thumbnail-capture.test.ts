/**
 * EXT-008 — thumbnail geometry, the encoder ladder and the data-URL gate.
 * Pure math only: no canvas, no browser, no image services.
 */
import { describe, expect, it } from "vitest";
import {
  THUMBNAIL_HEIGHT,
  THUMBNAIL_MAX_CHARS,
  THUMBNAIL_QUALITY_LADDER,
  THUMBNAIL_WIDTH,
  cropBox,
  isThumbnailDataUrl,
  outputGeometry,
  qualityAt,
  sanitizeThumbnail,
} from "./thumbnail-capture.ts";

const VALID = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";

function ratio(box: { sw: number; sh: number }): number {
  return box.sw / box.sh;
}

describe("cropBox", () => {
  it("crops a tall source from the top without letterboxing", () => {
    const box = cropBox(1000, 3000);
    expect(box).not.toBeNull();
    expect(box).toMatchObject({ sy: 0 });
    expect(ratio(box!)).toBeCloseTo(THUMBNAIL_WIDTH / THUMBNAIL_HEIGHT, 1);
    // Full height is cropped to the frame, and the crop starts at y = 0.
    // A tall page keeps its full width and loses the bottom of the viewport.
    expect(box!.sh).toBeLessThan(3000);
    expect(box!.sw).toBe(1000);
    expect(box!.sx).toBe(0);
  });

  it("crops a wide source horizontally and keeps the top edge", () => {
    const box = cropBox(3000, 1000);
    expect(box).toMatchObject({ sy: 0, sh: 1000 });
    expect(ratio(box!)).toBeCloseTo(THUMBNAIL_WIDTH / THUMBNAIL_HEIGHT, 2);
    expect(box!.sx).toBeGreaterThan(0);
    expect(box!.sw).toBeLessThan(3000);
  });

  it("takes the full width of a square source and crops the bottom", () => {
    const box = cropBox(800, 800);
    expect(box).toMatchObject({ sx: 0, sy: 0, sw: 800 });
    expect(ratio(box!)).toBeCloseTo(THUMBNAIL_WIDTH / THUMBNAIL_HEIGHT, 2);
    expect(box!.sh).toBeLessThan(800);
  });

  it("never returns a box that would stretch or upscale the source", () => {
    for (const [width, height] of [
      [640, 400],
      [1280, 720],
      [375, 812],
      [3840, 2160],
      [1, 5000],
      [5000, 1],
    ]) {
      const box = cropBox(width!, height!);
      expect(box).not.toBeNull();
      expect(box!.sw).toBeLessThanOrEqual(width!);
      expect(box!.sh).toBeLessThanOrEqual(height!);
      expect(box!.sx + box!.sw).toBeLessThanOrEqual(width!);
      expect(box!.sy + box!.sh).toBeLessThanOrEqual(height!);
    }
  });

  it("returns null for unusable dimensions instead of throwing", () => {
    for (const [width, height] of [
      [0, 0],
      [-10, 20],
      [Number.NaN, 100],
      [100, Number.POSITIVE_INFINITY],
    ]) {
      expect(cropBox(width!, height!)).toBeNull();
    }
  });

  it("always targets exactly 640×400", () => {
    expect(outputGeometry()).toEqual({ width: 640, height: 400 });
    expect([THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT]).toEqual([640, 400]);
  });
});

describe("quality ladder", () => {
  it("steps down monotonically and terminates", () => {
    const qualities = THUMBNAIL_QUALITY_LADDER;
    expect(qualities.length).toBeGreaterThan(1);
    for (let index = 1; index < qualities.length; index += 1) {
      expect(qualities[index]!).toBeLessThan(qualities[index - 1]!);
      expect(qualities[index]!).toBeGreaterThan(0);
    }
    // Walking past the last step returns undefined: the caller gives up rather
    // than looping forever on an image that will not fit.
    expect(qualityAt(qualities.length)).toBeUndefined();
    expect(qualityAt(qualities.length + 100)).toBeUndefined();
    expect(qualityAt(0)).toBe(qualities[0]);
  });
});

describe("thumbnail data URL gate", () => {
  it("accepts a bounded base64 WebP or JPEG", () => {
    expect(isThumbnailDataUrl(VALID)).toBe(true);
    expect(isThumbnailDataUrl("data:image/jpeg;base64,/9j/4AAQSkZJRg==")).toBe(true);
  });

  it("rejects other schemes, other payloads and oversized strings", () => {
    for (const value of [
      "",
      "data:image/svg+xml;base64,PHN2Zy8+",
      "data:text/html;base64,PGI+",
      "https://cdn.example.com/og.jpg",
      "data:image/webp;base64,",
      "data:image/webp;base64,has spaces",
      `data:image/webp;base64,${"A".repeat(THUMBNAIL_MAX_CHARS)}`,
    ]) {
      expect(isThumbnailDataUrl(value), value.slice(0, 40)).toBe(false);
    }
  });

  it("sanitizes unknown values to undefined instead of throwing", () => {
    expect(sanitizeThumbnail(VALID)).toBe(VALID);
    expect(sanitizeThumbnail(undefined)).toBeUndefined();
    expect(sanitizeThumbnail(null)).toBeUndefined();
    expect(sanitizeThumbnail(42)).toBeUndefined();
    expect(sanitizeThumbnail({ thumbnail: VALID })).toBeUndefined();
    expect(sanitizeThumbnail("javascript:alert(1)")).toBeUndefined();
  });
});
