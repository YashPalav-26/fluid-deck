import {
  ALARM_NAME,
  ARCHIVE_SNAPSHOTS_STORAGE_KEY,
  BridgeTransport,
  COLLECTIONS_STORAGE_KEY,
  PROTOCOL,
  PROTOCOL_VERSION,
  OutboxMachine,
  OUTBOX_STORAGE_KEY,
  FAILED_CAPTURES_STORAGE_KEY,
  POPUP_BRIDGE_STATUS_MESSAGE,
  POPUP_CAPTURE_MESSAGE,
  POPUP_PREVIEW_MESSAGE,
  SAVED_CAPTURES_STORAGE_KEY,
  addFailedCapture,
  addSavedCapture,
  createAlarmAdapter,
  createCaptureService,
  effectiveDeadlineMs,
  collectionsPayloadSchema,
  libraryRemovedPayloadSchema,
  librarySettingsPayloadSchema,
  removeSavedCaptures,
  toPopupCaptureResult,
} from "@fluid-deck/extension-core";
import { detectResourceType } from "@fluid-deck/core";
import type {
  AlarmApi,
  CaptureMetadata,
  CaptureOverrides,
  CaptureResult,
  CaptureTrigger,
  FailedCaptureEntry,
  OutboxEntry,
  OutboxRecord,
  OutboxStorage,
  PopupCaptureResult,
  SavedCaptureEntry,
} from "@fluid-deck/extension-core";
import {
  APP_URL_PATTERNS,
  CUSTOM_ORIGIN_STORAGE_KEY,
  resolveAppOrigins,
  urlPatternsFor,
} from "../src/bridge-config.ts";
import { capturePageThumbnail } from "../src/capture-screenshot.ts";
import { extractMetadataFromTab } from "../src/capture-metadata.ts";
import type { ScriptPublicPath } from "wxt/utils/inject-script";

/**
 * EXT-001 + EXT-004 — MV3 lifecycle and the production bridge transport.
 *
 * The durable outbox is reconciled on every worker start; the transport turns
 * the queue head into a `capture.deliver` envelope addressed to a live app tab.
 * Attempts, ACK timeouts, backoff, FIFO and durable state all remain in
 * `OutboxMachine`. The transport owns only the hop-1 registry and envelope
 * direction — it is not a second queue and never schedules retries itself.
 *
 * When no app tab is reachable the machine's attempt resolves `"timeout"`,
 * the record stays durable, and the alarm wakes the worker again. Nothing is
 * dropped and nothing is delivered early.
 *
 * EXT-005 adds the two approved triggers (context menu, keyboard command).
 * Both call the single `captureTab()` path — there is no second pipeline.
 */

const STORAGE_KEY = OUTBOX_STORAGE_KEY;

/**
 * Bridge origins for this worker: the two dev origins plus the optional
 * user-configured PWA origin. Refreshed from storage on every reconcile and on
 * a storage change, so a saved origin takes effect without a reload.
 */
let appPatterns: string[] = [...APP_URL_PATTERNS];

async function refreshAppPatterns(): Promise<string[]> {
  try {
    const stored = await browser.storage.local.get(CUSTOM_ORIGIN_STORAGE_KEY);
    const custom = stored[CUSTOM_ORIGIN_STORAGE_KEY];
    appPatterns = urlPatternsFor(resolveAppOrigins(typeof custom === "string" ? custom : null));
  } catch {
    appPatterns = [...APP_URL_PATTERNS];
  }
  return appPatterns;
}

/**
 * Internal liveness probe — never a bridge protocol message. The relay ignores
 * the type (it parses only `capture.deliver` / `library.verify`) and answers
 * nothing, so a resolved `tabs.sendMessage` means "a receiver is listening".
 */
const BRIDGE_PING_MESSAGE = "fluiddeck:bridge:ping";

const storageAdapter: OutboxStorage = {
  async load() {
    const stored = await browser.storage.local.get(STORAGE_KEY);
    return (stored[STORAGE_KEY] as OutboxRecord[] | undefined) ?? [];
  },
  async save(records) {
    await browser.storage.local.set({ [STORAGE_KEY]: records });
  },
};

