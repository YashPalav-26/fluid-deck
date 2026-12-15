import { describe, expect, it } from "vitest";
import { MAX_ARCHIVE_BYTES } from "./index.ts";
import { captureDraftSchema, createCaptureDraft } from "./index.ts";
import type { CaptureMetadata } from "./metadata.ts";

const draft = {
  captureId: crypto.randomUUID(),
  url: "https://example.com/archived",
  title: "Archived page",
  capturedAt: 1,
  source: "extension" as const,
};

function metadata(overrides: Partial<CaptureMetadata> = {}): CaptureMetadata {
  return {
    title: "Archived page",
    status: "complete",
    notes: [],
    ...overrides,
  };
}

describe("offline archive capture metadata", () => {
  it("accepts archiveHtml at the cap and rejects an oversized snapshot", () => {
    const atCap = "a".repeat(MAX_ARCHIVE_BYTES);
    expect(
      captureDraftSchema.safeParse({
        ...draft,
        archiveHtml: atCap,
        archiveTruncatedReason: "size_cap_exceeded",
      }).success,
    ).toBe(true);
    expect(captureDraftSchema.safeParse({ ...draft, archiveHtml: `${atCap}a` }).success).toBe(
      false,
    );
  });

  it("keeps a valid snapshot and its truncation reason in the draft", () => {
    const created = createCaptureDraft({
      url: draft.url,
      metadata: metadata({ archiveHtml: "<html><body>Saved</body></html>" }),
      captureId: crypto.randomUUID(),
      capturedAt: 1,
    });
    expect(created.archiveHtml).toBe("<html><body>Saved</body></html>");
    expect(created.archiveTruncatedReason).toBeUndefined();

    const capped = createCaptureDraft({
      url: draft.url,
      metadata: metadata({ archiveTruncatedReason: "size_cap_exceeded" }),
      captureId: crypto.randomUUID(),
      capturedAt: 1,
    });
    expect(capped.archiveHtml).toBeUndefined();
    expect(capped.archiveTruncatedReason).toBe("size_cap_exceeded");
  });

  it("skips an oversized snapshot gracefully and keeps article and bookmark fields", () => {
    const created = createCaptureDraft({
      url: draft.url,
      metadata: metadata({
        title: "Big page",
        articleText: "Short readable article.",
        archiveHtml: "a".repeat(MAX_ARCHIVE_BYTES + 1),
      }),
      captureId: crypto.randomUUID(),
      capturedAt: 1,
    });
    expect(created.title).toBe("Big page");
    expect(created.articleText).toBe("Short readable article.");
    expect(created.archiveHtml).toBeUndefined();
    expect(created.archiveTruncatedReason).toBe("size_cap_exceeded");
  });
});
