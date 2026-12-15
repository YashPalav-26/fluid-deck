import { describe, expect, it } from "vitest";
import { MAX_ARTICLE_LENGTH } from "@fluid-deck/core";
import {
  MAX_ARTICLE_FIELD_LENGTH,
  captureDraftSchema,
  createCaptureDraft,
  type CaptureMetadata,
} from "./index.ts";

const draft = {
  captureId: crypto.randomUUID(),
  url: "https://example.com/article",
  title: "An article",
  capturedAt: 1,
  source: "extension" as const,
};

describe("reader metadata in the capture payload", () => {
  it("accepts optional article fields up to the 250 KB cap", () => {
    const atCap = "a".repeat(MAX_ARTICLE_LENGTH);
    expect(MAX_ARTICLE_FIELD_LENGTH).toBe(MAX_ARTICLE_LENGTH);
    expect(
      captureDraftSchema.safeParse({
        ...draft,
        articleText: atCap,
        articleHtml: `<p>${atCap}</p>`.slice(0, MAX_ARTICLE_LENGTH),
        byline: "Ada Lovelace",
        siteName: "Example",
        wordCount: 42,
      }).success,
    ).toBe(true);
  });

  it("rejects articleText and articleHtml above the size cap", () => {
    const overCap = "a".repeat(MAX_ARTICLE_LENGTH + 1);
    expect(captureDraftSchema.safeParse({ ...draft, articleText: overCap }).success).toBe(false);
    expect(captureDraftSchema.safeParse({ ...draft, articleHtml: overCap }).success).toBe(false);
  });

  it("truncates over-cap metadata in createCaptureDraft and derives wordCount", () => {
    const metadata: CaptureMetadata = {
      title: "Long read",
      siteName: "Example",
      byline: "Ada Lovelace",
      status: "complete",
      notes: [],
      articleText: "alpha beta gamma",
      articleHtml: "x".repeat(MAX_ARTICLE_LENGTH + 500),
    };
    const created = createCaptureDraft({
      url: draft.url,
      metadata,
      captureId: crypto.randomUUID(),
      capturedAt: 1,
    });
    expect(created.articleText).toBe("alpha beta gamma");
    expect(created.articleHtml?.length).toBe(MAX_ARTICLE_LENGTH);
    expect(created.wordCount).toBe(3);
    expect(created.byline).toBe("Ada Lovelace");
    expect(created.siteName).toBe("Example");
  });

  it("omits empty reader fields", () => {
    const created = createCaptureDraft({
      url: draft.url,
      metadata: {
        title: "Plain",
        status: "complete",
        notes: [],
        articleText: "",
        articleHtml: "",
        byline: "   ",
      },
      captureId: crypto.randomUUID(),
      capturedAt: 1,
    });
    expect(created.articleText).toBeUndefined();
    expect(created.articleHtml).toBeUndefined();
    expect(created.wordCount).toBeUndefined();
    expect(created.byline).toBeUndefined();
  });
});