/**
 * EXT-006 - the two outbox-exit registries. When a record leaves the outbox
 * (ACK after the web commit, or a permanent nack), a small durable entry is
 * kept so the popup can still classify that page after the record is gone.
 * It derives nothing for delivery and is never the capture path's authority.
 */
async function loadRegistry<T>(key: string): Promise<T[]> {
  try {
    const stored = await browser.storage.local.get(key);
    const value = stored[key];
    return Array.isArray(value) ? (value as T[]) : [];
  } catch {
    return [];
  }
}

async function persistRegistry<T>(key: string, entries: T[]): Promise<void> {
  try {
    await browser.storage.local.set({ [key]: entries });
  } catch (error) {
    console.info("[Fluid Deck] popup registry write skipped (%s) %o", key, error);
  }
}

/** Called only after `outbox.handleAck` resolved for a validated ack. */
async function rememberSavedCapture(entry: SavedCaptureEntry): Promise<void> {
  await persistRegistry(
    SAVED_CAPTURES_STORAGE_KEY,
    addSavedCapture(entry, await loadRegistry<SavedCaptureEntry>(SAVED_CAPTURES_STORAGE_KEY)),
  );
}

/** Called only after a validated permanent nack removed the record. */
async function rememberFailedCapture(entry: FailedCaptureEntry): Promise<void> {
  await persistRegistry(
    FAILED_CAPTURES_STORAGE_KEY,
    addFailedCapture(entry, await loadRegistry<FailedCaptureEntry>(FAILED_CAPTURES_STORAGE_KEY)),
  );
}

/**
 * The web app removed these pages from the library, so the popup's "saved"
 * entry for them is no longer true. Only the registry is touched: the outbox
 * and the capture path are unaffected.
 */
async function forgetSavedCaptures(urls: readonly string[]): Promise<void> {
  const existing = await loadRegistry<SavedCaptureEntry>(SAVED_CAPTURES_STORAGE_KEY);
  const next = removeSavedCaptures(urls, existing);
  // Nothing matched: skip the write so the popup is not woken for no change.
  if (next.length === existing.length) return;
  await persistRegistry(SAVED_CAPTURES_STORAGE_KEY, next);
}

/**
 * The collection list the web app syncs. The popup offers real destinations
 * from this cache; an app that sends none leaves the cache empty and the
 * popup keeps the default collection.
 */
async function persistCollections(message: unknown): Promise<void> {
  const parsed = collectionsPayloadSchema.safeParse(
    (message as { payload?: unknown } | null)?.payload,
  );
  if (!parsed.success) return;
  await persistRegistry(COLLECTIONS_STORAGE_KEY, parsed.data.collections);
}

/** Mirrors the web app's archive preference into extension storage for the popup. */
async function persistSettings(message: unknown): Promise<void> {
  const parsed = librarySettingsPayloadSchema.safeParse(
    (message as { payload?: unknown } | null)?.payload,
  );
  if (!parsed.success) return;
  await browser.storage.local.set({
    [ARCHIVE_SNAPSHOTS_STORAGE_KEY]: parsed.data.archiveSnapshotsEnabled,
  });
}

/** Default for context-menu, keyboard and popup captures when no override exists. */
async function readArchiveSnapshotsEnabled(): Promise<boolean> {
  try {
    const stored = await browser.storage.local.get(ARCHIVE_SNAPSHOTS_STORAGE_KEY);
    return stored[ARCHIVE_SNAPSHOTS_STORAGE_KEY] === true;
  } catch {
    return false;
  }
}

/**
 * The "saved" registry is a local note; the library is the authority. On every
 * app-tab handshake the extension asks which remembered pages are still there,
 * so bookmarks deleted earlier (or while the popup was closed) stop reading as
 * "Saved". The app answers with the same `library.removed` notice a fresh
 * deletion produces.
 */
