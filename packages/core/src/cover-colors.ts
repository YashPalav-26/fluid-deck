/** Sixteen alternating warm/cool cover swatches plus pure wheel-rotation assignment helpers. */

export const COVER_COOLDOWN_WINDOW = 15;
/** Minimum hue separation between consecutive covers when another swatch is free. */
export const COVER_MIN_HUE_DISTANCE = 50;

/** Shared cover foreground tokens; apps/web renders the subline with the same values. */
export const COVER_FOREGROUND_LIGHTNESS = 0.97;
export const COVER_FOREGROUND_CHROMA = 0.02;
export const COVER_SUBLINE_OPACITY = 0.85;
export const COVER_TEXTURE_ALPHA = 0.07;
export const COVER_TEXTURE_STEP = 9;

export type CoverSwatchTemperature = "warm" | "cool";
export type CoverSwatchFamily =
  "red" | "orange" | "yellow" | "green" | "teal" | "blue" | "purple" | "magenta";

export interface CoverSwatch {
  id: string;
  hue: number;
  lightness: number;
  chroma: number;
  /** Warm/cool temperature label; the wheel alternates strictly. */
  temperature: CoverSwatchTemperature;
  /** Hue family; the palette caps blue and green family counts. */
  family: CoverSwatchFamily;
  wheelIndex: number;
}

/** Ordered wheel: warm and cool alternate, with at most three blue and three green swatches. */
export const COVER_PALETTE = [
  {
    id: "terracotta",
    hue: 32,
    lightness: 0.42,
    chroma: 0.15,
    temperature: "warm",
    family: "orange",
    wheelIndex: 0,
  },
  {
    id: "emerald",
    hue: 158,
    lightness: 0.41,
    chroma: 0.12,
    temperature: "cool",
    family: "green",
    wheelIndex: 1,
  },
  {
    id: "amber",
    hue: 70,
    lightness: 0.43,
    chroma: 0.14,
    temperature: "warm",
    family: "yellow",
    wheelIndex: 2,
  },
  {
    id: "sapphire",
    hue: 232,
    lightness: 0.41,
    chroma: 0.14,
    temperature: "cool",
    family: "blue",
    wheelIndex: 3,
  },
  {
    id: "rose",
    hue: 5,
    lightness: 0.41,
    chroma: 0.15,
    temperature: "warm",
    family: "red",
    wheelIndex: 4,
  },
  {
    id: "teal",
    hue: 185,
    lightness: 0.42,
    chroma: 0.11,
    temperature: "cool",
    family: "teal",
    wheelIndex: 5,
  },
  {
    id: "ochre",
    hue: 88,
    lightness: 0.43,
    chroma: 0.13,
    temperature: "warm",
    family: "yellow",
    wheelIndex: 6,
  },
  {
    id: "violet",
    hue: 288,
    lightness: 0.43,
    chroma: 0.15,
    temperature: "cool",
    family: "purple",
    wheelIndex: 7,
  },
  {
    id: "coral",
    hue: 18,
    lightness: 0.42,
    chroma: 0.15,
    temperature: "warm",
    family: "orange",
    wheelIndex: 8,
  },
  {
    id: "forest",
    hue: 138,
    lightness: 0.41,
    chroma: 0.12,
    temperature: "cool",
    family: "green",
    wheelIndex: 9,
  },
  {
    id: "plum",
    hue: 330,
    lightness: 0.42,
    chroma: 0.14,
    temperature: "warm",
    family: "magenta",
    wheelIndex: 10,
  },
  {
    id: "cyan",
    hue: 205,
    lightness: 0.42,
    chroma: 0.12,
    temperature: "cool",
    family: "blue",
    wheelIndex: 11,
  },
  {
    id: "gold",
    hue: 52,
    lightness: 0.44,
    chroma: 0.13,
    temperature: "warm",
    family: "yellow",
    wheelIndex: 12,
  },
  {
    id: "indigo",
    hue: 262,
    lightness: 0.42,
    chroma: 0.15,
    temperature: "cool",
    family: "blue",
    wheelIndex: 13,
  },
  {
    id: "crimson",
    hue: 348,
    lightness: 0.41,
    chroma: 0.16,
    temperature: "warm",
    family: "red",
    wheelIndex: 14,
  },
  {
    id: "turquoise",
    hue: 172,
    lightness: 0.42,
    chroma: 0.12,
    temperature: "cool",
    family: "green",
    wheelIndex: 15,
  },
] as const satisfies readonly CoverSwatch[];

