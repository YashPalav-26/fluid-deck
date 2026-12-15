/**
 * M3 — automatic type detection in the capture draft. The classifier itself is
 * tested in `@fluid-deck/core`; here we check the draft builder wires the
 * metadata signals through and records the reason in `extractionNotes`.
 */
import { describe, expect, it } from "vitest";
import { createCaptureDraft, type CaptureMetadata } from "./index.ts";

function metadata(overrides: Partial<CaptureMetadata> = {}): CaptureMetadata {
  return {
    title: "A page",
    status: "complete",
    notes: [],
    ...overrides,
  };
}

describe("createCaptureDraft type detection", () => {
  it("classifies og:type article as article and records the reason", () => {
    const draft = createCaptureDraft({
      url: "https://example.com/post",
      metadata: metadata({ ogType: "article" }),
      captureId: crypto.randomUUID(),
      capturedAt: 1,
    });

    expect(draft.type).toBe("article");
    expect(draft.extractionNotes).toEqual(["type:detected:article"]);
  });

  it("classifies a GitHub URL as github even with a generic og:type", () => {
    const draft = createCaptureDraft({
      url: "https://github.com/lxgw/LxgwWenKai",
      metadata: metadata({ ogType: "website" }),
      captureId: crypto.randomUUID(),
      capturedAt: 1,
    });

    expect(draft.type).toBe("github");
    expect(draft.extractionNotes).toEqual(["type:detected:github"]);
  });

  it("classifies a ChatGPT conversation as chat", () => {
    const draft = createCaptureDraft({
      url: "https://chatgpt.com/c/abc-123",
      metadata: metadata({ ogType: "article" }),
      captureId: crypto.randomUUID(),
      capturedAt: 1,
    });

    expect(draft.type).toBe("chat");
    expect(draft.extractionNotes).toEqual(["type:detected:chat"]);
  });

  it("classifies a Claude skill repository path as skill", () => {
    const draft = createCaptureDraft({
      url: "https://github.com/anthropics/skills/tree/main/.claude/skills/pdf",
      metadata: metadata({ ogType: "website" }),
      captureId: crypto.randomUUID(),
      capturedAt: 1,
    });

    expect(draft.type).toBe("skill");
    expect(draft.extractionNotes).toEqual(["type:detected:skill"]);
  });

  it("classifies a GitLab project as repo", () => {
    const draft = createCaptureDraft({
      url: "https://gitlab.com/group/project",
      metadata: metadata(),
      captureId: crypto.randomUUID(),
      capturedAt: 1,
    });

    expect(draft.type).toBe("repo");
    expect(draft.extractionNotes).toEqual(["type:detected:repo"]);
  });

  it("records the fallback when nothing matches", () => {
    const draft = createCaptureDraft({
      url: "https://example.com/",
      metadata: metadata({ ogType: "website" }),
      captureId: crypto.randomUUID(),
      capturedAt: 1,
    });

    expect(draft.type).toBe("other");
    expect(draft.extractionNotes).toEqual(["type:fallback:other"]);
  });

  it("uses reader text as an article signal", () => {
    const draft = createCaptureDraft({
      url: "https://example.com/",
      metadata: metadata({ articleText: "Some readable prose." }),
      captureId: crypto.randomUUID(),
      capturedAt: 1,
    });

    expect(draft.type).toBe("article");
    expect(draft.extractionNotes).toEqual(["type:detected:article"]);
  });

  it("lets an explicit override win over detection", () => {
    const draft = createCaptureDraft({
      url: "https://github.com/lxgw/LxgwWenKai",
      metadata: metadata({ ogType: "article" }),
      captureId: crypto.randomUUID(),
      capturedAt: 1,
      overrides: { type: "tool" },
    });

    expect(draft.type).toBe("tool");
    expect(draft.extractionNotes).toEqual(["type:override:tool"]);
  });
});