async function reconcileLibraryRegistry(tabId: number): Promise<void> {
  const saved = await loadRegistry<SavedCaptureEntry>(SAVED_CAPTURES_STORAGE_KEY);
  const urls = [
    ...new Set(
      saved
        .map((entry) => entry.canonicalUrlHint ?? entry.url)
        .filter((url) => typeof url === "string" && url !== ""),
    ),
  ].slice(0, 40);
  if (urls.length === 0) return;
  try {
    await browser.tabs.sendMessage(tabId, {
      protocol: PROTOCOL,
      protocolVersion: PROTOCOL_VERSION,
      type: "library.verify",
      messageId: crypto.randomUUID(),
      captureId: crypto.randomUUID(),
      sentAt: Date.now(),
      senderRole: "extension",
      payload: { urls },
    });
  } catch {
    // The app tab is reloading or gone; the next handshake asks again.
  }
}

/** draft url/canonical for registry entries, read before the record leaves. */
function payloadFor(captureId: string): { url?: string; canonicalUrlHint?: string } | undefined {
  const record = outbox.queue().find((r) => r.captureId === captureId);
  if (!record) return undefined;
  const payload = record.payload as { url?: unknown; canonicalUrlHint?: unknown };
  return {
    url: typeof payload.url === "string" ? payload.url : undefined,
    canonicalUrlHint:
      typeof payload.canonicalUrlHint === "string" ? payload.canonicalUrlHint : undefined,
  };
}

/**
 * The bridge relay's built file list, read from the manifest so a rename
 * cannot leave a stale path behind. Two content scripts run in an app tab:
 * the capture relay (`<all_urls>`) and the bridge relay (exact app origins).
 * The `<all_urls>` entry is the capture one, so it is skipped.
 */
function bridgeContentScriptFiles(): string[] {
  try {
    const manifest = browser.runtime.getManifest();
    for (const entry of manifest.content_scripts ?? []) {
      const files = entry.js ?? [];
      if (files.length === 0) continue;
      const matches = entry.matches ?? [];
      if (matches.includes("<all_urls>")) continue;
      if (matches.some((pattern) => appPatterns.includes(pattern))) return [...files];
    }
  } catch {
    // No manifest means no recovery; delivery keeps retrying on its own.
  }
  return [];
}

/**
 * Restores the bridge relay in one tab (`chrome.scripting.executeScript`).
 *
 * Chrome destroys a content-script context when the extension is reloaded or
 * re-uploaded, while the app tab keeps running. `tabs.sendMessage` then fails
 * with "receiving end does not exist" until the user reloads the page — which
 * is exactly the loop the user saw. Injecting repairs the receiver without
 * user action; the relay re-reads its nonce from the tab's sessionStorage, so
 * the still-open page keeps the handshake it already had.
 */
async function injectBridgeRelay(tabId: number): Promise<boolean> {
  const files = bridgeContentScriptFiles();
  if (files.length === 0) {
    console.info("[Fluid Deck] bridge: no relay file in the manifest; tab %d left alone", tabId);
    return false;
  }
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      // Manifest paths are validated by Chrome; WXT brands the literal union
      // from `.wxt/types/paths.d.ts`, so the recovered list is bridged.
      files: files as ScriptPublicPath[],
    });
    console.info("[Fluid Deck] bridge: injected relay into tab %d (%o)", tabId, files);
    return true;
  } catch (error) {
    console.info("[Fluid Deck] bridge: injection into tab %d failed %o", tabId, error);
    return false;
  }
}

/** True when the tab answers, injecting the relay first when it does not. */
async function ensureBridgeRelay(tabId: number): Promise<boolean> {
  try {
    await browser.tabs.sendMessage(tabId, { type: BRIDGE_PING_MESSAGE });
    return true;
  } catch {
    // No receiver in this tab: the extension was reloaded under an open page.
  }
  if (!(await injectBridgeRelay(tabId))) return false;
  try {
    await browser.tabs.sendMessage(tabId, { type: BRIDGE_PING_MESSAGE });
    return true;
  } catch (error) {
    console.info(
      "[Fluid Deck] bridge: tab %d still has no receiver after injection %o",
      tabId,
      error,
    );
    return false;
  }
}

/**
 * One delivery hop. A tab that rejects the send has lost its receiver, so the
 * relay is restored and the same envelope is sent once more inside the same
 * outbox attempt — the user does not have to reload the tab, and the record
 * does not wait a whole backoff cycle for a problem the extension can fix.
 */
