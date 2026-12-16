import type { ResourceType } from "@fluid-deck/core";

export const CARD_VARIANTS = [
  "article",
  "video",
  "github",
  "npm",
  "pdf",
  "design",
  "tool",
  "default",
] as const;

export type CardVariant = (typeof CARD_VARIANTS)[number];

/** Original 8 types keep their variant; broader types fold into the closest family and `other` uses the default card. */
const TYPE_VARIANTS: Record<ResourceType, CardVariant> = {
  article: "article",
  blog: "article",
  paper: "article",
  video: "video",
  podcast: "video",
  github: "github",
  repo: "github",
  skill: "github",
  npm: "npm",
  pdf: "pdf",
  design: "design",
  tool: "tool",
  docs: "tool",
  api: "tool",
  course: "tool",
  forum: "tool",
  social: "tool",
  chat: "tool",
  model: "tool",
  other: "default",
};

export function cardVariantForType(type: ResourceType): CardVariant {
  return TYPE_VARIANTS[type];
}
