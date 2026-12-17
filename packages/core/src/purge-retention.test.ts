import { describe, expect, it } from "vitest";
import { DEFAULT_PURGE_RETENTION_DAYS } from "./constants.ts";
import { parsePurgeRetentionDays } from "./purge-retention.ts";

describe("parsePurgeRetentionDays", () => {
  it("falls back for blank, whitespace, null and undefined", () => {
    for (const raw of ["", "   ", null, undefined]) {
      expect(parsePurgeRetentionDays(raw)).toBe(DEFAULT_PURGE_RETENTION_DAYS);
    }
  });

  it("keeps 0 as a real retention window", () => {
    expect(parsePurgeRetentionDays(0)).toBe(0);
    expect(parsePurgeRetentionDays("0")).toBe(0);
  });

  it("accepts non-negative whole numbers", () => {
    expect(parsePurgeRetentionDays(1)).toBe(1);
    expect(parsePurgeRetentionDays(7)).toBe(7);
    expect(parsePurgeRetentionDays(30)).toBe(30);
    expect(parsePurgeRetentionDays("42")).toBe(42);
    expect(parsePurgeRetentionDays(" 12 ")).toBe(12);
  });

  it("rejects negative, decimal, non-finite and non-numeric input", () => {
    const invalid: unknown[] = [
      -5,
      "-5",
      3.5,
      "3.5",
      Infinity,
      -Infinity,
      NaN,
      "Infinity",
      "abc",
      true,
      {},
      [],
    ];
    for (const raw of invalid) {
      expect(parsePurgeRetentionDays(raw)).toBe(DEFAULT_PURGE_RETENTION_DAYS);
    }
  });

  it("uses a custom fallback for invalid input but not for a valid 0", () => {
    expect(parsePurgeRetentionDays("", 14)).toBe(14);
    expect(parsePurgeRetentionDays(-1, 14)).toBe(14);
    expect(parsePurgeRetentionDays(0, 14)).toBe(0);
  });
});
