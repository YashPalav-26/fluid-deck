/** On-demand Readability injection: runs the unlisted readability script only during an explicit full capture. */
import { EXTRACTION_TIMEOUT_MS } from "@fluid-deck/extension-core";
import { readExtractedArticle, type ExtractedArticle } from "./article-payload.ts";
import { withTimeout } from "./capture-metadata.ts";

/** Output filename of the unlisted readability entrypoint, relative to the extension root. */
export const READABILITY_SCRIPT_FILES = ["readability.js"] as const;

export interface ArticleInjectionApis {
  executeScript: (details: {
    target: { tabId: number };
    files: string[];
  }) => Promise<Array<{ result?: unknown }> | undefined>;
  timeoutMs?: number;
}

/** Injects the Readability script into the tab and validates what it returned; never throws. */
export async function extractArticleFromTab(
  tabId: number,
  apis: ArticleInjectionApis,
): Promise<ExtractedArticle | null> {
  try {
    const results = await withTimeout(
      apis.executeScript({
        target: { tabId },
        files: [...READABILITY_SCRIPT_FILES],
      }),
      apis.timeoutMs ?? EXTRACTION_TIMEOUT_MS,
    );
    return readExtractedArticle(results?.[0]?.result);
  } catch {
    // Restricted page or blocked injection: capture still lands without article fields.
    return null;
  }
}
