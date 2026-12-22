/** Popup controller: renders from durable state and paints the shell before slow work; failures never block a save. */
import {
  COLLECTIONS_STORAGE_KEY,
  FAILED_CAPTURES_STORAGE_KEY,
  OUTBOX_STORAGE_KEY,
  POPUP_BRIDGE_STATUS_MESSAGE,
  POPUP_CAPTURE_MESSAGE,
  POPUP_PREVIEW_MESSAGE,
  SAVED_CAPTURES_STORAGE_KEY,
  acceptedCaptureNotice,
  collectionOptions,
  derivePageCaptureStatus,
  domainCoverStyle,
  duplicateDecision,
  monogramFor,
  saveButtonState,
  summarizeOutbox,
  type CaptureOverrides,
  type CollectionSummary,
  type FailedCaptureEntry,
  type OutboxRecord,
  type PageCaptureStatus,
  type SavedCaptureEntry,
} from "@fluid-deck/extension-core/popup";
import {
  APP_ORIGINS,
  CUSTOM_ORIGIN_STORAGE_KEY,
  normalizeAppOrigin,
  resolveAppOrigins,
  urlPatternsFor,
} from "../../src/bridge-config.ts";
import { shouldSaveOnEnter } from "../../src/popup-keyboard.ts";

interface TabLike {
  id?: number;
  url?: string;
  title?: string;
  favIconUrl?: string;
}

interface PopupState {
  activeTab: TabLike | undefined;
  activeTabResolved: boolean;
  records: OutboxRecord[];
  saved: SavedCaptureEntry[];
  failed: FailedCaptureEntry[];
  collections: CollectionSummary[];
  storageFailed: boolean;
  submitting: boolean;
  submitted: boolean;
  titleDirty: boolean;
  tags: string[];
  /** One line about an accepted capture; cleared once the truth arrives. */
  notice: string | undefined;
  buttonOpensApp: boolean;
  closing: boolean;
}

const state: PopupState = {
  activeTab: undefined,
  activeTabResolved: false,
  records: [],
  saved: [],
  failed: [],
  collections: [],
  storageFailed: false,
  submitting: false,
  submitted: false,
  titleDirty: false,
  tags: [],
  notice: undefined,
  buttonOpensApp: false,
  closing: false,
};

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`[Fluid Deck] popup: #${id} is missing`);
  return element as T;
}

const els = {
  title: byId<HTMLInputElement>("page-title"),
  host: byId("page-host"),
  status: byId("status-region"),
  icon: byId("status-icon"),
  text: byId("status-text"),
  queue: byId("queue-summary"),
  form: byId<HTMLFormElement>("save-form"),
  save: byId<HTMLButtonElement>("save-button"),
  saveLabel: byId("save-label"),
  open: byId<HTMLButtonElement>("open-app"),
  bridge: byId("bridge-dot"),
  previewMedia: byId("preview-media"),
  previewImage: byId<HTMLImageElement>("preview-image"),
  previewMonogram: byId("preview-monogram"),
  favicon: byId<HTMLImageElement>("preview-favicon"),
  badge: byId("save-badge"),
  detectedType: byId("detected-type"),
  collection: byId<HTMLSelectElement>("collection-select"),
  tagPills: byId("tag-pills"),
  tagInput: byId<HTMLInputElement>("tag-input"),
  noteToggle: byId<HTMLButtonElement>("note-toggle"),
  note: byId<HTMLTextAreaElement>("note-field"),
  appOrigin: byId<HTMLInputElement>("app-origin"),
  appOriginSave: byId<HTMLButtonElement>("app-origin-save"),
  appOriginHint: byId<HTMLParagraphElement>("app-origin-hint"),
};

