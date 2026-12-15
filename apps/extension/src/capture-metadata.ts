/**
 * EXT-005 — live metadata for a capture, with recovery for stale tabs.
 *
 * The capture content script is the only place with a DOM. A tab that was
 * already open when the extension was installed, updated or reloaded has no
 * content script, so `tabs.sendMessage` fails with "Receiving end does not
 * exist" and the capture would otherwise keep a URL-derived title. The
 * `scripting` permission and `<all_urls>` host permission are already declared,
 * so the recovery path injects the same capture content script once and retries
 * — no new permission and no second extraction implementation.
 *
 * Browser APIs are injected so the retry policy is testable without a browser.
 */
import {
  EXTRACTION_TIMEOUT_MS,
  READ_METADATA_MESSAGE,
  fallbackMetadata,
  isCaptureMetadata,
  type CaptureMetadata,
} from "@fluid-deck/extension-core";

export interface CaptureMetadataApis {
  sendMessage(tabId: number, message: unknown): Promise<unknown>;
  /** The capture content script's manifest JS files (`content_scripts[].js`). */
  contentScriptFiles: () => string[];
  /** Injects those files into the already-open tab. */
  injectContentScript: (tabId: number, files: string[]) => Promise<void>;
  /** Overrides the shared extraction budget (tests use a tiny one). */
  timeoutMs?: number;
}

/** Chrome's wording for "this tab never loaded our content script". */
export function isMissingReceiver(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /receiving end does not exist|could not establish connection/i.test(message);
}

/** Resolves or rejects after `ms`; the timer never outlives the call. */
export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("metadata timeout")), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function readOnce(
  tabId: number,
  apis: CaptureMetadataApis,
  timeoutMs: number,
  archiveSnapshot?: boolean,
): Promise<CaptureMetadata | undefined> {
  const response = await withTimeout(
    apis.sendMessage(tabId, {
      type: READ_METADATA_MESSAGE,
      ...(archiveSnapshot === true ? { archiveSnapshot: true } : {}),
    }),
    timeoutMs,
  );
  return isCaptureMetadata(response) ? response : undefined;
}

/**
 * Resolves the page metadata for a tab. Missing, restricted or unresponsive
 * content scripts degrade to `fallbackMetadata` — the capture is still queued,
 * it just keeps the URL-derived title. A missing receiver (a tab opened before
 * this extension load) is the one recoverable case: inject, then retry once.
 */
export async function extractMetadataFromTab(
  target: { url: string; tabId?: number; archiveSnapshot?: boolean },
  apis: CaptureMetadataApis,
): Promise<CaptureMetadata> {
  const { url, tabId, archiveSnapshot } = target;
  if (tabId === undefined) return fallbackMetadata(url);

  const timeoutMs = apis.timeoutMs ?? EXTRACTION_TIMEOUT_MS;

  try {
    const metadata = await readOnce(tabId, apis, timeoutMs, archiveSnapshot);
    if (metadata !== undefined) return metadata;
    console.info("[Fluid Deck] capture: content script returned no usable metadata");
    return fallbackMetadata(url);
  } catch (error) {
    if (!isMissingReceiver(error)) {
      console.info("[Fluid Deck] capture: live metadata unavailable %o", error);
      return fallbackMetadata(url);
    }
  }

  const files = apis.contentScriptFiles();
  if (files.length === 0) return fallbackMetadata(url);

  try {
    await apis.injectContentScript(tabId, files);
  } catch (error) {
    console.info("[Fluid Deck] capture: content script injection failed %o", error);
    return fallbackMetadata(url);
  }

  try {
    const metadata = await readOnce(tabId, apis, timeoutMs, archiveSnapshot);
    if (metadata !== undefined) return metadata;
    console.info("[Fluid Deck] capture: injected content script returned no metadata");
  } catch (error) {
    console.info("[Fluid Deck] capture: live metadata unavailable after injection %o", error);
  }
  return fallbackMetadata(url);
}
