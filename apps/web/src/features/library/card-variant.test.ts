/** UI-002 / U3 - every resource type maps into the 8 card variants; `other` is the default. */
import { describe, expect, it } from "vitest";
import { RESOURCE_TYPES } from "@fluid-deck/core";
import { CARD_VARIANTS, cardVariantForType } from "./card-variant.ts";

describe("cardVariantForType", () => {
  it("maps every type into the 8-variant set", () => {
    for (const type of RESOURCE_TYPES) {
      expect(CARD_VARIANTS).toContain(cardVariantForType(type));
    }
    expect(cardVariantForType("other")).toBe("default");
    expect(cardVariantForType("github")).toBe("github");
    expect(cardVariantForType("skill")).toBe("github");
    expect(cardVariantForType("repo")).toBe("github");
    expect(cardVariantForType("podcast")).toBe("video");
    expect(new Set(RESOURCE_TYPES.map(cardVariantForType)).size).toBe(8);
  });
});
