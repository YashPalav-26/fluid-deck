/**
 * M3 — rule-based type detection. Every rule is a pure string match, so the
 * tests are the specification: URL shape first, metadata second, `other` last.
 */
import { describe, expect, it } from "vitest";
import { detectResourceType } from "./type-detection.ts";

describe("detectResourceType — URL shape", () => {
  it("classifies GitHub hosts as github", () => {
    expect(detectResourceType({ url: "https://github.com/lxgw/LxgwWenKai" })).toEqual({
      type: "github",
      reason: "url:github",
    });
    expect(detectResourceType({ url: "https://gist.github.com/user/abc123" })).toEqual({
      type: "github",
      reason: "url:github",
    });
  });

  it("classifies package registries as npm", () => {
    for (const url of [
      "https://www.npmjs.com/package/react",
      "https://npm.im/react",
      "https://pypi.org/project/requests/",
    ]) {
      expect(detectResourceType({ url })).toEqual({ type: "npm", reason: "url:package-registry" });
    }
  });

  it("classifies .pdf paths and PDF content types as pdf", () => {
    expect(detectResourceType({ url: "https://example.com/paper.PDF" })).toEqual({
      type: "pdf",
      reason: "url:pdf",
    });
    expect(
      detectResourceType({ url: "https://example.com/download", contentType: "application/pdf" }),
    ).toEqual({ type: "pdf", reason: "url:pdf" });
  });

  it("classifies video hosts as video", () => {
    for (const url of [
      "https://www.youtube.com/watch?v=abc",
      "https://youtu.be/abc",
      "https://vimeo.com/12345",
    ]) {
      expect(detectResourceType({ url })).toEqual({ type: "video", reason: "url:video" });
    }
  });

  it("classifies design hosts as design", () => {
    for (const url of [
      "https://www.figma.com/file/abc",
      "https://dribbble.com/shots/123",
      "https://www.behance.net/gallery/1",
      "https://codepen.io/user/pen/abc",
    ]) {
      expect(detectResourceType({ url })).toEqual({ type: "design", reason: "url:design" });
    }
  });

  it("classifies docs hosts and docs/api/reference paths as tool", () => {
    for (const url of [
      "https://docs.python.org/3/",
      "https://example.com/docs/getting-started",
      "https://example.com/api/v2/",
      "https://example.com/reference/classes",
    ]) {
      expect(detectResourceType({ url })).toEqual({ type: "tool", reason: "url:docs-api" });
    }
  });

  it("classifies Substack and blog/post/article paths as article", () => {
    for (const url of [
      "https://someone.substack.com/p/post",
      "https://example.com/blog/hello",
      "https://example.com/posts/2026/one",
      "https://example.com/articles/two",
    ]) {
      expect(detectResourceType({ url })).toEqual({ type: "article", reason: "url:article-path" });
    }
  });
});

describe("detectResourceType — metadata and reader signals", () => {
  it("classifies og:type article and blog as article", () => {
    expect(detectResourceType({ url: "https://example.com/", ogType: "article" })).toEqual({
      type: "article",
      reason: "meta:og-type",
    });
    expect(detectResourceType({ url: "https://example.com/", ogType: "blog.post" })).toEqual({
      type: "article",
      reason: "meta:og-type",
    });
  });

  it("classifies og:type video and twitter player as video", () => {
    expect(detectResourceType({ url: "https://example.com/", ogType: "video.movie" })).toEqual({
      type: "video",
      reason: "meta:video",
    });
    expect(detectResourceType({ url: "https://example.com/", twitterCard: "player" })).toEqual({
      type: "video",
      reason: "meta:video",
    });
  });

  it("classifies a GitHub site name as github", () => {
    expect(detectResourceType({ url: "https://example.com/", siteName: "GitHub" })).toEqual({
      type: "github",
      reason: "meta:site-name",
    });
  });

  it("classifies extracted readable prose as article", () => {
    expect(detectResourceType({ url: "https://example.com/", hasArticleText: true })).toEqual({
      type: "article",
      reason: "reader:article-text",
    });
  });

  it("ignores og:type website and falls through to other", () => {
    expect(detectResourceType({ url: "https://example.com/", ogType: "website" })).toEqual({
      type: "other",
      reason: "fallback:other",
    });
  });
});

describe("detectResourceType — priority and fallback", () => {
  it("lets a known URL host beat a generic og:type", () => {
    expect(
      detectResourceType({
        url: "https://github.com/lxgw/LxgwWenKai",
        ogType: "article",
        hasArticleText: true,
      }),
    ).toEqual({ type: "github", reason: "url:github" });
  });

  it("prefers a URL path over metadata", () => {
    expect(
      detectResourceType({
        url: "https://example.com/blog/post",
        ogType: "video.movie",
      }),
    ).toEqual({ type: "article", reason: "url:article-path" });
  });

  it("falls back to other for an unremarkable URL", () => {
    expect(detectResourceType({ url: "https://example.com/" })).toEqual({
      type: "other",
      reason: "fallback:other",
    });
  });

  it("never throws on an unparseable URL", () => {
    expect(detectResourceType({ url: "not a url" })).toEqual({
      type: "other",
      reason: "fallback:other",
    });
  });
});
