/** UI-002 / U3 - every resource type renders as one of 8 card variants. */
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

/**
 * The original 8 types keep their own variant. Broader types fold into the
 * closest visual family, and `other` renders as the default card (U3).
 */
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