async function sendToAppTab(tabId: number, message: unknown): Promise<void> {
  try {
    await browser.tabs.sendMessage(tabId, message);
  } catch (error) {
    if (!(await injectBridgeRelay(tabId))) throw error;
    await browser.tabs.sendMessage(tabId, message);
  }
}

const transport = new BridgeTransport({ sendToTab: sendToAppTab });

const alarmApi: AlarmApi = {
  create(name, whenSec) {
    return browser.alarms.create(name, { when: whenSec });
  },
  clear(name) {
    return browser.alarms.clear(name);
  },
  getAll() {
    return browser.alarms
      .getAll()
      .then((alarms) => alarms.map((a) => ({ name: a.name, scheduledTime: a.scheduledTime ?? 0 })));
  },
};

const scheduler = createAlarmAdapter(alarmApi);

const outbox = new OutboxMachine({
  store: storageAdapter,
  deliver: (entry) => transport.deliver(entry),
  onSchedule: (deadlineMs) => {
    scheduler.scheduleAt(deadlineMs);
    // A zero deadline means the new head is ready *now* (pending, never
    // attempted). The alarm driver deliberately clears epoch-0 alarms, so
    // drain immediately instead of parking the queue until the next wake.
    if (deadlineMs === 0 && outbox.queue().length > 0) {
      setTimeout(() => void outbox.tick().catch(() => undefined), 0);
    }
  },
});

/** Re-arm the durable alarm from the head's effective deadline (retry OR ACK, whichever is next). */
function reconcileAlarm() {
  scheduler.reconcile(effectiveDeadlineMs(outbox.queue()[0], Date.now()));
}

/**
 * Worker restarts lose the in-memory ready registry but not the app tab or the
 * relay's nonce. Querying app tabs restores delivery targets without a new
 * handshake, and re-injects the relay where an extension reload left the tab
 * without one. Returns true when at least one app tab can take a delivery.
 */
async function discoverAppTabs(): Promise<boolean> {
  let reachable = false;
  try {
    const patterns = await refreshAppPatterns();
    const tabs = await browser.tabs.query({ url: patterns });
    console.info("[Fluid Deck] bridge: %d app tab(s) for %o", tabs.length, patterns);
    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      if (await ensureBridgeRelay(tab.id)) {
        transport.markCandidate(tab.id);
        reachable = true;
      } else {
        // Nothing can be delivered there; a stale target would only add a
        // failed attempt to every record.
        transport.forgetTab(tab.id);
      }
    }
  } catch (error) {
    console.info("[Fluid Deck] bridge: app tab discovery skipped (%o)", error);
  }
  return reachable;
}

/** Reconcile durable state on boot, then attempt the head if anything is queued. */
export async function reconcile(): Promise<void> {
  await outbox.restore();
  await discoverAppTabs();
  const queue = outbox.queue();
  reconcileAlarm();
  if (queue.length > 0) {
    console.info(
      `[Fluid Deck] outbox: ${queue.length} record(s) recovered (%o)`,
      queue.map((r) => ({ captureId: r.captureId, status: r.status, attempts: r.attempts })),
    );
    await outbox.tick();
  }
}

export { outbox, transport };

// ---------------------------------------------------------------------------
// EXT-005 — capture triggers
// ---------------------------------------------------------------------------

/** Context-menu item id and command id; `wxt.config.ts` declares the command. */
export const SAVE_MENU_ID = "fluid-deck:save-page";
export const SAVE_COMMAND = "save-current-tab";

/**
 * One capture path for every trigger. Metadata comes from the EXT-002 live-DOM
 * reader in the capture content script (an MV3 worker has no `DOMParser`, so
 * `extractMetadata(url)` cannot parse here); the draft is the canonical shared
 * schema; `outbox.enqueue` is the accepted boundary.
 */
/**
 * EXT-008 thumbnail for a capture. `windowId` is needed by
 * `captureVisibleTab`, which only captures the active tab of a given window. A
 * throw anywhere (including the tab already gone) means "no thumbnail", never a
 * failed save.
 */
