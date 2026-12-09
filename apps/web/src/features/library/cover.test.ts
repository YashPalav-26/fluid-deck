/**
 * The fallback cover names the site. These tests pin the derivation rules:
 * a page title is preferred and its site suffix is dropped, a missing or
 * URL-shaped title becomes the domain word (`gpt.me` -> `GPT.me`).
 */
import { describe, expect, it } from "vitest";
import { brandLabelFor, siteNameFor } from "./cover.ts";

describe("siteNameFor", () => {
  it("uses the page's own words and drops the site suffix", () => {
    expect(siteNameFor("APSIT eLearn – Learn smarter", "elearn.apsit.edu.in")).toBe("APSIT eLearn");
    expect(siteNameFor("Fluid Deck | A calm library", "fluid.example")).toBe("Fluid Deck");
    expect(siteNameFor("Docs · Example", "example.com")).toBe("Docs");
    expect(siteNameFor("A  spaced\tname", "example.com")).toBe("A spaced name");
  });

  it("names the domain when the title says nothing", () => {
    expect(siteNameFor("", "gpt.me")).toBe("GPT.me");
    expect(siteNameFor("   ", "v0.app")).toBe("V0.app");
    expect(siteNameFor("https://gpt.me/", "gpt.me")).toBe("GPT.me");
    expect(siteNameFor("gpt.me", "gpt.me")).toBe("GPT.me");
    expect(siteNameFor("www.figma.com", "www.figma.com")).toBe("Figma.com");
    expect(siteNameFor("api.empero.org/docs", "api.empero.org")).toBe("Empero.org");
    expect(siteNameFor("123", "megaseek.dev")).toBe("Megaseek.dev");
  });
});

describe("brandLabelFor", () => {
  it("shortens the registrable label and keeps acronyms upper-case", () => {
    expect(brandLabelFor("gpt.me")).toBe("GPT");
    expect(brandLabelFor("www.figma.com")).toBe("Figma");
    expect(brandLabelFor("api.empero.org")).toBe("Empero");
    expect(brandLabelFor("freemodel.in")).toBe("Freemodel");
    expect(brandLabelFor("")).toBe("");
  });
});
