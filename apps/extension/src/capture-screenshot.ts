/**
 * Viewport screenshot; captureVisibleTab only works while the tab is active, and failures return undefined.
 */
import {
  THUMBNAIL_ENCODINGS,
  THUMBNAIL_HEIGHT,
  THUMBNAIL_WIDTH,
  cropBox,
  qualityAt,
  sanitizeThumbnail,
} from "@fluid-deck/extension-core";

export const COMPOSE_THUMBNAIL_MESSAGE = "fluiddeck:internal:compose-thumbnail";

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

/** Resolves undefined on every failure path. */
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
