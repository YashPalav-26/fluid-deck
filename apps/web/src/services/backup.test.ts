/**
 * The reminder is a promise about time, so the thresholds are pinned: 14 days and
 * 10 resources decide whether the user is nudged at all.
 */
import { describe, expect, it } from "vitest";
import {
  BACKUP_MIN_RESOURCES,
  BACKUP_STALE_DAYS,
  backupAgeDays,
  backupMessage,
  backupNeedsReminder,
  backupStatus,
} from "./backup.ts";

const NOW = Date.parse("2026-06-15T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

function daysAgo(days: number): string {
  return new Date(NOW - days * DAY).toISOString();
}

describe("backupStatus", () => {
  it("needs no backup below the resource threshold", () => {
    expect(backupStatus("", 0, NOW)).toBe("not-needed");
    expect(backupStatus("", BACKUP_MIN_RESOURCES - 1, NOW)).toBe("not-needed");
  });

  it("reads never when the library is large and no backup exists", () => {
    expect(backupStatus("", BACKUP_MIN_RESOURCES, NOW)).toBe("never");
    expect(backupStatus(undefined, 50, NOW)).toBe("never");
    // An unreadable timestamp is treated as no backup, never as recent.
    expect(backupStatus("not a date", 50, NOW)).toBe("never");
  });

  it("reads stale past 14 days and recent inside it", () => {
    expect(backupStatus(daysAgo(BACKUP_STALE_DAYS), 50, NOW)).toBe("recent");
    expect(backupStatus(daysAgo(BACKUP_STALE_DAYS + 1), 50, NOW)).toBe("stale");
    expect(backupStatus(daysAgo(13), 50, NOW)).toBe("recent");
    expect(backupStatus(daysAgo(15), 50, NOW)).toBe("stale");
  });

  it("reports the age in whole days", () => {
    expect(backupAgeDays("", NOW)).toBeNull();
    expect(backupAgeDays("garbage", NOW)).toBeNull();
    expect(backupAgeDays(daysAgo(3), NOW)).toBe(3);
    // A clock that moved backwards is not a negative age.
    expect(backupAgeDays(new Date(NOW + DAY).toISOString(), NOW)).toBe(0);
  });
});

describe("backupMessage", () => {
  it("names the state in one sentence", () => {
    expect(backupMessage("never")).toContain("have not exported a backup");
    expect(backupMessage("stale", 20)).toContain("20 days");
    expect(backupMessage("recent", 2)).toContain("2 days");
    expect(backupMessage("not-needed")).toContain("optional");
  });

  it("reminds only for never and stale", () => {
    expect(backupNeedsReminder("never")).toBe(true);
    expect(backupNeedsReminder("stale")).toBe(true);
    expect(backupNeedsReminder("recent")).toBe(false);
    expect(backupNeedsReminder("not-needed")).toBe(false);
  });
});