async function captureThumbnailFor(target: {
  url: string;
  tabId?: number;
}): Promise<string | undefined> {
  if (target.tabId === undefined) return undefined;
  try {
    const tab = await browser.tabs.get(target.tabId);
    return await capturePageThumbnail(
      { tabId: target.tabId, windowId: tab.windowId },
      {
        captureVisibleTab: (windowId, options) =>
          browser.tabs.captureVisibleTab(windowId, { format: "jpeg", quality: options.quality }),
        sendToTab: (tabId, message) => browser.tabs.sendMessage(tabId, message),
      },
    );
  } catch (error) {
    console.info("[Fluid Deck] thumbnail: capture skipped %o", error);
    return undefined;
  }
}

const captureService = createCaptureService({
  extract: extractForCapture,
  captureThumbnail: captureThumbnailFor,
  enqueue: (entry) => outbox.enqueue(entry),
  queueDepth: () => outbox.queue().length,
});

/**
 * The capture content script's manifest files. WXT hashes nothing here (the
 * files are stable entrypoints), but the manifest stays the source of truth so
 * a rename cannot leave a stale path behind.
 */
function captureContentScriptFiles(): string[] {
  try {
    const manifest = browser.runtime.getManifest();
    for (const entry of manifest.content_scripts ?? []) {
      const files = entry.js ?? [];
      if (files.length > 0 && (entry.matches ?? []).includes("<all_urls>")) {
        return [...files];
      }
    }
  } catch {
    // A missing manifest is impossible at runtime; degrade to no recovery.
  }
  return [];
}

/**
 * EXT-002 metadata for the target tab. Missing, restricted or unresponsive
 * content scripts degrade to `fallbackMetadata` — the capture is still queued,
 * it just keeps the URL-derived title. A tab opened before this extension load
 * has no content script at all; `extractMetadataFromTab` injects it and retries,
 * so the page's real title/description/favicon is not lost.
 */
async function extractForCapture(target: {
  url: string;
  tabId?: number;
  archiveSnapshot?: boolean;
}): Promise<CaptureMetadata> {
  return extractMetadataFromTab(target, {
    sendMessage: (tabId, message) => browser.tabs.sendMessage(tabId, message),
    contentScriptFiles: captureContentScriptFiles,
    injectContentScript: async (tabId, files) => {
      await browser.scripting.executeScript({
        target: { tabId },
        // Manifest paths are validated by Chrome; WXT brands the literal union
        // from `.wxt/types/paths.d.ts`, so the recovered file list is bridged.
        files: files as ScriptPublicPath[],
      });
    },
  });
}

let lastCapture: CaptureResult | undefined;

/**
 * Truthful feedback only: `accepted` means durable, never "saved". The ACK
 * arrives later and is the web app's statement, surfaced by EXT-006.
 */
function reportCapture(result: CaptureResult): void {
  if (result.status === "accepted") {
    console.info("[Fluid Deck] capture accepted (%s) %o", result.trigger, {
      captureId: result.captureId,
      url: result.url,
      degradedMetadata: result.degraded,
      queueDepth: result.queueDepth,
    });
    return;
  }
  if (result.status === "rejected") {
    console.info("[Fluid Deck] capture skipped (%s): %s %o", result.trigger, result.reason, {
      url: result.url,
    });
    return;
  }
  console.error("[Fluid Deck] capture NOT queued (%s): outbox storage failure %o", result.trigger, {
    url: result.url,
    error: result.error,
  });
}

/** Captures one known tab (context menu supplies it; the command resolves it). */
export async function captureTab(
  tab: { id?: number; url?: string } | undefined,
  trigger: CaptureTrigger,
  overrides?: CaptureOverrides,
): Promise<CaptureResult> {
  const archiveSnapshot =
    typeof overrides?.archiveSnapshot === "boolean"
      ? overrides.archiveSnapshot
      : await readArchiveSnapshotsEnabled();
  const result = await captureService.capture({
    url: tab?.url,
    tabId: tab?.id,
    trigger,
    overrides,
    archiveSnapshot,
  });
  lastCapture = result;
  reportCapture(result);
  return result;
}

/** The tab id the popup passes with its request (its own tabs.query result). */
export async function captureTabById(
  tabId: number,
  overrides?: CaptureOverrides,
): Promise<PopupCaptureResult> {
  try {
    const tab = await browser.tabs.get(tabId);
    return toPopupCaptureResult(await captureTab(tab, "popup", overrides));
  } catch (error) {
    console.info("[Fluid Deck] popup capture: tab %d unreadable %o", tabId, error);
    return { status: "rejected", trigger: "popup", reason: "missing-url" };
  }
}

