import {
  ALARM_NAME,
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
  removeSavedCaptures,
  toPopupCaptureResult,
} from "@fluid-deck/extension-core";
import { detectResourceType, isGitHubRepoLike, parseGitHubUrl } from "@fluid-deck/core";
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
import { extractArticleFromTab } from "../src/article-injection.ts";
import type { ScriptPublicPath } from "wxt/utils/inject-script";

/** MV3 worker: reconciles the durable outbox and delivers through the bridge transport; triggers share captureTab(). */

const STORAGE_KEY = OUTBOX_STORAGE_KEY;

/** Bridge origins: dev origins plus optional stored PWA origin, refreshed on reconcile and storage changes. */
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

/** Internal liveness probe; a resolved sendMessage means a relay receiver is listening. */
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

/** Outbox-exit registries let the popup classify pages after their outbox record is gone. */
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

/** Drop stale saved entries for pages removed from the library. */
async function forgetSavedCaptures(urls: readonly string[]): Promise<void> {
  const existing = await loadRegistry<SavedCaptureEntry>(SAVED_CAPTURES_STORAGE_KEY);
  const next = removeSavedCaptures(urls, existing);
  // Nothing matched: skip the write so the popup is not woken for no change.
  if (next.length === existing.length) return;
  await persistRegistry(SAVED_CAPTURES_STORAGE_KEY, next);
}

/** Collections synced from the app; empty cache means the popup keeps the default collection. */
async function persistCollections(message: unknown): Promise<void> {
  const parsed = collectionsPayloadSchema.safeParse(
    (message as { payload?: unknown } | null)?.payload,
  );
  if (!parsed.success) return;
  await persistRegistry(COLLECTIONS_STORAGE_KEY, parsed.data.collections);
}

/** The saved registry is a local cache; on each handshake ask the library which pages still exist. */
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

/** Bridge relay manifest files; skip the <all_urls> capture entry. */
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

/** Re-inject the bridge relay after an extension reload drops the content-script context. */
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

/** One delivery hop; on a rejected send restore the relay and retry once inside the same attempt. */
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

/** After a worker restart, rediscover app tabs and re-inject the relay where needed. */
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
        // No deliverable tab; a stale target would only add failed attempts.
        transport.forgetTab(tab.id);
      }
    }
  } catch (error) {
    console.info("[Fluid Deck] bridge: app tab discovery skipped (%o)", error);
  }
  return reachable;
}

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

/** Context-menu item id and command id; `wxt.config.ts` declares the command. */
export const SAVE_MENU_ID = "fluid-deck:save-page";
export const SAVE_COMMAND = "save-current-tab";

/** Shared capture entry for all triggers; MV3 workers lack DOMParser, so metadata comes from the content script. */
/** Viewport thumbnail; any failure means no thumbnail, never a failed save. */
async function captureThumbnailFor(target: {
  url: string;
  tabId?: number;
}): Promise<string | undefined> {
  if (target.tabId === undefined) return undefined;
  if (isGitHubRepoLike(parseGitHubUrl(target.url))) return undefined;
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

/** Capture content-script manifest files. */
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

/** Live metadata with inject-and-retry for tabs opened before this extension load; article text only on full capture. */
async function extractForCapture(
  target: {
    url: string;
    tabId?: number;
  },
  options: { includeArticle?: boolean } = {},
): Promise<CaptureMetadata> {
  const metadata = await extractMetadataFromTab(target, {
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
  if (options.includeArticle === false || target.tabId === undefined) return metadata;
  const article = await extractArticleFromTab(target.tabId, {
    executeScript: (details) =>
      browser.scripting.executeScript({
        target: details.target,
        files: details.files as ScriptPublicPath[],
      }) as Promise<Array<{ result?: unknown }>>,
  });
  if (article === null) return metadata;
  return {
    ...metadata,
    ...article,
    siteName: metadata.siteName ?? article.siteName,
  };
}

let lastCapture: CaptureResult | undefined;

/** Accepted means durable, never saved; the web app's ACK is surfaced separately. */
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

export async function captureTab(
  tab: { id?: number; url?: string } | undefined,
  trigger: CaptureTrigger,
  overrides?: CaptureOverrides,
): Promise<CaptureResult> {
  const result = await captureService.capture({
    url: tab?.url,
    tabId: tab?.id,
    trigger,
    overrides,
  });
  lastCapture = result;
  reportCapture(result);
  return result;
}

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

/** Popup messages must come from extension pages (no tab, or chrome-extension://<id>/); web pages never qualify. */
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

function isPopupRequest(
  message: unknown,
  type: string,
  sender: { id?: string; tab?: { url?: string } | null },
): boolean {
  if ((message as { type?: unknown } | null)?.type !== type) return false;
  return isExtensionPage(sender);
}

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

/** Live viewport preview; captureVisibleTab only works in the worker while the tab is active, so failures degrade to no thumbnail. */
async function handlePopupPreview(request: {
  tabId?: number;
}): Promise<{ thumbnail?: string; detectedType?: string }> {
  const tabId = typeof request.tabId === "number" ? request.tabId : undefined;
  if (tabId === undefined) return {};
  try {
    const tab = await browser.tabs.get(tabId);
    const thumbnail = isGitHubRepoLike(parseGitHubUrl(tab.url ?? ""))
      ? undefined
      : await capturePageThumbnail(
          { tabId, windowId: tab.windowId },
          {
            captureVisibleTab: (windowId, options) =>
              browser.tabs.captureVisibleTab(windowId, {
                format: "jpeg",
                quality: options.quality,
              }),
            sendToTab: (id, message) => browser.tabs.sendMessage(id, message),
          },
        );
    // The popup shows the detected type; metadata failure omits the chip but the capture still works.
    let detectedType: string | undefined;
    try {
      const metadata = await extractForCapture(
        { url: tab.url ?? "", tabId },
        { includeArticle: false },
      );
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

/** Bridge reachability; tabs are rediscovered on every answer so a restarted worker tells the truth. */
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

/** Menus are browser-persisted; removeAll-first and consuming runtime.lastError keeps registration idempotent. */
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

export async function onAlarmWake(name: string): Promise<void> {
  if (name !== ALARM_NAME) return;
  await outbox.restore();
  await discoverAppTabs();
  const queue = outbox.queue();
  reconcileAlarm();
  console.info(`[Fluid Deck] outbox alarm woke; ${queue.length} record(s) pending`);
  if (queue.length > 0) await outbox.tick();
}

/** Background re-validates relay messages before touching outbox state; sender.tab.id is browser-provided. */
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
        // "saved" entry written only after the ack that follows the Dexie commit.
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

/** Test/diagnostics surface on the service worker global, never reachable from a page. */
export interface FluidDeckTestApi {
  outbox: OutboxMachine;
  transport: BridgeTransport;
  reconcile: () => Promise<void>;
  enqueue: (entry: OutboxEntry) => Promise<void>;
  tick: () => Promise<void>;
  queue: () => OutboxRecord[];
  /** Run the real trigger handler against the active tab or a known tab. */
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
  // Context menu supplies the clicked tab; no tabs permission or extra query.
  // Install/update drops content-script contexts; re-inject the bridge and drain so open app tabs work without reload.
  browser.runtime.onInstalled.addListener(() => {
    void registerContextMenus();
    void reconcile();
  });
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== SAVE_MENU_ID) return;
    void captureTab(tab, "context-menu").catch(() => undefined);
  });
  // Keyboard command (Ctrl+Shift+S / ⌘⇧S, declared in the manifest).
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
