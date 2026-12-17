/** Retention input is user-typed, so `0` must survive as a real window instead of falling back. */
import { DEFAULT_PURGE_RETENTION_DAYS } from "./constants.ts";

export function parsePurgeRetentionDays(
  raw: unknown,
  fallback: number = DEFAULT_PURGE_RETENTION_DAYS,
): number {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw >= 0 ? raw : fallback;
  }
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return fallback;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : fallback;
}