/** Status icons carry state beyond color; inline SVG only. */
const ICONS: Record<string, string> = {
  "not-captured":
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="6.25"/><path d="M8 5v3.5l2 1.5" stroke-linecap="round"/></svg>',
  queued:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2.5 5h11M2.5 8h11M2.5 11h7" stroke-linecap="round"/></svg>',
  spinner:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M8 1.5A6.5 6.5 0 1 1 1.5 8" stroke-linecap="round"/></svg>',
  saved:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  failed:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="6.25"/><path d="M8 4.75V9" stroke-linecap="round"/><circle cx="8" cy="11.25" r=".4" fill="currentColor" stroke="none"/></svg>',
};

function isRestrictedUrl(url: string | undefined): boolean {
  if (url === undefined) return true;
  try {
    const parsed = new URL(url);
    return !/^https?:$/.test(parsed.protocol);
  } catch {
    return true;
  }
}

function hostname(url: string | undefined): string {
  try {
    return new URL(url ?? "").hostname;
  } catch {
    return "";
  }
}

function secondsUntil(at: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((at - now) / 1000));
  if (seconds <= 0) return "moments";
  if (seconds < 60) return `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

const STATUS_TEXT: Record<PageCaptureStatus["kind"], string> = {
  "not-captured": "Not saved yet",
  queued: "Queued — waiting to be saved",
  saving: "Saving…",
  retrying: "Can’t reach the app — will retry",
  saved: "Saved",
  failed: "Couldn’t save this page",
};

function describeStatus(status: PageCaptureStatus, now: number): string {
  switch (status.kind) {
    case "queued":
      return status.position > 1
        ? `Queued (#${status.position}) — not yet saved`
        : STATUS_TEXT.queued;
    case "retrying": {
      const base = `Can’t reach the app — retrying (attempt ${status.attempts + 1})`;
      if (status.nextRetryAt !== undefined && status.nextRetryAt > now)
        return `${base} in ${secondsUntil(status.nextRetryAt, now)}`;
      return base;
    }
    case "failed":
      return status.code !== undefined
        ? `Couldn’t save this page (${status.code})`
        : STATUS_TEXT.failed;
    case "saved":
      return STATUS_TEXT.saved;
    default:
      return STATUS_TEXT[status.kind];
  }
}

const ICON_FOR_KIND: Record<PageCaptureStatus["kind"], string> = {
  "not-captured": "not-captured",
  queued: "queued",
  saving: "spinner",
  retrying: "spinner",
  saved: "saved",
  failed: "failed",
};

function canCapture(): boolean {
  if (state.storageFailed) return false;
  const url = state.activeTab?.url;
  return state.activeTab?.id !== undefined && !isRestrictedUrl(url);
}

function currentStatus(): PageCaptureStatus {
  if (state.storageFailed) return { kind: "failed", reason: "storage-unavailable" };
  if (state.activeTab !== undefined && isRestrictedUrl(state.activeTab.url)) {
    return { kind: "not-captured" };
  }
  return derivePageCaptureStatus({
    pageUrl: state.activeTab?.url,
    records: state.records,
    saved: state.saved,
    failed: state.failed,
  });
}

function renderStatus(status: PageCaptureStatus, now: number): void {
  els.status.dataset.kind = status.kind;
  els.icon.dataset.icon = ICON_FOR_KIND[status.kind];
  els.icon.innerHTML = ICONS[ICON_FOR_KIND[status.kind]] ?? "";
  // The ACK (saved), a permanent failure or a retry state is the truth; a
  // queued notice must not mask it.
  if (status.kind === "saved" || status.kind === "failed" || status.kind === "retrying") {
    state.notice = undefined;
  }
  els.text.textContent = state.notice ?? describeStatus(status, now);

  const decision = duplicateDecision(status);
  els.badge.textContent = decision.badge;
  els.badge.dataset.tone = decision.tone;
  els.badge.title = decision.duplicate ? "Already saved" : "Not saved yet";

  const button = saveButtonState(status, {
    submitted: state.submitted,
    blocked: !canCapture(),
  });
  els.save.disabled = button.disabled;
  els.saveLabel.textContent = button.label;
  state.buttonOpensApp = button.openApp;
}

