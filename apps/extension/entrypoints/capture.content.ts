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
import { extractReadableArticle } from "../src/article-extraction.ts";
import { createOfflineArchive } from "../src/html-archive.ts";

/**
 * EXT-005 / EXT-008 — live page helper.
 *
 * Runs where the DOM actually is, because an MV3 service worker has neither
 * `DOMParser` nor (in every browser) a canvas:
 *
 * - `READ_METADATA_MESSAGE` answers with the approved metadata fields (title,
 *   description, canonical, favicon, image) from `readMetadata`.
 * - `COMPOSE_THUMBNAIL_MESSAGE` is the thumbnail fallback: the background hands
 *   over the viewport data URL it captured, and this script crops and encodes it
 *   with a DOM canvas when `OffscreenCanvas` is unavailable.
 *
 * It never runs page code, never injects anything into the page, and returns
 * only a bounded data URL. `matches: ["<all_urls>"]` is the already-declared
 * host permission; restricted pages simply have no content script, and the
 * background degrades instead of failing.
 */
const MAX_STEPS = 16;

/**
 * Metadata plus optional reader extraction. Readability runs on a clone of the
 * live document and degrades to null on pages that are not articles, so the
 * metadata response shape is unchanged for non-article pages.
 */
async function readCaptureMetadata(options: { archiveSnapshot?: boolean } = {}) {
  const metadata = await readMetadataWhenReady(document, location.href);
  const article = extractReadableArticle(document);
  const base =
    article === null
      ? metadata
      : {
          ...metadata,
          ...article,
          siteName: metadata.siteName ?? article.siteName,
        };
  if (options.archiveSnapshot !== true) return base;
  const archive = createOfflineArchive(document);
  return { ...base, ...archive };
}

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
  // The listener must exist before the page is fully loaded: a capture can be
  // triggered while a slow SPA is still hydrating, and `document_start` is the
  // only injection point that guarantees a receiver. Metadata is read on the
  // message, so the DOM is already current by then.
  runAt: "document_start",
  main() {
    browser.runtime.onMessage.addListener((message: unknown) => {
      const type = (message as { type?: unknown } | null)?.type;
      try {
        if (type === READ_METADATA_MESSAGE) {
          // A brief hydration wait covers SPAs that set their title after load;
          // thumbnail composition stays a separate message and never gates this.
          return readCaptureMetadata({
            archiveSnapshot: (message as { archiveSnapshot?: unknown }).archiveSnapshot === true,
          });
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