export type CoverSwatchId = (typeof COVER_PALETTE)[number]["id"];

export const COVER_PALETTE_IDS: readonly CoverSwatchId[] = COVER_PALETTE.map((swatch) => swatch.id);

const PALETTE_ID_SET = new Set<string>(COVER_PALETTE_IDS);
const SWATCH_BY_ID = new Map<string, CoverSwatch>(
  COVER_PALETTE.map((swatch) => [swatch.id, swatch]),
);

export function isValidCoverColor(value: unknown): value is CoverSwatchId {
  return typeof value === "string" && PALETTE_ID_SET.has(value);
}

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a stays synchronous and stable across browsers, so colors never drift. */
function hashKey(key: string): number {
  let hash = FNV_OFFSET;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
}

/** Render-only fallback for rows without a stored color; never used for new-save assignment. */
export function hashKeyToCoverColor(
  key: string,
  paletteIds: readonly string[] = COVER_PALETTE_IDS,
): string {
  const palette = paletteIds.length > 0 ? paletteIds : COVER_PALETTE_IDS;
  return palette[hashKey(typeof key === "string" ? key : "") % palette.length]!;
}

/**
 * Picks the next wheel color with a 15-turn cooldown; identity only seeds the
 * wheel start, so order dependence stays in the recent assignment window.
 */
export function pickNextCoverColor(
  recentSwatchIds: readonly string[],
  paletteIds: readonly string[] = COVER_PALETTE_IDS,
  seed?: string,
): string {
  const palette = [...new Set(paletteIds.filter((id) => typeof id === "string" && id !== ""))];
  if (palette.length === 0) return COVER_PALETTE_IDS[0]!;

  const paletteSet = new Set(palette);
  const validRecent = recentSwatchIds
    .filter((id) => typeof id === "string" && paletteSet.has(id))
    .slice(-COVER_COOLDOWN_WINDOW);
  const cooldown = new Set(validRecent);
  const candidateSet = new Set(palette.filter((id) => !cooldown.has(id)));

  if (candidateSet.size === 0) {
    const start = hashKey(seed ?? "") % palette.length;
    return palette[start]!;
  }

  const lastAssigned = validRecent[validRecent.length - 1];
  const lastIndex = lastAssigned === undefined ? -1 : palette.indexOf(lastAssigned);

  // Skip the two wheel neighbors of the last pick whenever another color is free.
  if (lastIndex >= 0 && candidateSet.size > 1) {
    const previous = palette[(lastIndex - 1 + palette.length) % palette.length]!;
    const next = palette[(lastIndex + 1) % palette.length]!;
    const nonNeighbors = [...candidateSet].filter((id) => id !== previous && id !== next);
    if (nonNeighbors.length > 0) {
      candidateSet.clear();
      for (const id of nonNeighbors) candidateSet.add(id);
    }

    // Also avoid a similar-hue neighbor when another swatch is still free.
    const lastHue = SWATCH_BY_ID.get(palette[lastIndex]!)?.hue;
    if (lastHue !== undefined && candidateSet.size > 1) {
      const separated = [...candidateSet].filter((id) => {
        const hue = SWATCH_BY_ID.get(id)?.hue;
        if (hue === undefined) return true;
        const raw = Math.abs(hue - lastHue);
        return Math.min(raw, 360 - raw) >= COVER_MIN_HUE_DISTANCE;
      });
      if (separated.length > 0) {
        candidateSet.clear();
        for (const id of separated) candidateSet.add(id);
      }
    }
  }

  const startIndex =
    seed !== undefined
      ? hashKey(seed) % palette.length
      : lastIndex >= 0
        ? (lastIndex + 2) % palette.length
        : 0;

  for (let offset = 0; offset < palette.length; offset += 1) {
    const id = palette[(startIndex + offset) % palette.length]!;
    if (candidateSet.has(id)) return id;
  }
  return palette[startIndex]!;
}
