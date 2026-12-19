import { describe, expect, it } from "vitest";
import {
  COVER_MIN_HUE_DISTANCE,
  COVER_FOREGROUND_CHROMA,
  COVER_FOREGROUND_LIGHTNESS,
  COVER_PALETTE,
  COVER_PALETTE_IDS,
  COVER_SUBLINE_OPACITY,
  COVER_TEXTURE_ALPHA,
  hashKeyToCoverColor,
  isValidCoverColor,
  pickNextCoverColor,
} from "./cover-colors.ts";

interface LinearRgb {
  r: number;
  g: number;
  b: number;
}

function oklchToLinearRgb(lightness: number, chroma: number, hue: number): LinearRgb {
  const radians = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(radians);
  const b = chroma * Math.sin(radians);
  const l_ = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = lightness - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = lightness - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  return {
    r: clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

function luminance({ r, g, b }: LinearRgb): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one: number, two: number): number {
  const bright = Math.max(one, two);
  const dark = Math.min(one, two);
  return (bright + 0.05) / (dark + 0.05);
}

function toSrgb(value: number): number {
  return value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
}

function toLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function composite(background: LinearRgb, foreground: LinearRgb, alpha: number): LinearRgb {
  return {
    r: toLinear(alpha * toSrgb(foreground.r) + (1 - alpha) * toSrgb(background.r)),
    g: toLinear(alpha * toSrgb(foreground.g) + (1 - alpha) * toSrgb(background.g)),
    b: toLinear(alpha * toSrgb(foreground.b) + (1 - alpha) * toSrgb(background.b)),
  };
}

describe("COVER_PALETTE", () => {
  it("has sixteen unique swatches alternating warm and cool", () => {
    expect(COVER_PALETTE).toHaveLength(16);
    expect(new Set(COVER_PALETTE.map((swatch) => swatch.id)).size).toBe(16);
    expect(COVER_PALETTE_IDS).toEqual(COVER_PALETTE.map((swatch) => swatch.id));
    COVER_PALETTE.forEach((swatch, index) => {
      expect(swatch.wheelIndex).toBe(index);
      expect(swatch.temperature).toBe(index % 2 === 0 ? "warm" : "cool");
      expect(swatch.chroma).toBeGreaterThanOrEqual(0.11);
    });
  });

  it("caps blue and green families at three swatches each", () => {
    const blue = COVER_PALETTE.filter((swatch) => swatch.family === "blue");
    const green = COVER_PALETTE.filter((swatch) => swatch.family === "green");
    expect(blue.length).toBeLessThanOrEqual(3);
    expect(green.length).toBeLessThanOrEqual(3);
  });

  it("keeps icon, title and subline above 4.5:1 on every textured swatch", () => {
    const white: LinearRgb = { r: 1, g: 1, b: 1 };
    for (const swatch of COVER_PALETTE) {
      const base = oklchToLinearRgb(swatch.lightness, swatch.chroma, swatch.hue);
      const textured = composite(base, white, COVER_TEXTURE_ALPHA);
      const foreground = oklchToLinearRgb(
        COVER_FOREGROUND_LIGHTNESS,
        COVER_FOREGROUND_CHROMA,
        swatch.hue,
      );
      const subline = composite(textured, foreground, COVER_SUBLINE_OPACITY);
      const backgroundLuminance = luminance(textured);
      expect(contrast(luminance(foreground), backgroundLuminance)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(luminance(subline), backgroundLuminance)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("pickNextCoverColor", () => {
  it("never repeats a color within the fifteen-turn cooldown across forty saves", () => {
    const assigned: string[] = [];
    for (let index = 0; index < 40; index += 1) {
      const next = pickNextCoverColor(assigned, COVER_PALETTE_IDS, `org/repo-${index}`);
      expect(assigned.slice(-15)).not.toContain(next);
      assigned.push(next);
    }
    for (let start = 0; start + 16 <= assigned.length; start += 1) {
      expect(new Set(assigned.slice(start, start + 16)).size).toBe(16);
    }
  });

  it("is deterministic, skips the last pick and avoids wheel neighbors when possible", () => {
    const recent = [COVER_PALETTE_IDS[0]!, COVER_PALETTE_IDS[1]!];
    const first = pickNextCoverColor(recent, COVER_PALETTE_IDS, "same-seed");
    expect(pickNextCoverColor(recent, COVER_PALETTE_IDS, "same-seed")).toBe(first);
    expect(first).not.toBe(COVER_PALETTE_IDS[1]);
    expect(first).not.toBe(COVER_PALETTE_IDS[0]);
    expect(first).not.toBe(COVER_PALETTE_IDS[2]);
    expect(first).not.toBe(COVER_PALETTE_IDS[15]);
  });

  it("forces the last free color on turn sixteen", () => {
    let recent: string[] = [];
    for (let turn = 0; turn < 15; turn += 1) {
      recent = [...recent, pickNextCoverColor(recent, COVER_PALETTE_IDS, `seed-${turn}`)];
    }
    const remaining = COVER_PALETTE_IDS.find((id) => !recent.includes(id));
    expect(remaining).toBeDefined();
    expect(pickNextCoverColor(recent, COVER_PALETTE_IDS, "turn-16")).toBe(remaining);
  });

  it("avoids a similar-hue pick when a separated swatch is free", () => {
    const recent = [COVER_PALETTE_IDS[1]!];
    const next = pickNextCoverColor(recent, COVER_PALETTE_IDS, "hue-check");
    const last = COVER_PALETTE.find((swatch) => swatch.id === recent[0])!;
    const picked = COVER_PALETTE.find((swatch) => swatch.id === next)!;
    const raw = Math.abs(picked.hue - last.hue);
    expect(Math.min(raw, 360 - raw)).toBeGreaterThanOrEqual(COVER_MIN_HUE_DISTANCE);
  });

  it("filters unknown ids out of the cooldown window", () => {
    const recent = ["not-a-color", "still-not", COVER_PALETTE_IDS[3]!];
    const next = pickNextCoverColor(recent, COVER_PALETTE_IDS, "seed");
    expect(next).not.toBe(COVER_PALETTE_IDS[3]);
  });
});

describe("hashKeyToCoverColor and validation", () => {
  it("maps a key deterministically to a palette id", () => {
    const first = hashKeyToCoverColor("github.com/org/repo");
    expect(hashKeyToCoverColor("github.com/org/repo")).toBe(first);
    expect(COVER_PALETTE_IDS).toContain(first);
    expect(COVER_PALETTE_IDS).toContain(hashKeyToCoverColor("repo-1"));
  });

  it("accepts only palette ids", () => {
    expect(isValidCoverColor(COVER_PALETTE_IDS[0])).toBe(true);
    expect(isValidCoverColor("unknown")).toBe(false);
    expect(isValidCoverColor(undefined)).toBe(false);
  });
});