function renderQueue(): void {
  const counts = summarizeOutbox(state.records);
  const parts: string[] = [];
  if (counts.pending > 0) parts.push(`${counts.pending} waiting to be delivered`);
  if (counts.retrying > 0) parts.push(`${counts.retrying} retrying`);
  if (parts.length === 0) {
    els.queue.hidden = true;
    els.queue.textContent = "";
    return;
  }
  els.queue.hidden = false;
  els.queue.textContent = parts.join(" · ");
}

/** The collection options, default first. An unsynced list still offers one. */
function renderCollections(): void {
  const options = collectionOptions(state.collections);
  const previous = els.collection.value;
  els.collection.replaceChildren();
  for (const option of options) {
    const element = document.createElement("option");
    element.value = option.id;
    element.textContent = option.name;
    els.collection.append(element);
  }
  if (options.some((option) => option.id === previous)) els.collection.value = previous;
}

function renderTags(): void {
  els.tagPills.replaceChildren();
  for (const tag of state.tags) {
    const pill = document.createElement("span");
    pill.className = "popup__tag";
    const label = document.createElement("span");
    label.textContent = tag;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "popup__tag-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove tag ${tag}`);
    remove.addEventListener("click", () => {
      state.tags = state.tags.filter((item) => item !== tag);
      renderTags();
    });
    pill.append(label, remove);
    els.tagPills.append(pill);
  }
}

function render(): void {
  if (state.activeTabResolved && state.activeTab === undefined) {
    // No tab to capture from (e.g. a new-tab window): honest absence, not error.
    els.save.disabled = true;
    els.status.dataset.kind = "not-captured";
    els.icon.dataset.icon = "not-captured";
    els.icon.innerHTML = ICONS["not-captured"] ?? "";
    els.text.textContent = "No active tab to save";
    els.badge.textContent = "New";
    els.badge.dataset.tone = "neutral";
    renderQueue();
    return;
  }
  const status = currentStatus();
  if (state.activeTab !== undefined && isRestrictedUrl(state.activeTab.url)) {
    // Restricted pages (chrome://, the web store) can never be captured.
    els.status.dataset.kind = "not-captured";
    els.icon.dataset.icon = "not-captured";
    els.icon.innerHTML = ICONS["not-captured"] ?? "";
    els.text.textContent = "This page can’t be captured";
    els.save.disabled = true;
    els.saveLabel.textContent = "Save page";
    els.badge.textContent = "New";
    els.badge.dataset.tone = "neutral";
    renderQueue();
    return;
  }
  renderStatus(status, Date.now());
  renderQueue();
  if (state.submitted && status.kind === "saved") scheduleAutoClose();
}

/** Only the real popup closes itself; the e2e harness opens popup.html as a tab and must keep it open. */
async function isPopupWindow(): Promise<boolean> {
  try {
    const current = await browser.windows.getCurrent();
    return current?.type === "popup";
  } catch {
    return false;
  }
}

/** Close after a successful save once "Saved ✓" has been readable for a moment. */
function scheduleAutoClose(): void {
  if (state.closing) return;
  state.closing = true;
  void isPopupWindow().then((popup) => {
    if (!popup) return;
    setTimeout(() => window.close(), 700);
  });
}

async function readStorage(): Promise<void> {
  try {
    const stored = await browser.storage.local.get([
      OUTBOX_STORAGE_KEY,
      SAVED_CAPTURES_STORAGE_KEY,
      FAILED_CAPTURES_STORAGE_KEY,
      COLLECTIONS_STORAGE_KEY,
    ]);
    state.records = (stored[OUTBOX_STORAGE_KEY] as OutboxRecord[] | undefined) ?? [];
    state.saved = (stored[SAVED_CAPTURES_STORAGE_KEY] as SavedCaptureEntry[] | undefined) ?? [];
    state.failed = (stored[FAILED_CAPTURES_STORAGE_KEY] as FailedCaptureEntry[] | undefined) ?? [];
    const collections = stored[COLLECTIONS_STORAGE_KEY];
    state.collections = Array.isArray(collections) ? (collections as CollectionSummary[]) : [];
    state.storageFailed = false;
  } catch (error) {
    console.info("[Fluid Deck] popup storage read failed %o", error);
    state.storageFailed = true;
  }
}

