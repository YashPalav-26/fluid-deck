import { describe, expect, it, vi } from "vitest";
import { extractArticleFromTab, READABILITY_SCRIPT_FILES } from "./article-injection.ts";

const ARTICLE = {
  articleText: "Long article body with enough words to be a real article.",
  articleHtml: "<p>Long article body with enough words to be a real article.</p>",
  byline: "Ada",
  siteName: "Example Docs",
  wordCount: 42,
};

describe("extractArticleFromTab", () => {
  it("injects the readability script into the tab and returns the validated article", async () => {
    const executeScript = vi.fn(async () => [{ result: ARTICLE }]);

    const result = await extractArticleFromTab(7, { executeScript, timeoutMs: 100 });

    expect(READABILITY_SCRIPT_FILES).toEqual(["readability.js"]);
    expect(executeScript).toHaveBeenCalledWith({
      target: { tabId: 7 },
      files: ["readability.js"],
    });
    expect(result).toEqual(ARTICLE);
  });

  it("returns null on injection failure, timeout or unusable payload", async () => {
    const blocked = await extractArticleFromTab(7, {
      executeScript: async () => {
        throw new Error("Cannot access contents of the page");
      },
      timeoutMs: 100,
    });
    expect(blocked).toBeNull();

    const timedOut = await extractArticleFromTab(7, {
      executeScript: async () => new Promise(() => undefined),
      timeoutMs: 5,
    });
    expect(timedOut).toBeNull();

    const malformed = await extractArticleFromTab(7, {
      executeScript: async () => [{ result: { articleText: 42 } }],
      timeoutMs: 100,
    });
    expect(malformed).toBeNull();
  });
});
