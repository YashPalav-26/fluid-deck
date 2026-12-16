/** Live metadata with inject-and-retry recovery for tabs opened before this extension load. */
import {
  EXTRACTION_TIMEOUT_MS,
  READ_METADATA_MESSAGE,
  fallbackMetadata,
  isCaptureMetadata,
  type CaptureMetadata,
} from "@fluid-deck/extension-core";

export interface CaptureMetadataApis {
  sendMessage(tabId: number, message: unknown): Promise<unknown>;
  contentScriptFiles: () => string[];
  injectContentScript: (tabId: number, files: string[]) => Promise<void>;
  timeoutMs?: number;
}

/** Chrome's wording for "this tab never loaded our content script". */
export function isMissingReceiver(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /receiving end does not exist|could not establish connection/i.test(message);
}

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
): Promise<CaptureMetadata | undefined> {
  const response = await withTimeout(
    apis.sendMessage(tabId, { type: READ_METADATA_MESSAGE }),
    timeoutMs,
  );
  return isCaptureMetadata(response) ? response : undefined;
}

/** Degrades to fallbackMetadata; a missing receiver is the one recoverable case (inject once and retry). */
export async function extractMetadataFromTab(
  target: { url: string; tabId?: number },
  apis: CaptureMetadataApis,
): Promise<CaptureMetadata> {
  const { url, tabId } = target;
  if (tabId === undefined) return fallbackMetadata(url);

  const timeoutMs = apis.timeoutMs ?? EXTRACTION_TIMEOUT_MS;

  try {
    const metadata = await readOnce(tabId, apis, timeoutMs);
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
    const metadata = await readOnce(tabId, apis, timeoutMs);
    if (metadata !== undefined) return metadata;
    console.info("[Fluid Deck] capture: injected content script returned no metadata");
  } catch (error) {
    console.info("[Fluid Deck] capture: live metadata unavailable after injection %o", error);
  }
  return fallbackMetadata(url);
}
