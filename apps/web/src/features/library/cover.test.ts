import { describe, expect, it } from "vitest";
import {
  COVER_FOREGROUND_CHROMA,
  COVER_FOREGROUND_LIGHTNESS,
  COVER_SUBLINE_OPACITY,
  COVER_TEXTURE_ALPHA,
} from "@fluid-deck/core";
import { COVER_PALETTE, brandLabelFor, coverStyle, pickCoverColor, siteNameFor } from "./cover.ts";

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
  it("has sixteen distinct, non-grey swatches", () => {
    expect(COVER_PALETTE).toHaveLength(16);
    expect(new Set(COVER_PALETTE.map((swatch) => swatch.hue)).size).toBe(16);
    expect(new Set(COVER_PALETTE.map((swatch) => swatch.id)).size).toBe(16);
    for (const swatch of COVER_PALETTE) {
      expect(swatch.chroma).toBeGreaterThanOrEqual(0.11);
    }
  });

  it("keeps white and the subline at WCAG AA on every textured swatch", () => {
    const white: LinearRgb = { r: 1, g: 1, b: 1 };
    for (const swatch of COVER_PALETTE) {
      const base = oklchToLinearRgb(swatch.lightness, swatch.chroma, swatch.hue);
      const background = composite(base, white, COVER_TEXTURE_ALPHA);
      const foreground = oklchToLinearRgb(
        COVER_FOREGROUND_LIGHTNESS,
        COVER_FOREGROUND_CHROMA,
        swatch.hue,
      );
      const subline = composite(background, foreground, COVER_SUBLINE_OPACITY);
      const backgroundLuminance = luminance(background);
      expect(contrast(luminance(foreground), backgroundLuminance)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(luminance(subline), backgroundLuminance)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("pickCoverColor", () => {
  const seed = (url: string) => pickCoverColor({ url, domain: "github.com" });

  it("gives the same repo the same swatch for casing, slashes, query and .git", () => {
    const expected = seed("https://github.com/affaan-m/ecc");
    expect(seed("https://github.com/AFFAAN-M/ECC/")).toEqual(expected);
    expect(seed("https://www.github.com/affaan-m/ecc.git?tab=readme#top")).toEqual(expected);
    expect(seed("https://github.com/affaan-m/ECC?x=1")).toEqual(expected);
  });

  it("spreads repos across the full palette and separates different repos", () => {
    expect(seed("https://github.com/affaan-m/ecc")).not.toEqual(
      seed("https://github.com/XiaomiMiMo/MiMo-Code"),
    );
    const hues = new Set(
      Array.from({ length: 128 }, (_, index) => seed(`https://github.com/org/repo-${index}`).hue),
    );
    expect(hues.size).toBe(COVER_PALETTE.length);
  });

  it("gives a skill path its own swatch, not the parent repo swatch", () => {
    const repo = seed("https://github.com/anthropics/skills");
    const skill = seed("https://github.com/anthropics/skills/tree/main/.claude/skills/pdf-tools");
    expect(skill).not.toEqual(repo);
  });

  it("seeds non-GitHub covers by lowercased domain and ignores the URL", () => {
    expect(pickCoverColor({ domain: "Example.COM", url: "https://example.com/a" })).toEqual(
      pickCoverColor({ domain: "example.com", url: "https://other.example/b" }),
    );
  });

  it("uses a valid stored coverColor before the identity hash", () => {
    const stored = pickCoverColor({
      url: "https://github.com/affaan-m/ecc",
      domain: "github.com",
      coverColor: "terracotta",
    });
    expect(stored.id).toBe("terracotta");
    expect(stored.hue).toBe(32);
  });

  it("falls back to the hash for an invalid stored coverColor", () => {
    const expected = seed("https://github.com/affaan-m/ecc");
    expect(
      pickCoverColor({
        url: "https://github.com/affaan-m/ecc",
        domain: "github.com",
        coverColor: "not-a-swatch",
      }),
    ).toEqual(expected);
  });
});

describe("coverStyle", () => {
  it("maps a swatch id to its OKLCH gradient and cover-local subline token", () => {
    const style = coverStyle({
      url: "https://github.com/affaan-m/ecc",
      domain: "github.com",
      coverColor: "terracotta",
    });
    expect(style.backgroundImage).toContain("oklch(0.42 0.15 32)");
    expect(style.backgroundImage).toContain("oklch(1 0 0 / 7%)");
    expect(style.color).toBe("oklch(0.97 0.02 32)");
    expect(style["--cover-subline"]).toBe("oklch(0.97 0.02 32 / 85%)");
  });

  it("keeps a string seed deterministic for collection mosaics", () => {
    expect(coverStyle("Reading-0")).toEqual(coverStyle("Reading-0"));
  });
});

describe("siteNameFor", () => {
  it("uses the page's own words and drops the site suffix", () => {
    expect(siteNameFor("APSIT eLearn – Learn smarter", "elearn.apsit.edu.in")).toBe("APSIT eLearn");
    expect(siteNameFor("Fluid Deck | A calm library", "fluid.example")).toBe("Fluid Deck");
    expect(siteNameFor("Docs · Example", "example.com")).toBe("Docs");
    expect(siteNameFor("A  spaced\tname", "example.com")).toBe("A spaced name");
  });

  it("names the domain when the title says nothing", () => {
    expect(siteNameFor("", "gpt.me")).toBe("GPT.me");
    expect(siteNameFor("   ", "v0.app")).toBe("V0.app");
    expect(siteNameFor("https://gpt.me/", "gpt.me")).toBe("GPT.me");
    expect(siteNameFor("gpt.me", "gpt.me")).toBe("GPT.me");
    expect(siteNameFor("www.figma.com", "www.figma.com")).toBe("Figma.com");
    expect(siteNameFor("api.empero.org/docs", "api.empero.org")).toBe("Empero.org");
    expect(siteNameFor("123", "megaseek.dev")).toBe("Megaseek.dev");
  });
});

describe("brandLabelFor", () => {
  it("shortens the registrable label and keeps acronyms upper-case", () => {
    expect(brandLabelFor("gpt.me")).toBe("GPT");
    expect(brandLabelFor("www.figma.com")).toBe("Figma");
    expect(brandLabelFor("api.empero.org")).toBe("Empero");
    expect(brandLabelFor("freemodel.in")).toBe("Freemodel");
    expect(brandLabelFor("")).toBe("");
  });
});
