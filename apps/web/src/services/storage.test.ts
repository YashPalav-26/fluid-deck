/**
 * The storage readout is pure arithmetic and copy, so it is pinned here without
 * a browser: a threshold that drifts would change what the user is told.
 */
import { describe, expect, it } from "vitest";
import {
  formatBytes,
  isQuotaError,
  describeWriteFailure,
  readStorageEstimate,
  STORAGE_GUARANTEE,
  STORAGE_STEPS,
  storageAdvice,
  storageLevel,
  storageRatio,
} from "./storage.ts";

describe("storageLevel", () => {
  it("reads the share of the quota against the two thresholds", () => {
    expect(storageLevel({ usage: 10, quota: 100 })).toBe("ok");
    expect(storageLevel({ usage: 79, quota: 100 })).toBe("ok");
    expect(storageLevel({ usage: 80, quota: 100 })).toBe("warning");
    expect(storageLevel({ usage: 94, quota: 100 })).toBe("warning");
    expect(storageLevel({ usage: 95, quota: 100 })).toBe("full");
    expect(storageLevel({ usage: 100, quota: 100 })).toBe("full");
    // Over-quota reads as full, never above 100%.
    expect(storageRatio({ usage: 200, quota: 100 })).toBe(1);
  });

  it("reads as unknown when the browser hides the numbers", () => {
    expect(storageLevel({ usage: null, quota: 100 })).toBe("unknown");
    expect(storageLevel({ usage: 10, quota: null })).toBe("unknown");
    expect(storageRatio({ usage: 10, quota: 0 })).toBeNull();
  });
});

describe("formatBytes", () => {
  it("prints one unit with a sensible precision", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(999)).toBe("999 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(12 * 1024 * 1024)).toBe("12 MB");
    expect(formatBytes(1.2 * 1024 * 1024 * 1024)).toBe("1.2 GB");
    expect(formatBytes(null)).toBe("unknown");
  });
});

describe("storageAdvice", () => {
  it("changes the headline with the level and always names a way out", () => {
    expect(storageAdvice("ok").headline).toBe("There is room for new saves.");
    expect(storageAdvice("ok").detail).toBe("");
    expect(storageAdvice("warning").headline).toContain("nearly full");
    expect(storageAdvice("full").headline).toContain("full");
    expect(storageAdvice("full").detail).toContain("Nothing already saved is lost");
    expect(storageAdvice("unknown").headline).toContain("does not report");
    expect(STORAGE_STEPS.join(" ")).toContain("trash");
    expect(STORAGE_GUARANTEE).toContain("never deletes a resource");
  });
});

describe("quota failures", () => {
  it("recognises a quota error by name and leaves other errors alone", () => {
    expect(isQuotaError(Object.assign(new Error("full"), { name: "QuotaExceededError" }))).toBe(
      true,
    );
    expect(isQuotaError({ name: "NS_ERROR_DOM_QUOTA_REACHED" })).toBe(true);
    expect(isQuotaError(new Error("bad payload"))).toBe(false);
    expect(isQuotaError("quota")).toBe(false);

    expect(describeWriteFailure("Could not add the resource", { name: "QuotaExceededError" })).toBe(
      "Storage is full. Free space in Settings, then try again.",
    );
    expect(describeWriteFailure("Could not add the resource", new Error("bad"))).toBe(
      "Could not add the resource",
    );
  });
});

describe("readStorageEstimate", () => {
  it("passes the browser numbers through", async () => {
    const estimate = await readStorageEstimate({
      estimate: async () => ({ usage: 1024, quota: 4096 }),
      persisted: async () => true,
    });
    expect(estimate).toEqual({ usage: 1024, quota: 4096, persisted: true });
  });

  it("reads as unknown when an API is missing or rejects", async () => {
    expect(await readStorageEstimate({})).toEqual({ usage: null, quota: null, persisted: false });
    expect(
      await readStorageEstimate({
        estimate: async () => {
          throw new Error("private mode");
        },
      }),
    ).toEqual({ usage: null, quota: null, persisted: false });
    // A quota without a usage number is not a guessable share.
    expect(await readStorageEstimate({ estimate: async () => ({ quota: 4096 }) })).toMatchObject({
      usage: null,
      quota: 4096,
    });
  });
});
