/**
 * EXT-005 — live metadata recovery for tabs opened before this extension load.
 *
 * A tab that predates the content script makes `tabs.sendMessage` reject with
 * "Receiving end does not exist". The policy under test: inject the capture
 * content script once and retry, but never inject on a timeout/invalid
 * response, and always degrade to URL-derived metadata instead of dropping the
 * capture.
 */
import { describe, expect, it, vi } from "vitest";
import type { CaptureMetadata } from "@fluid-deck/extension-core";
import {
  extractMetadataFromTab,
  isMissingReceiver,
  type CaptureMetadataApis,
} from "./capture-metadata.ts";

const PAGE = "https://example.com/docs/getting-started";
const FILES = ["content-scripts/capture.js"];
const MISSING_RECEIVER = new Error(
  "Could not establish connection. Receiving end does not exist.",
);

function liveMetadata(overrides: Partial<CaptureMetadata> = {}): CaptureMetadata {
  return {
    title: "Real page title",
    description: "Real page description",
    faviconUrl: "https://example.com/favicon.ico",
    status: "partial",
    notes: [],
    ...overrides,
  };
}

function apis(overrides: Partial<CaptureMetadataApis> = {}): CaptureMetadataApis {
  return {
    sendMessage: vi.fn(async () => liveMetadata()),
    contentScriptFiles: () => FILES,
    injectContentScript: vi.fn(async () => undefined),
    timeoutMs: 100,
    ...overrides,
  };
}

describe("extractMetadataFromTab", () => {
  it("returns the content script's metadata untouched", async () => {
    const metadata = liveMetadata();
    const sendMessage = vi.fn(async () => metadata);

    await expect(
      extractMetadataFromTab({ url: PAGE, tabId: 7 }, apis({ sendMessage })),
    ).resolves.toBe(metadata);
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it("degrades to a URL-derived title when the trigger knows no tab", async () => {
    const sendMessage = vi.fn(async () => liveMetadata());

    const result = await extractMetadataFromTab({ url: PAGE }, apis({ sendMessage }));

    expect(result.title).toBe("example.com — getting started");
    expect(result.status).toBe("failed");
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("injects the capture content script and retries when the tab predates it", async () => {
    const sendMessage = vi
      .fn<CaptureMetadataApis["sendMessage"]>()
      .mockRejectedValueOnce(MISSING_RECEIVER)
      .mockResolvedValueOnce(liveMetadata());
    const injectContentScript = vi.fn(async () => undefined);

    const result = await extractMetadataFromTab(
      { url: PAGE, tabId: 7 },
      apis({ sendMessage, injectContentScript }),
    );

    expect(injectContentScript).toHaveBeenCalledWith(7, FILES);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({
      title: "Real page title",
      description: "Real page description",
      faviconUrl: "https://example.com/favicon.ico",
    });
  });

  it("does not inject when the manifest has no capture content script", async () => {
    const sendMessage = vi.fn(async (): Promise<unknown> => {
      throw MISSING_RECEIVER;
    });
    const injectContentScript = vi.fn(async () => undefined);

    const result = await extractMetadataFromTab(
      { url: PAGE, tabId: 7 },
      apis({ sendMessage, contentScriptFiles: () => [], injectContentScript }),
    );

    expect(injectContentScript).not.toHaveBeenCalled();
    expect(result.title).toBe("example.com — getting started");
  });

  it("does not inject after a timeout or an unusable response", async () => {
    const injectContentScript = vi.fn(async () => undefined);

    const timedOut = await extractMetadataFromTab(
      { url: PAGE, tabId: 7 },
      apis({
        sendMessage: async () => new Promise(() => undefined),
        timeoutMs: 5,
        injectContentScript,
      }),
    );
    expect(timedOut.title).toBe("example.com — getting started");
    expect(injectContentScript).not.toHaveBeenCalled();

    const invalid = await extractMetadataFromTab(
      { url: PAGE, tabId: 7 },
      apis({ sendMessage: async () => ({ nope: true }), injectContentScript }),
    );
    expect(invalid.title).toBe("example.com — getting started");
    expect(injectContentScript).not.toHaveBeenCalled();
  });

  it("still degrades when the injection itself fails", async () => {
    const sendMessage = vi.fn(async (): Promise<unknown> => {
      throw MISSING_RECEIVER;
    });

    const result = await extractMetadataFromTab(
      { url: PAGE, tabId: 7 },
      apis({
        sendMessage,
        injectContentScript: async () => {
          throw new Error("Cannot access contents of the page");
        },
      }),
    );

    expect(result.title).toBe("example.com — getting started");
    expect(result.status).toBe("failed");
  });
});

describe("isMissingReceiver", () => {
  it.each([
    "Could not establish connection. Receiving end does not exist.",
    "Receiving end does not exist.",
  ])("recognises Chrome's wording: %s", (message) => {
    expect(isMissingReceiver(new Error(message))).toBe(true);
  });

  it("does not treat unrelated failures as a missing receiver", () => {
    expect(isMissingReceiver(new Error("metadata timeout"))).toBe(false);
    expect(isMissingReceiver(undefined)).toBe(false);
  });
});