function applyDomainCover(host: string): void {
  if (host === "") {
    els.previewMedia.style.backgroundImage = "";
    els.previewMonogram.hidden = true;
    return;
  }
  const cover = domainCoverStyle(host);
  els.previewMedia.style.backgroundImage = cover.backgroundImage;
  els.previewMonogram.textContent = monogramFor(host);
  els.previewMonogram.style.color = cover.color;
  els.previewMonogram.hidden = false;
}

/** The favicon only appears once it has actually decoded. */
async function applyFavicon(tab: TabLike): Promise<void> {
  const url = tab.favIconUrl;
  if (url === undefined || url === "") return;
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    return;
  }
  els.favicon.src = url;
  els.favicon.hidden = false;
}

let previewToken = 0;

/** Live viewport preview arrives whenever it lands; the domain gradient shows until then. */
async function loadPreview(tab: TabLike | undefined): Promise<void> {
  const tabId = tab?.id;
  if (tabId === undefined) return;
  const token = ++previewToken;
  try {
    const result = (await browser.runtime.sendMessage({
      type: POPUP_PREVIEW_MESSAGE,
      tabId,
    })) as { thumbnail?: string; detectedType?: string } | undefined;
    // Read-only type chip is independent of the screenshot, so preview failures keep it visible.
    if (token === previewToken && typeof result?.detectedType === "string") {
      els.detectedType.textContent = `Detected: ${result.detectedType}`;
      els.detectedType.hidden = false;
    }
    const thumbnail = result?.thumbnail;
    if (thumbnail === undefined || thumbnail === "") return;
    const image = new Image();
    image.src = thumbnail;
    try {
      await image.decode();
    } catch {
      return;
    }
    // A newer request already owns the card.
    if (token !== previewToken) return;
    els.previewImage.src = thumbnail;
    els.previewImage.dataset.loaded = "true";
  } catch (error) {
    console.info("[Fluid Deck] popup preview unavailable %o", error);
  }
}

/** The dot reflects the real bridge state, not a timer. */
async function loadBridgeStatus(): Promise<boolean> {
  const offline = () => {
    els.bridge.dataset.state = "offline";
    els.bridge.setAttribute("aria-label", "App bridge offline");
  };
  try {
    const result = (await browser.runtime.sendMessage({
      type: POPUP_BRIDGE_STATUS_MESSAGE,
    })) as { connected?: boolean } | undefined;
    if (result?.connected !== true) {
      offline();
      return false;
    }
    els.bridge.dataset.state = "connected";
    els.bridge.setAttribute("aria-label", "App bridge connected");
    return true;
  } catch {
    offline();
    return false;
  }
}

function syncTitleHeight(): void {
  els.title.style.height = "auto";
  els.title.style.height = `${els.title.scrollHeight}px`;
}

function applyTab(tab: TabLike | undefined): void {
  state.titleDirty = false;
  if (tab === undefined) {
    els.title.value = state.activeTabResolved ? "No active tab" : "Checking this tab…";
    els.title.disabled = state.activeTabResolved;
    syncTitleHeight();
    els.host.textContent = "";
    applyDomainCover("");
    els.favicon.hidden = true;
    return;
  }
  els.title.disabled = false;
  els.title.value = tab.title?.trim() ? tab.title : "Untitled page";
  syncTitleHeight();
  const host = hostname(tab.url);
  els.host.textContent = host;
  applyDomainCover(host);
  void applyFavicon(tab);
}