/**
 * EXT-006 — popup requests come only from extension-owned pages: an extension
 * page running as its own tab still reports `sender.tab`, so a valid request
 * is either a no-sender-tab extension page (the real popup) or a page under
 * `chrome-extension://<runtime.id>/`. A normal web page can never qualify.
 */
function isExtensionPage(sender: { id?: string; tab?: { url?: string } | null }): boolean {
  if (sender.id !== browser.runtime.id) return false;
  if (sender.tab === undefined || sender.tab === null) return true;
  const url = sender.tab.url;
  return typeof url === "string" && url.startsWith(`chrome-extension://${browser.runtime.id}/`);
}

function isPopupCaptureRequest(
  message: unknown,
  sender: { id?: string; tab?: { url?: string } | null },
): message is { tabId?: number; overrides?: CaptureOverrides } {
  if ((message as { type?: unknown } | null)?.type !== POPUP_CAPTURE_MESSAGE) return false;
  return isExtensionPage(sender);
}

/** Any other internal popup message: same sender rule, different payload. */
function isPopupRequest(
  message: unknown,
  type: string,
  sender: { id?: string; tab?: { url?: string } | null },
): boolean {
  if ((message as { type?: unknown } | null)?.type !== type) return false;
  return isExtensionPage(sender);
}

/** Resolves the background result for the popup (sanitized for rendering). */
async function handlePopupCapture(request: {
  tabId?: number;
  overrides?: CaptureOverrides;
}): Promise<PopupCaptureResult> {
  const tabId = typeof request.tabId === "number" ? request.tabId : undefined;
  if (tabId !== undefined) return captureTabById(tabId, request.overrides);
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return { status: "rejected", trigger: "popup", reason: "missing-url" };
  return captureTabById(tab.id, request.overrides);
}

/**
 * The popup's live viewport preview. The capture runs here, in the service
 * worker, because `captureVisibleTab` only works there — and it runs while
 * the target tab is still the active one. Every failure (a restricted page, a
 * tab that lost focus) resolves to "no thumbnail", and the popup falls back to
 * the domain gradient.
 */
async function handlePopupPreview(request: {
  tabId?: number;
}): Promise<{ thumbnail?: string; detectedType?: string }> {
  const tabId = typeof request.tabId === "number" ? request.tabId : undefined;
  if (tabId === undefined) return {};
  try {
    const tab = await browser.tabs.get(tabId);
    const thumbnail = await capturePageThumbnail(
      { tabId, windowId: tab.windowId },
      {
        captureVisibleTab: (windowId, options) =>
          browser.tabs.captureVisibleTab(windowId, { format: "jpeg", quality: options.quality }),
        sendToTab: (id, message) => browser.tabs.sendMessage(id, message),
      },
    );
    // M3 — the popup shows what Fluid Deck would classify this page as. A
    // metadata read failure simply omits the chip; the capture still works.
    let detectedType: string | undefined;
    try {
      const metadata = await extractForCapture({ url: tab.url ?? "", tabId });
      detectedType = detectResourceType({
        url: tab.url ?? "",
        ogType: metadata.ogType,
        twitterCard: metadata.twitterCard,
        siteName: metadata.siteName,
        hasArticleText: Boolean(metadata.articleText),
      }).type;
    } catch {
      detectedType = undefined;
    }
    return {
      ...(thumbnail === undefined ? {} : { thumbnail }),
      ...(detectedType === undefined ? {} : { detectedType }),
    };
  } catch (error) {
    console.info("[Fluid Deck] popup preview: capture skipped %o", error);
    return {};
  }
}

/**
 * Whether the web app is reachable right now. The app tabs are rediscovered
 * on every answer, so a worker that was suspended still reports the truth.
 */
async function handlePopupBridgeStatus(): Promise<{ connected: boolean }> {
  return { connected: await discoverAppTabs() };
}

