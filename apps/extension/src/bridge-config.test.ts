/**
 * The bridge allowlist is exact-origin by design: the two dev origins are
 * always present, a custom PWA origin is opt-in and must be https, and nothing
 * widens the list by accident.
 */
import { describe, expect, it } from "vitest";
import {
  APP_ORIGINS,
  APP_URL_PATTERNS,
  isAllowedAppUrl,
  normalizeAppOrigin,
  resolveAppOrigins,
  urlPatternsFor,
} from "./bridge-config.ts";

describe("normalizeAppOrigin", () => {
  it("accepts an https origin and drops the path", () => {
    expect(normalizeAppOrigin("https://deck.example.com")).toBe("https://deck.example.com");
    expect(normalizeAppOrigin("https://deck.example.com/inbox?x=1#top")).toBe(
      "https://deck.example.com",
    );
  });

  it("rejects http, non-URLs and credentials", () => {
    expect(normalizeAppOrigin("http://deck.example.com")).toBeNull();
    expect(normalizeAppOrigin("not a url")).toBeNull();
    expect(normalizeAppOrigin("https://user:pass@deck.example.com")).toBeNull();
    expect(normalizeAppOrigin("")).toBeNull();
    expect(normalizeAppOrigin(null)).toBeNull();
  });
});

describe("resolveAppOrigins", () => {
  it("always includes the two dev origins", () => {
    expect(resolveAppOrigins(null)).toEqual([...APP_ORIGINS]);
  });

  it("appends a valid custom origin without duplicating it", () => {
    const origins = resolveAppOrigins("https://deck.example.com");
    expect(origins).toContain("https://deck.example.com");
    expect(origins).toHaveLength(APP_ORIGINS.length + 1);

    const again = resolveAppOrigins("https://deck.example.com/");
    expect(again).toHaveLength(APP_ORIGINS.length + 1);
  });

  it("ignores an invalid custom origin instead of widening the allowlist", () => {
    expect(resolveAppOrigins("http://insecure.example.com")).toEqual([...APP_ORIGINS]);
    expect(resolveAppOrigins("garbage")).toEqual([...APP_ORIGINS]);
  });
});

describe("urlPatternsFor / isAllowedAppUrl", () => {
  it("builds origin/* patterns", () => {
    expect(urlPatternsFor(["https://deck.example.com"])).toEqual(["https://deck.example.com/*"]);
    expect(APP_URL_PATTERNS).toContain("http://localhost:5199/*");
  });

  it("matches only exact origins", () => {
    const origins = resolveAppOrigins("https://deck.example.com");
    expect(isAllowedAppUrl(origins, "https://deck.example.com/inbox")).toBe(true);
    expect(isAllowedAppUrl(origins, "https://deck.example.com.evil.test/")).toBe(false);
    expect(isAllowedAppUrl(origins, "http://localhost:5199/")).toBe(true);
    expect(isAllowedAppUrl(origins, "https://other.example.com/")).toBe(false);
  });
});