async function loadCustomOrigin(): Promise<string> {
  try {
    const stored = await browser.storage.local.get(CUSTOM_ORIGIN_STORAGE_KEY);
    const value = stored[CUSTOM_ORIGIN_STORAGE_KEY];
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

/** Request host permission before saving a PWA origin; declining stores nothing. */
async function saveCustomOrigin(): Promise<void> {
  const raw = els.appOrigin.value.trim();
  if (raw === "") {
    await browser.storage.local.set({ [CUSTOM_ORIGIN_STORAGE_KEY]: "" });
    els.appOriginHint.textContent = "Using the local app only.";
    return;
  }
  const origin = normalizeAppOrigin(raw);
  if (origin === null) {
    els.appOriginHint.textContent = "Enter an https URL, for example https://deck.example.com";
    return;
  }
  try {
    const granted = await browser.permissions.request({ origins: urlPatternsFor([origin]) });
    if (!granted) {
      els.appOriginHint.textContent = "Permission for that site was not granted.";
      return;
    }
  } catch {
    els.appOriginHint.textContent = "Could not request access to that site.";
    return;
  }
  await browser.storage.local.set({ [CUSTOM_ORIGIN_STORAGE_KEY]: origin });
  els.appOriginHint.textContent = `Captures can now reach ${origin}`;
}

/** Open the existing app tab or a new one; the outbox drains on the next handshake. */
async function openApp(): Promise<void> {
  try {
    const origins = resolveAppOrigins(await loadCustomOrigin());
    const patterns = urlPatternsFor(origins);
    const [existing] = await browser.tabs.query({ url: patterns });
    if (existing?.id !== undefined) {
      await browser.tabs.update(existing.id, { active: true });
      if (existing.windowId !== undefined) {
        await browser.windows.update(existing.windowId, { focused: true });
      }
    } else {
      const url = origins[0] ?? APP_ORIGINS[0];
      if (url === undefined) return;
      await browser.tabs.create({ url });
    }
  } catch (error) {
    console.info("[Fluid Deck] popup: could not open the app %o", error);
    return;
  }
  if (await isPopupWindow()) window.close();
}

async function triggerCapture(): Promise<void> {
  if (state.submitting) return;
  state.submitting = true;
  state.submitted = true;
  state.notice = undefined;
  try {
    const result = (await browser.runtime.sendMessage({
      type: POPUP_CAPTURE_MESSAGE,
      tabId: state.activeTab?.id,
      overrides: collectOverrides(),
    })) as { status?: string; errorMessage?: string } | undefined;
    // Rejected/failed results are surfaced immediately; accepted results are
    // confirmed only when the outbox record appears (storage listener below).
    if (result?.status === "accepted") {
      // Leave "Saving…" at once: the record is durable, so the popup says
      // where it went and, when the app is not open, offers the app tab.
      state.notice = acceptedCaptureNotice(await loadBridgeStatus());
      return;
    }
    if (result?.status === "failed" || result?.status === "rejected") {
      els.status.dataset.kind = "failed";
      els.icon.dataset.icon = "failed";
      els.icon.innerHTML = ICONS.failed ?? "";
      els.text.textContent =
        result.status === "failed"
          ? `Couldn’t save this page${result.errorMessage ? `: ${result.errorMessage}` : ""}`
          : "This page can’t be captured";
      els.saveLabel.textContent = "Save page";
    }
  } catch (error) {
    console.info("[Fluid Deck] popup capture message failed %o", error);
    // App/service worker unreachable: the queue already holds nothing new.
    els.status.dataset.kind = "failed";
    els.icon.dataset.icon = "failed";
    els.icon.innerHTML = ICONS.failed ?? "";
    els.text.textContent = "Fluid Deck isn’t responding — try again";
    els.saveLabel.textContent = "Save page";
  } finally {
    state.submitting = false;
    render();
  }
}

function collectOverrides(): CaptureOverrides {
  const overrides: CaptureOverrides = {};
  if (state.titleDirty) overrides.title = els.title.value;
  const collectionId = els.collection.value;
  if (collectionId !== "") overrides.collectionIds = [collectionId];
  if (state.tags.length > 0) overrides.tagNames = [...state.tags];
  const note = els.note.value.trim();
  if (note !== "") overrides.notes = note;
  return overrides;
}

/** e2e seam: popup.html opened as a tab would otherwise query itself. */
function setupSeam(): void {
  (window as unknown as Record<string, unknown>).__fluidDeckPopup = {
    readyMs: undefined as number | undefined,
    setActiveTab(tabLike: TabLike | undefined): void {
      state.activeTab = tabLike;
      state.activeTabResolved = true;
      void bootstrap();
    },
  };
}

async function bootstrap(): Promise<void> {
  // The e2e seam may have already resolved the active tab (including an
  // explicit "none"); a fresh tabs.query must not clobber it.
  if (state.activeTab === undefined && !state.activeTabResolved) {
    const queried = (await browser.tabs.query({ active: true, currentWindow: true }))[0] as TabLike;
    // The seam may have answered while the query was in flight.
    if (state.activeTab === undefined && !state.activeTabResolved) {
      state.activeTab = queried;
    }
  }
  state.activeTabResolved = true;
  applyTab(state.activeTab);
  render();
  // Everything below may be slow; the shell is already on screen.
  void readStorage().then(() => {
    renderCollections();
    render();
  });
  void loadPreview(state.activeTab);
  void loadBridgeStatus();
  void loadCustomOrigin().then((origin) => {
    if (origin !== "") els.appOrigin.value = origin;
  });
}

els.form.addEventListener("submit", (event) => {
  event.preventDefault();
  // The capture is already durable: the button now opens the app.
  if (state.buttonOpensApp) {
    void openApp();
    return;
  }
  void triggerCapture();
});

els.open.addEventListener("click", () => {
  void openApp();
});

els.appOriginSave.addEventListener("click", () => {
  void saveCustomOrigin();
});

els.title.addEventListener("input", () => {
  state.titleDirty = true;
  syncTitleHeight();
});

els.tagInput.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  // Enter adds the tag here; it must not save the page.
  event.preventDefault();
  const tag = els.tagInput.value.trim().slice(0, 200);
  els.tagInput.value = "";
  if (tag === "") return;
  if (state.tags.includes(tag)) return;
  state.tags.push(tag);
  renderTags();
});

