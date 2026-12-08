/**
 * EXT-008 — viewport screenshot, compressed into the card frame.
 *
 * `captureVisibleTab` is called at the start of the capture flow, while the tab
 * is still the active one in its window; after the popup closes or focus moves
 * it throws. Every failure here (restricted page, no `OffscreenCanvas`, decode
 * error, every rung of the ladder too large) returns `undefined`, and the
 * capture continues with `og:image` → `cover.ts` → no image. Nothing in this
 * module is allowed to surface an error to the user.
 *
 * Two encoders, no new permissions:
 * - `OffscreenCanvas` in the MV3 service worker (Chromium);
 * - the capture content script that is already injected on every http(s) page,
 *   which draws with a DOM canvas. Pages that cannot host a content script
 *   (`chrome://`, the store) simply produce no thumbnail.
 */
import {
  THUMBNAIL_ENCODINGS,
  THUMBNAIL_HEIGHT,
  THUMBNAIL_WIDTH,
  cropBox,
  qualityAt,
  sanitizeThumbnail,
} from "@fluid-deck/extension-core";

/** Internal runtime message (background → capture content script). */
export const COMPOSE_THUMBNAIL_MESSAGE = "fluiddeck:internal:compose-thumbnail";

/** Defensive bound on the ladder walk; the ladder itself terminates sooner. */
const MAX_STEPS = 16;

export interface ScreenshotApis {
  captureVisibleTab(windowId: number, options: { quality: number }): Promise<string>;
  sendToTab(tabId: number, message: unknown): Promise<unknown>;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

async function dataUrlFromBlob(blob: Blob): Promise<string> {
  return `data:${blob.type};base64,${toBase64(new Uint8Array(await blob.arrayBuffer()))}`;
}

/** OffscreenCanvas path: decode once, crop once, then walk the quality ladder. */
export async function encodeWithOffscreenCanvas(raw: string): Promise<string | undefined> {
  if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") {
    return undefined;
  }

  const bitmap = await createImageBitmap(await (await fetch(raw)).blob());
  try {
    const box = cropBox(bitmap.width, bitmap.height);
    if (box === null) return undefined;

    const canvas = new OffscreenCanvas(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT);
    const context = canvas.getContext("2d");
    if (context === null) return undefined;
    context.imageSmoothingQuality = "high";
    context.drawImage(
      bitmap,
      box.sx,
      box.sy,
      box.sw,
      box.sh,
      0,
      0,
      THUMBNAIL_WIDTH,
      THUMBNAIL_HEIGHT,
    );

    for (let step = 0; step < MAX_STEPS; step += 1) {
      const quality = qualityAt(step);
      if (quality === undefined) return undefined;
      for (const type of THUMBNAIL_ENCODINGS) {
        try {
          const encoded = await dataUrlFromBlob(await canvas.convertToBlob({ type, quality }));
          const thumbnail = sanitizeThumbnail(encoded);
          if (thumbnail !== undefined) return thumbnail;
        } catch {
          // An encoder that refuses this type: try the next one.
        }
      }
    }
    return undefined;
  } finally {
    bitmap.close();
  }
}

/**
 * Captures and compresses the visible tab. Resolves `undefined` on every failure
 * path — the caller treats that as "no captured thumbnail", not as an error.
 */
export async function capturePageThumbnail(
  target: { tabId?: number; windowId?: number },
  apis: ScreenshotApis,
): Promise<string | undefined> {
  const { tabId, windowId } = target;
  if (tabId === undefined || windowId === undefined) return undefined;

  let raw: string;
  try {
    // q85 JPEG keeps the intermediate small; the crop and the real budget are
    // applied after the decode.
    raw = await apis.captureVisibleTab(windowId, { quality: 85 });
  } catch (error) {
    // chrome://, the Web Store, PDF viewers and a tab that just lost focus all
    // land here. This is the normal fallback path.
    console.info("[Fluid Deck] thumbnail: viewport capture unavailable %o", error);
    return undefined;
  }

  try {
    const direct = await encodeWithOffscreenCanvas(raw);
    if (direct !== undefined) return direct;
  } catch (error) {
    console.info("[Fluid Deck] thumbnail: offscreen encode skipped %o", error);
  }

  try {
    const composed = await apis.sendToTab(tabId, {
      type: COMPOSE_THUMBNAIL_MESSAGE,
      dataUrl: raw,
    });
    return sanitizeThumbnail(composed);
  } catch (error) {
    console.info("[Fluid Deck] thumbnail: content-script encode skipped %o", error);
    return undefined;
  }
}
