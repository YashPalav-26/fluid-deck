/** Validation and shape for the on-demand Readability result; keeps @mozilla/readability out of other bundles. */
export interface ExtractedArticle {
  articleText: string;
  articleHtml: string;
  byline?: string;
  siteName?: string;
  wordCount: number;
}

/** Returns the validated article payload, or null when the injected script returned nothing usable. */
export function readExtractedArticle(value: unknown): ExtractedArticle | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record["articleText"] !== "string") return null;
  if (typeof record["articleHtml"] !== "string") return null;
  if (typeof record["wordCount"] !== "number" || !Number.isFinite(record["wordCount"])) return null;
  const byline = record["byline"];
  const siteName = record["siteName"];
  if (byline !== undefined && typeof byline !== "string") return null;
  if (siteName !== undefined && typeof siteName !== "string") return null;
  return {
    articleText: record["articleText"],
    articleHtml: record["articleHtml"],
    ...(byline === undefined ? {} : { byline }),
    ...(siteName === undefined ? {} : { siteName }),
    wordCount: record["wordCount"],
  };
}