els.noteToggle.addEventListener("click", () => {
  const open = els.note.hidden;
  els.note.hidden = !open;
  els.noteToggle.setAttribute("aria-expanded", String(open));
  els.noteToggle.textContent = open ? "– Remove note" : "+ Add note";
  if (open) els.note.focus();
});

// Keyboard-first: Enter saves from anywhere except the controls that need it.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  const target = event.target as HTMLElement | null;
  if (!shouldSaveOnEnter(target, { ctrlKey: event.ctrlKey, metaKey: event.metaKey })) return;
  event.preventDefault();
  if (state.buttonOpensApp) {
    void openApp();
    return;
  }
  void triggerCapture();
});

// The outbox or a registry changed (ACK arrived, retry scheduled, capture
// enqueued by any trigger): re-derive the view. One shared listener, no leaks.
browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  const relevant = [
    OUTBOX_STORAGE_KEY,
    SAVED_CAPTURES_STORAGE_KEY,
    FAILED_CAPTURES_STORAGE_KEY,
    COLLECTIONS_STORAGE_KEY,
  ].some((key) => key in changes);
  if (!relevant) return;
  void readStorage().then(() => {
    renderCollections();
    render();
  });
});

setupSeam();
void bootstrap();

// Open-to-ready: the shell has painted. The measurement is relative to the
// popup's own time origin, so it is the time the popup took to be usable.
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    const readyMs = Math.round(performance.now());
    document.documentElement.dataset.readyMs = String(readyMs);
    const seam = (window as unknown as Record<string, unknown>).__fluidDeckPopup as
      Record<string, unknown> | undefined;
    if (seam !== undefined) seam.readyMs = readyMs;
  });
});