/** Keyboard command path: the command event carries no tab, so resolve the active one. */
export async function captureActiveTab(trigger: CaptureTrigger): Promise<CaptureResult> {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    return await captureTab(tab, trigger);
  } catch (error) {
    console.info("[Fluid Deck] capture skipped (%s): no readable active tab %o", trigger, error);
    const result: CaptureResult = { status: "rejected", trigger, reason: "missing-url" };
    lastCapture = result;
    return result;
  }
}

/**
 * Menus are browser-persisted, so this only needs to run on install/update.
 * `removeAll` first keeps it idempotent, but only the callback form guarantees
 * the removal finished before `create` runs (the promise form is Chrome 123+).
 * Reading `runtime.lastError` inside the create callback marks a duplicate-id
 * result as handled, so MV3 never reports it as an unchecked runtime error.
 */
export async function registerContextMenus(): Promise<void> {
  try {
    await new Promise<void>((resolve) => {
      browser.contextMenus.removeAll(() => {
        browser.contextMenus.create(
          {
            id: SAVE_MENU_ID,
            title: "Save to Fluid Deck",
            contexts: ["page"],
          },
          () => {
            void browser.runtime.lastError;
            resolve();
          },
        );
      });
    });
  } catch (error) {
    console.info("[Fluid Deck] capture: context menu registration skipped %o", error);
  }
}

/** Alarm wake: reload durable state, rediscover tabs, and attempt the head. */
export async function onAlarmWake(name: string): Promise<void> {
  if (name !== ALARM_NAME) return;
  await outbox.restore();
  await discoverAppTabs();
  const queue = outbox.queue();
  reconcileAlarm();
  console.info(`[Fluid Deck] outbox alarm woke; ${queue.length} record(s) pending`);
  if (queue.length > 0) await outbox.tick();
}

/**
 * Hop-2 → hop-1 routing. The relay already checked page origin, source and
 * nonce; background re-validates the envelope (role, version, payload) before
 * it can touch outbox state. `sender.tab.id` is browser-provided and cannot be
 * spoofed by the page.
 */
function routeIncoming(message: unknown, sender: { tab?: { id?: number } }): void {
  const tabId = sender.tab?.id;
  if (tabId === undefined) return;
  const type = (message as { type?: unknown } | null)?.type;

  if (type === "capture.ready") {
    if (transport.markReady(tabId, message)) {
      void outbox.tick().catch(() => undefined);
      void reconcileLibraryRegistry(tabId).catch(() => undefined);
    }
    return;
  }

  if (type === "capture.ack") {
    const route = transport.routeAck(tabId, message);
    if (!route) return;
    // Always mirror the ack into the outbox: the transport may already have
    // resolved the delivery promise, but a late ack must still clear the row.
    const draft = payloadFor(route.captureId);
    void outbox
      .handleAck(route.captureId)
      .then(() => {
        // EXT-006: "saved" registry entry, written only after the ack that
        // only exists because the Dexie transaction committed.
        if (draft)
          void rememberSavedCapture({
            captureId: route.captureId,
            url: draft.url ?? "",
            canonicalUrlHint: draft.canonicalUrlHint,
            savedAt: Date.now(),
          });
      })
      .catch(() => undefined);
    return;
  }

  if (type === "library.collections") {
    void persistCollections(message).catch(() => undefined);
    return;
  }

  if (type === "library.settings") {
    void persistSettings(message).catch(() => undefined);
    return;
  }

  if (type === "library.removed") {
    const payload = libraryRemovedPayloadSchema.safeParse(
      (message as { payload?: unknown } | null)?.payload,
    );
    if (!payload.success) return;
    void forgetSavedCaptures(payload.data.urls).catch(() => undefined);
    return;
  }

  if (type === "capture.nack") {
    const route = transport.routeNack(tabId, message);
    if (!route?.permanent) return;
    const draft = payloadFor(route.captureId);
    void outbox
      .handleNack(route.captureId, true)
      .then(() => {
        if (draft)
          void rememberFailedCapture({
            captureId: route.captureId,
            url: draft.url,
            code: route.code,
            at: Date.now(),
          });
      })
      .catch(() => undefined);
  }
}

/**
 * Internal test/diagnostics surface (service-worker global only — never
 * reachable from a page). EXT-006 reads the same outbox; the Playwright
 * bridge test enqueues through it without adding capture triggers early.
 */
