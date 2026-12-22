import {
  READ_METADATA_MESSAGE,
  THUMBNAIL_ENCODINGS,
  THUMBNAIL_HEIGHT,
  THUMBNAIL_WIDTH,
  cropBox,
  qualityAt,
  readMetadataWhenReady,
  sanitizeThumbnail,
} from "@fluid-deck/extension-core";
import { COMPOSE_THUMBNAIL_MESSAGE } from "../src/capture-screenshot.ts";

/** Live-page helper: reads metadata and composes thumbnails on a DOM canvas because the MV3 worker has no DOM. */
const MAX_STEPS = 16;

async function composeThumbnail(dataUrl: unknown): Promise<string | undefined> {
  if (typeof dataUrl !== "string" || dataUrl === "") return undefined;

  const image = new Image();
  image.src = dataUrl;
  try {
    await image.decode();
  } catch {
    return undefined;
  }

  const box = cropBox(image.naturalWidth, image.naturalHeight);
  if (box === null) return undefined;

  const canvas = document.createElement("canvas");
  canvas.width = THUMBNAIL_WIDTH;
  canvas.height = THUMBNAIL_HEIGHT;
  const context = canvas.getContext("2d");
  if (context === null) return undefined;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, box.sx, box.sy, box.sw, box.sh, 0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT);

  for (let step = 0; step < MAX_STEPS; step += 1) {
    const quality = qualityAt(step);
    if (quality === undefined) return undefined;
    for (const type of THUMBNAIL_ENCODINGS) {
      try {
        // toDataURL encodes synchronously; the budget check is the sanitizer.
        const thumbnail = sanitizeThumbnail(canvas.toDataURL(type, quality));
        if (thumbnail !== undefined) return thumbnail;
      } catch {
        // Encoder refuses this type (or a tainted canvas): try the next.
      }
    }
  }
  return undefined;
}

export default defineContentScript({
  matches: ["<all_urls>"],
  // Register at document_start so a capture finds a receiver even while a slow SPA hydrates; metadata is read on message.
  runAt: "document_start",
  main() {
    browser.runtime.onMessage.addListener((message: unknown) => {
      const type = (message as { type?: unknown } | null)?.type;
      try {
        if (type === READ_METADATA_MESSAGE) {
          // Metadata only: Readability is injected on demand for a full capture, never on preview.
          return readMetadataWhenReady(document, location.href);
        }
        if (type === COMPOSE_THUMBNAIL_MESSAGE) {
          return composeThumbnail((message as { dataUrl?: unknown }).dataUrl);
        }
      } catch {
        // Unreadable document: the background falls back.
        return undefined;
      }
      return undefined;
    });
  },
});
