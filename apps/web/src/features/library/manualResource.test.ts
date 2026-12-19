import { describe, expect, it } from "vitest";
import {
  buildResourceDraft,
  EMPTY_RESOURCE_FORM,
  NEW_COLLECTION,
  parseTagNames,
  previewTypeForUrl,
  resolveCollectionId,
  suggestGitHubTitleForUrl,
} from "./manualResource.ts";

describe("parseTagNames", () => {
  it("splits on commas, trims, drops blanks and keeps the first spelling", () => {
    expect(parseTagNames("AI, reading , ai,")).toEqual(["AI", "reading"]);
  });

  it("collapses internal whitespace so one tag is not stored twice", () => {
    expect(parseTagNames("Movie   Sites, movie sites")).toEqual(["Movie Sites"]);
  });

  it("returns nothing for an empty field", () => {
    expect(parseTagNames("   ")).toEqual([]);
  });
});

describe("buildResourceDraft", () => {
  it("rejects an empty URL", () => {
    expect(buildResourceDraft(EMPTY_RESOURCE_FORM)).toEqual({ error: "A URL is required." });
  });

  it("rejects a non-http scheme before any transaction starts", () => {
    const draft = buildResourceDraft({ ...EMPTY_RESOURCE_FORM, url: "javascript:alert(1)" });
    expect(draft).toMatchObject({ error: expect.stringContaining("http(s)") });
  });

  it("builds the input the repository expects and falls back to the URL as a title", () => {
    const draft = buildResourceDraft({
      url: "  https://example.com/page  ",
      title: "   ",
      type: "article",
      notes: "  note  ",
      tags: "AI, reading",
    });

    expect(draft).toEqual({
      input: {
        url: "https://example.com/page",
        title: "https://example.com/page",
        type: "article",
        notes: "note",
        source: "other",
        extractionNotes: ["type:override:article"],
      },
      tagNames: ["AI", "reading"],
    });
  });
});

describe("suggestGitHubTitleForUrl", () => {
  it("suggests the repo name offline for repo and skill links", () => {
    expect(suggestGitHubTitleForUrl("https://github.com/lxgw/LxgwWenKai")).toBe("lxgw/LxgwWenKai");
    expect(
      suggestGitHubTitleForUrl("https://github.com/org/skills/tree/main/.claude/skills/pdf-tools"),
    ).toBe("Pdf Tools - skills");
  });

  it("returns nothing for other sites, issues, and spoofed hosts", () => {
    expect(suggestGitHubTitleForUrl("https://example.com/a")).toBeUndefined();
    expect(suggestGitHubTitleForUrl("https://github.com/org/repo/issues/1")).toBeUndefined();
    expect(suggestGitHubTitleForUrl("https://github.com.evil.com/org/repo")).toBeUndefined();
  });

  it("uses the suggested title when the manual form leaves the title blank", () => {
    const draft = buildResourceDraft({
      ...EMPTY_RESOURCE_FORM,
      url: "https://github.com/org/repo",
      type: "github",
    });
    expect(draft).toMatchObject({ input: { title: "org/repo" } });
  });
});

describe("previewTypeForUrl", () => {
  it("detects the type from the URL when the user has not overridden it", () => {
    expect(previewTypeForUrl("https://github.com/a/b", false, "other")).toEqual({
      type: "github",
      detected: true,
    });
    expect(previewTypeForUrl("https://example.com/paper.pdf", false, "other")).toEqual({
      type: "pdf",
      detected: true,
    });
  });

  it("detects chat surfaces and skill repositories from their URL", () => {
    expect(previewTypeForUrl("https://chatgpt.com/c/abc", false, "other")).toEqual({
      type: "chat",
      detected: true,
    });
    expect(
      previewTypeForUrl("https://github.com/org/repo/tree/main/.claude/skills/foo", false, "other"),
    ).toEqual({ type: "skill", detected: true });
  });

  it("reports no detection for an unremarkable URL", () => {
    expect(previewTypeForUrl("https://example.com/", false, "other")).toEqual({
      type: "other",
      detected: false,
    });
  });

  it("keeps the user's choice once they override the type", () => {
    expect(previewTypeForUrl("https://github.com/a/b", true, "tool")).toEqual({
      type: "tool",
      detected: false,
    });
  });
});

describe("resolveCollectionId", () => {
  it("maps the sentinel to the collection that was just created", () => {
    expect(resolveCollectionId(NEW_COLLECTION, "new-id")).toBe("new-id");
  });

  it("drops the sentinel when creation did not happen", () => {
    expect(resolveCollectionId(NEW_COLLECTION, null)).toBeUndefined();
  });

  it("passes through a selected collection and treats none as no collection", () => {
    expect(resolveCollectionId("collection-id", null)).toBe("collection-id");
    expect(resolveCollectionId("", null)).toBeUndefined();
  });
});
