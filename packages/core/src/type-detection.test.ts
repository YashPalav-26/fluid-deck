/**
 * Rule-based type detection. Every rule is a pure string match, so the tests
 * are the specification: URL shape first, metadata second, `other` last.
 */
import { describe, expect, it } from "vitest";
import { detectResourceType } from "./type-detection.ts";

describe("detectResourceType — known hosts", () => {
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

  it("classifies GitHub skill paths as skill", () => {
    for (const url of [
      "https://github.com/anthropics/skills/tree/main/skills/pdf",
      "https://github.com/org/repo/tree/main/.claude/skills/foo",
      "https://github.com/org/repo/blob/main/SKILL.md",
      "https://github.com/org/repo/blob/main/agent-skills/review/SKILL.md",
    ]) {
      expect(detectResourceType({ url })).toEqual({ type: "skill", reason: "url:github-skill" });
    }
  });

  it("classifies other code forges as repo", () => {
    for (const url of [
      "https://gitlab.com/group/project",
      "https://bitbucket.org/team/repo",
      "https://codeberg.org/user/repo",
    ]) {
      expect(detectResourceType({ url })).toEqual({ type: "repo", reason: "url:repo-host" });
    }
  });

  it("classifies package registries as npm", () => {
    for (const url of [
      "https://www.npmjs.com/package/react",
      "https://npm.im/react",
      "https://pypi.org/project/requests/",
      "https://crates.io/crates/serde",
      "https://pkg.go.dev/net/http",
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

  it("classifies AI chat hosts as chat", () => {
    for (const url of [
      "https://chatgpt.com/c/abc-123",
      "https://chat.openai.com/c/abc-123",
      "https://claude.ai/chat/abc-123",
      "https://gemini.google.com/app/abc",
      "https://perplexity.ai/search/abc",
    ]) {
      expect(detectResourceType({ url })).toEqual({ type: "chat", reason: "url:chat-host" });
    }
  });

  it("classifies model hubs as model", () => {
    for (const url of [
      "https://huggingface.co/meta-llama/Llama-3",
      "https://ollama.com/library/llama3",
      "https://replicate.com/meta/llama",
    ]) {
      expect(detectResourceType({ url })).toEqual({ type: "model", reason: "url:model-host" });
    }
  });

  it("classifies video hosts as video", () => {
    for (const url of [
      "https://www.youtube.com/watch?v=abc",
      "https://youtu.be/abc",
      "https://vimeo.com/12345",
      "https://www.twitch.tv/somechannel",
    ]) {
      expect(detectResourceType({ url })).toEqual({ type: "video", reason: "url:video" });
    }
  });

  it("classifies podcast hosts as podcast", () => {
    for (const url of [
      "https://open.spotify.com/episode/abc",
      "https://podcasts.apple.com/us/podcast/abc",
      "https://overcast.fm/+abc",
    ]) {
      expect(detectResourceType({ url })).toEqual({ type: "podcast", reason: "url:podcast-host" });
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

  it("classifies web app hosts as tool", () => {
    for (const url of [
      "https://www.notion.so/page/abc",
      "https://vercel.com/docs/deployments",
      "https://linear.app/issue/ABC-1",
    ]) {
      // Known hosts win over the `/docs/` path rule.
      expect(detectResourceType({ url }).type).toBe("tool");
    }
    expect(detectResourceType({ url: "https://www.notion.so/page/abc" })).toEqual({
      type: "tool",
      reason: "url:tool-host",
    });
  });

  it("classifies forums, social, courses, papers, docs and blogs", () => {
    expect(detectResourceType({ url: "https://stackoverflow.com/questions/1" })).toEqual({
      type: "forum",
      reason: "url:forum-host",
    });
    expect(detectResourceType({ url: "https://x.com/user/status/1" })).toEqual({
      type: "social",
      reason: "url:social-host",
    });
    expect(detectResourceType({ url: "https://www.coursera.org/learn/abc" })).toEqual({
      type: "course",
      reason: "url:course-host",
    });
    expect(detectResourceType({ url: "https://arxiv.org/abs/2401.00001" })).toEqual({
      type: "paper",
      reason: "url:paper-host",
    });
    expect(detectResourceType({ url: "https://docs.python.org/3/" })).toEqual({
      type: "docs",
      reason: "url:docs-host",
    });
    expect(detectResourceType({ url: "https://developer.mozilla.org/en-US/docs/Web" })).toEqual({
      type: "docs",
      reason: "url:docs-host",
    });
    expect(detectResourceType({ url: "https://someone.substack.com/p/post" })).toEqual({
      type: "blog",
      reason: "url:blog-host",
    });
    expect(detectResourceType({ url: "https://medium.com/@user/post" })).toEqual({
      type: "blog",
      reason: "url:blog-host",
    });
  });
});

describe("detectResourceType — generic URL shape", () => {
  it("classifies media, audio and design file extensions", () => {
    expect(detectResourceType({ url: "https://cdn.example.com/clip.mp4" })).toEqual({
      type: "video",
      reason: "url:video-file",
    });
    expect(detectResourceType({ url: "https://cdn.example.com/episode.mp3" })).toEqual({
      type: "podcast",
      reason: "url:audio-file",
    });
    expect(detectResourceType({ url: "https://cdn.example.com/shot.png" })).toEqual({
      type: "design",
      reason: "url:design-file",
    });
    expect(detectResourceType({ url: "https://cdn.example.com/mockup.fig" })).toEqual({
      type: "design",
      reason: "url:design-file",
    });
  });

  it("classifies subdomain prefixes on any host", () => {
    expect(detectResourceType({ url: "https://api.example.com/widgets" })).toEqual({
      type: "api",
      reason: "url:api-host",
    });
    expect(detectResourceType({ url: "https://blog.example.com/hello" })).toEqual({
      type: "blog",
      reason: "url:blog-host",
    });
    expect(detectResourceType({ url: "https://chat.example.com/room" })).toEqual({
      type: "chat",
      reason: "url:chat-host",
    });
  });

  it("classifies path shapes on any host", () => {
    expect(detectResourceType({ url: "https://example.com/docs/getting-started" })).toEqual({
      type: "docs",
      reason: "url:docs-path",
    });
    expect(detectResourceType({ url: "https://example.com/reference/classes" })).toEqual({
      type: "docs",
      reason: "url:docs-path",
    });
    expect(detectResourceType({ url: "https://example.com/api/v2/" })).toEqual({
      type: "api",
      reason: "url:api-path",
    });
    expect(detectResourceType({ url: "https://example.com/posts/2026/one" })).toEqual({
      type: "blog",
      reason: "url:blog-path",
    });
    expect(detectResourceType({ url: "https://example.com/articles/two" })).toEqual({
      type: "blog",
      reason: "url:blog-path",
    });
    expect(detectResourceType({ url: "https://example.com/papers/abc" })).toEqual({
      type: "paper",
      reason: "url:paper-path",
    });
    expect(detectResourceType({ url: "https://example.com/skills/review" })).toEqual({
      type: "skill",
      reason: "url:skill-path",
    });
  });

  it("keeps a known host over a file extension or path rule", () => {
    expect(detectResourceType({ url: "https://github.com/org/repo/raw/main/chart.png" })).toEqual({
      type: "github",
      reason: "url:github",
    });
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

  it("classifies an og:type profile as social", () => {
    expect(detectResourceType({ url: "https://example.com/", ogType: "profile" })).toEqual({
      type: "social",
      reason: "meta:og-profile",
    });
  });

  it("classifies known site names", () => {
    expect(detectResourceType({ url: "https://example.com/", siteName: "GitHub" })).toEqual({
      type: "github",
      reason: "meta:site-name",
    });
    expect(detectResourceType({ url: "https://example.com/", siteName: "YouTube" })).toEqual({
      type: "video",
      reason: "meta:site-name",
    });
    expect(detectResourceType({ url: "https://example.com/", siteName: "Hugging Face" })).toEqual({
      type: "model",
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
    expect(
      detectResourceType({
        url: "https://chatgpt.com/c/abc",
        ogType: "article",
        siteName: "ChatGPT",
      }),
    ).toEqual({ type: "chat", reason: "url:chat-host" });
    expect(
      detectResourceType({
        url: "https://github.com/anthropics/skills/tree/main/skills/pdf",
        ogType: "article",
      }),
    ).toEqual({ type: "skill", reason: "url:github-skill" });
  });

  it("prefers a URL path over metadata", () => {
    expect(
      detectResourceType({
        url: "https://example.com/blog/post",
        ogType: "video.movie",
      }),
    ).toEqual({ type: "blog", reason: "url:blog-path" });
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
