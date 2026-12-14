/**
 * Browser storage: how much room the library has, and what the app does when
 * that room runs out.
 *
 * Captured screenshots are the large rows (up to 45,000 encoded characters
 * each), so a large library can reach the origin quota. Dexie reports that as a
 * `QuotaExceededError`, which used to reach the user as a bare failed save.
 * Everything here is read-only: nothing in this module deletes data. The policy
 * is to keep every resource and tell the user what to free.
 */

export interface StorageEstimate {
  /** Bytes used by this origin, when the browser reports it. */
  usage: number | null;
  /** Bytes this origin may use, when the browser reports it. */
  quota: number | null;
  /** True when the browser promised to keep the data under disk pressure. */
  persisted: boolean;
}

/** At this share of the quota a save can start to fail; warn before it does. */
export const STORAGE_WARNING_RATIO = 0.8;
/** At this share a write is very likely to fail. */
export const STORAGE_FULL_RATIO = 0.95;

export type StorageLevel = "ok" | "warning" | "full" | "unknown";

/** Used share of the quota, or `null` when the browser does not report both. */
export function storageRatio(estimate: Pick<StorageEstimate, "usage" | "quota">): number | null {
  const { usage, quota } = estimate;
  if (usage === null || quota === null || quota <= 0) return null;
  return Math.min(1, Math.max(0, usage / quota));
}

export function storageLevel(estimate: Pick<StorageEstimate, "usage" | "quota">): StorageLevel {
  const ratio = storageRatio(estimate);
  if (ratio === null) return "unknown";
  if (ratio >= STORAGE_FULL_RATIO) return "full";
  if (ratio >= STORAGE_WARNING_RATIO) return "warning";
  return "ok";
}

/** Human units; one decimal below ten, none above it. */
export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return "unknown";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

/**
 * What the user can do, in the order that frees the most space for the least
 * risk. Purging trash is permanent, so it is named as such, not hidden.
 */
export const STORAGE_STEPS = [
  "Empty trash in the Danger zone below, or lower the retention days.",
  "Export a backup, then delete resources you no longer need.",
  "If saves keep failing, allow more storage for this site in your browser settings.",
] as const;

/** Fluid Deck never trades a resource for space; the user decides what goes. */
export const STORAGE_GUARANTEE =
  "Fluid Deck never deletes a resource to make room. A full library keeps every item it already has.";

export interface StorageAdvice {
  level: StorageLevel;
  headline: string;
  /** One line under the readout when the level is not "ok". */
  detail: string;
}

export function storageAdvice(level: StorageLevel): StorageAdvice {
  switch (level) {
    case "full":
      return {
        level,
        headline: "Storage is full for this site.",
        detail: "New saves can fail until you free space. Nothing already saved is lost.",
      };
    case "warning":
      return {
        level,
        headline: "Storage is nearly full.",
        detail: "Saves still work, but a large capture can fail. Free space when you can.",
      };
    case "unknown":
      return {
        level,
        headline: "This browser does not report storage use.",
        detail: "Space still applies. If a save fails, free space and try again.",
      };
    case "ok":
    default:
      return { level: "ok", headline: "There is room for new saves.", detail: "" };
  }
}

/**
 * A failed write caused by the origin quota, under any name a browser uses.
 * Dexie rethrows the IndexedDB error, so the name is the only stable signal.
 */
export function isQuotaError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("name" in error)) return false;
  return ["QuotaExceededError", "NS_ERROR_DOM_QUOTA_REACHED", "QuotaExceeded"].includes(
    String((error as { name: unknown }).name),
  );
}

/** Replaces a raw quota failure with the same wording the Settings screen uses. */
export function describeWriteFailure(fallback: string, error: unknown): string {
  return isQuotaError(error)
    ? "Storage is full. Free space in Settings, then try again."
    : fallback;
}

interface StorageApi {
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
  persisted?: () => Promise<boolean>;
  /** Present only in browsers that support `navigator.storage.persist()`. */
  persist?: () => Promise<boolean>;
}

/**
 * Asks the browser to keep this origin's data under disk pressure.
 *
 * Returns the persistence state after the call, so a browser that grants the
 * promise but reports "denied" reads as `false`. Unsupported browsers, private
 * mode and a rejected promise all read as `false`: asking for protection must
 * never fail boot.
 *
 * Chrome grants this silently for an installed or frequently used site; Firefox
 * may show its own prompt.
 */
export async function requestPersistentStorage(api?: StorageApi): Promise<boolean> {
  const storage = api ?? (typeof navigator === "undefined" ? undefined : navigator.storage);
  if (typeof storage?.persist !== "function") return false;
  try {
    const granted = await storage.persist();
    // `persist()` resolves true when granted; `persisted()` is the state the
    // Settings readout shows, so it is the one that decides.
    if (typeof storage.persisted === "function") {
      return await storage.persisted();
    }
    return granted === true;
  } catch {
    return false;
  }
}

/** Reads the browser's own numbers. A browser without the API reads as unknown. */
export async function readStorageEstimate(api?: StorageApi): Promise<StorageEstimate> {
  const storage = api ?? (typeof navigator === "undefined" ? undefined : navigator.storage);
  if (storage?.estimate === undefined) return { usage: null, quota: null, persisted: false };
  try {
    const estimate = await storage.estimate();
    const persisted = storage.persisted === undefined ? false : await storage.persisted();
    return {
      usage: typeof estimate.usage === "number" ? estimate.usage : null,
      quota: typeof estimate.quota === "number" ? estimate.quota : null,
      persisted,
    };
  } catch {
    // Private mode and locked-down browsers can reject the call.
    return { usage: null, quota: null, persisted: false };
  }
}
