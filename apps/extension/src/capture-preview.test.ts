// @vitest-environment jsdom
import { afterAll, describe, expect, it, vi } from "vitest";
import { READ_METADATA_MESSAGE } from "@fluid-deck/extension-core";
import type * as ExtensionCore from "@fluid-deck/extension-core";

const extractReadableArticle = vi.hoisted(() =>
  vi.fn(() => ({
    articleText: "Readability should never run for a preview.",
    articleHtml: "<p>Readability should never run for a preview.</p>",
    wordCount: 8,
  })),
);

vi.mock("./article-extraction.ts", () => ({ extractReadableArticle }));

const metadata = {
  title: "Preview Page",
  description: "Preview description",
  ogType: "article",
  siteName: "Example",
  status: "complete",
  notes: [],
};

vi.mock("@fluid-deck/extension-core", async (importOriginal) => {
  const actual = await importOriginal<typeof ExtensionCore>();
  return { ...actual, readMetadataWhenReady: vi.fn(async () => metadata) };
});

type MessageListener = (message: unknown) => unknown;
let listener: MessageListener | null = null;

describe("capture content script metadata message", () => {
  it("returns metadata only and never runs Readability", async () => {
    vi.stubGlobal("browser", {
      runtime: {
        onMessage: {
          addListener: (next: MessageListener) => {
            listener = next;
          },
        },
      },
    });
    vi.stubGlobal("defineContentScript", (definition: { main: () => void }) => definition);

    const module = await import("../entrypoints/capture.content.ts");
    module.default.main({} as never);

    expect(listener).not.toBeNull();
    const result = await listener!({ type: READ_METADATA_MESSAGE });

    expect(result).toEqual(metadata);
    expect(result).not.toHaveProperty("articleText");
    expect(extractReadableArticle).not.toHaveBeenCalled();
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});