export interface FluidDeckTestApi {
  outbox: OutboxMachine;
  transport: BridgeTransport;
  reconcile: () => Promise<void>;
  enqueue: (entry: OutboxEntry) => Promise<void>;
  tick: () => Promise<void>;
  queue: () => OutboxRecord[];
  /** EXT-005: run the real trigger handler against the active tab / a known tab. */
  captureActiveTab: (trigger: CaptureTrigger) => Promise<CaptureResult>;
  captureTab: (
    tab: { id?: number; url?: string } | undefined,
    trigger: CaptureTrigger,
  ) => Promise<CaptureResult>;
  registerContextMenus: () => Promise<void>;
  lastCapture: () => CaptureResult | undefined;
}

declare global {
  var __fluidDeck: FluidDeckTestApi | undefined;
}

globalThis.__fluidDeck = {
  outbox,
  transport,
  reconcile,
  enqueue: (entry) => outbox.enqueue(entry),
  tick: () => outbox.tick(),
  queue: () => outbox.queue(),
  captureActiveTab,
  captureTab,
  registerContextMenus,
  lastCapture: () => lastCapture,
};

export default defineBackground(() => {
  console.info(`[Fluid Deck] background ready - ${PROTOCOL} v${PROTOCOL_VERSION}`);
  void browser.storage.local.set({ "fluid-deck:booted": Date.now() });

  // Reconcile durable state + alarm on every worker start.
  void reconcile();
  browser.runtime.onStartup.addListener(() => {
    void reconcile();
    // Menus normally persist across restarts; re-creating is idempotent
    // (`removeAll` first) and covers browsers that drop them.
    void registerContextMenus();
  });
  browser.alarms.onAlarm.addListener((alarm) => {
    void onAlarmWake(alarm.name);
  });
  browser.runtime.onMessage.addListener((message, sender) => {
    routeIncoming(message, sender);
    if (isPopupCaptureRequest(message, sender)) {
      // The returned promise is the popup's response (ext messaging).
      return handlePopupCapture(message);
    }
    if (isPopupRequest(message, POPUP_PREVIEW_MESSAGE, sender)) {
      return handlePopupPreview(message as { tabId?: number });
    }
    if (isPopupRequest(message, POPUP_BRIDGE_STATUS_MESSAGE, sender)) {
      return handlePopupBridgeStatus();
    }
    return undefined;
  });
  browser.tabs.onRemoved.addListener((tabId) => {
    transport.forgetTab(tabId);
  });
  // A saved PWA origin changes the bridge allowlist; rediscover tabs so the
  // new origin is picked up without reloading the extension.
  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !(CUSTOM_ORIGIN_STORAGE_KEY in changes)) return;
    void refreshAppPatterns().then(() => discoverAppTabs());
  });
  // EXT-005 — context menu: the browser supplies the tab that was clicked, so
  // no extra query (and no `tabs` permission) is needed.
  // An install or update is the moment Chrome drops every content-script
  // context. Re-injecting the bridge and draining the outbox here means an
  // already-open app tab works again without a manual page reload.
  browser.runtime.onInstalled.addListener(() => {
    void registerContextMenus();
    void reconcile();
  });
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== SAVE_MENU_ID) return;
    void captureTab(tab, "context-menu").catch(() => undefined);
  });
  // EXT-005 — keyboard command (`Ctrl+Shift+S` / `⌘⇧S`, declared in the manifest).
  browser.commands.onCommand.addListener((command) => {
    if (command !== SAVE_COMMAND) return;
    void captureActiveTab("command").catch(() => undefined);
  });
  // Navigation can invalidate a target without closing the tab. A fresh load
  // re-runs the content script and announces `capture.ready` again.
  browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== "loading" && changeInfo.url === undefined) return;
    const url = tab.url ?? "";
    if (appPatterns.some((pattern) => patternMatches(pattern, url))) {
      transport.markCandidate(tabId);
    } else {
      transport.forgetTab(tabId);
    }
  });
});

/** Minimal `origin/*` matcher for the exact allowlist (no wildcard domains). */
function patternMatches(pattern: string, url: string): boolean {
  return pattern.endsWith("/*") ? url.startsWith(pattern.slice(0, -1)) : url === pattern;
}
