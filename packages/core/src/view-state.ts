/** Transient filter/sort state lives in the URL; there is no ViewState store. */
import { z } from "zod";
import { MAX_DOMAIN_LENGTH, RESOURCE_SOURCES, RESOURCE_TYPES } from "./constants.ts";
import { uuidSchema } from "./schemas.ts";

export const VIEW_SORT_OPTIONS = [
  "newest",
  "oldest",
  "title-asc",
  "title-desc",
  "most-tagged",
  "recently-opened",
  /** Search-result ranking; browse falls back to newest. */
  "relevance",
] as const;
export type ViewSort = (typeof VIEW_SORT_OPTIONS)[number];

export const DATE_RANGE_PRESETS = ["week", "month", "year"] as const;
export type DateRangePreset = (typeof DATE_RANGE_PRESETS)[number];

/** `custom:<startEpochMs>:<endEpochMs>` */
export const customDateRangeSchema = z
  .string()
  .regex(/^custom:\d+:\d+$/, { message: "Expected custom:<start>:<end>" });

export const dateRangeSchema = z.union([z.enum(DATE_RANGE_PRESETS), customDateRangeSchema]);
export type DateRange = z.infer<typeof dateRangeSchema>;

export const viewStateSchema = z.object({
  q: z.string().max(500).default(""),
  type: z.enum(RESOURCE_TYPES).optional(),
  collection: uuidSchema.optional(),
  tags: z.array(z.string().trim().min(1).max(200)).default([]),
  date: dateRangeSchema.optional(),
  source: z.enum(RESOURCE_SOURCES).optional(),
  /** Optional so older URLs still parse. */
  domain: z.string().trim().min(1).max(MAX_DOMAIN_LENGTH).toLowerCase().optional(),
  unorganized: z.boolean().default(false),
  hasCode: z.boolean().default(false),
  hasImage: z.boolean().default(false),
  sort: z.enum(VIEW_SORT_OPTIONS).default("newest"),
});

export type ViewState = z.infer<typeof viewStateSchema>;

export const EMPTY_VIEW_STATE: ViewState = viewStateSchema.parse({});

function readEnum<T extends string>(params: URLSearchParams, key: string, values: readonly T[]) {
  const raw = params.get(key);
  return raw !== null && (values as readonly string[]).includes(raw) ? (raw as T) : undefined;
}

/** Omits defaults so equivalent views produce identical URLs. */
export function encodeViewState(state: ViewState): string {
  const params = new URLSearchParams();
  if (state.q) params.set("q", state.q);
  if (state.type) params.set("type", state.type);
  if (state.collection) params.set("collection", state.collection);
  if (state.tags.length > 0) params.set("tags", state.tags.join(","));
  if (state.date) params.set("date", state.date);
  if (state.source) params.set("source", state.source);
  if (state.domain) params.set("domain", state.domain);
  if (state.unorganized) params.set("unorganized", "true");
  if (state.hasCode) params.set("has_code", "true");
  if (state.hasImage) params.set("has_image", "true");
  if (state.sort !== "newest") params.set("sort", state.sort);
  return params.toString();
}

/** Never throws; unknown values are dropped so stale URLs still render. */
export function decodeViewState(query: string): ViewState {
  const params = new URLSearchParams(query.startsWith("?") ? query.slice(1) : query);
  const tags = (params.get("tags") ?? "")
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0 && tag.length <= 200);

  const date = params.get("date");
  const dateParsed = date === null ? undefined : dateRangeSchema.safeParse(date).data;
  const collection = params.get("collection");
  const domain = (params.get("domain") ?? "").trim().slice(0, MAX_DOMAIN_LENGTH).toLowerCase();

  return {
    q: (params.get("q") ?? "").slice(0, 500),
    type: readEnum(params, "type", RESOURCE_TYPES),
    collection:
      collection !== null && uuidSchema.safeParse(collection).success ? collection : undefined,
    tags,
    date: dateParsed,
    source: readEnum(params, "source", RESOURCE_SOURCES),
    domain: domain === "" ? undefined : domain,
    unorganized: params.get("unorganized") === "true",
    hasCode: params.get("has_code") === "true",
    hasImage: params.get("has_image") === "true",
    sort: readEnum(params, "sort", VIEW_SORT_OPTIONS) ?? "newest",
  };
}

/** Strict check for stored encoded views; unknown or non-canonical params are rejected. */
export const viewStateQuerySchema = z.string().superRefine((query, ctx) => {
  const decoded = decodeViewState(query);
  if (encodeViewState(decoded) !== query) {
    ctx.addIssue({ code: "custom", message: "Malformed encoded ViewState" });
  }
});

/** Parses a stored saved-view filter string; null means reject it, never crash. */
export function parseSavedViewJson(raw: string): ViewState | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "string") {
      if (!viewStateQuerySchema.safeParse(parsed).success) return null;
      return decodeViewState(parsed);
    }
    // Older rows stored a plain ViewState object instead of the encoded query.
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const state = viewStateSchema.safeParse(parsed);
      if (!state.success) return null;
      return decodeViewState(encodeViewState(state.data));
    }
  } catch {
    return null;
  }
  return null;
}
