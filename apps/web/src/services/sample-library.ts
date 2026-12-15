/**
 * Stage 0 onboarding — one-click sample library.
 *
 * A first-time visitor sees an empty deck and has to guess what the app is for.
 * This seeds a small, realistic library (three collections, ten curated links,
 * a handful of tags) so the grid, the sidebar, the facets and search all have
 * something to show.
 *
 * Idempotency is the contract: every resource is keyed by its canonical URL, so
 * a second run adds nothing and reports `addedCount: 0`. Collections are matched
 * by normalized name at the top level and reused rather than recreated, and tags
 * go through `ensureTags`, which is already create-or-get. Running this twice
 * must leave the database byte-identical to running it once.
 */
import type { ResourceType } from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import {
  createCollection,
  listSiblings,
  normalizeCollectionName,
} from "../repositories/collections.ts";
import { createResourceWithMembers } from "../repositories/resources.ts";

export interface SampleResource {
  url: string;
  title: string;
  description: string;
  type: ResourceType;
  /** Top-level collection name; created on demand and reused on later runs. */
  collection: string;
  tags: readonly string[];
}

/** Curated for signal, not volume: things a developer or designer actually saves. */
export const SAMPLE_RESOURCES: readonly SampleResource[] = [
  {
    url: "https://www.w3.org/WAI/WCAG22/quickref/",
    title: "WCAG 2.2 Quick Reference",
    description:
      "The filterable checklist for every WCAG 2.2 success criterion, with enough detail to test against.",
    type: "article",
    collection: "Design Systems",
    tags: ["accessibility", "reference"],
  },
  {
    url: "https://oklch.com/",
    title: "OKLCH Color Picker",
    description:
      "Perceptual colour picker for OKLCH. Shows the sRGB gamut boundary so you can see what clips.",
    type: "tool",
    collection: "Design Systems",
    tags: ["color", "tools"],
  },
  {
    url: "https://m3.material.io/",
    title: "Material Design 3",
    description:
      "Google's design system documentation: tokens, dynamic colour, component specs and motion guidance.",
    type: "design",
    collection: "Design Systems",
    tags: ["design-system", "reference"],
  },
  {
    url: "https://www.rauno.me/craft",
    title: "Craft",
    description:
      "Rauno Freiberg's notes on the small interaction details that separate good interfaces from great ones.",
    type: "article",
    collection: "Design Systems",
    tags: ["interaction", "craft"],
  },
  {
    url: "https://www.inkandswitch.com/local-first/",
    title: "Local-first software",
    description:
      "The Ink & Switch essay that named the movement: seven ideals for software that owns its data.",
    type: "article",
    collection: "Local-First & Web",
    tags: ["local-first", "essay"],
  },
  {
    url: "https://dexie.org/",
    title: "Dexie.js",
    description:
      "A minimal wrapper over IndexedDB with a real query API, schema versioning and transactions.",
    type: "tool",
    collection: "Local-First & Web",
    tags: ["indexeddb", "storage"],
  },
  {
    url: "https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API",
    title: "IndexedDB API — MDN",
    description:
      "The reference for the browser's transactional object store: indexes, cursors, versioning and limits.",
    type: "article",
    collection: "Local-First & Web",
    tags: ["indexeddb", "reference"],
  },
  {
    url: "https://github.com/lxgw/LxgwWenKai",
    title: "LXGW WenKai",
    description: "An open-source CJK font family with a warm, handwritten-print feel.",
    type: "github",
    collection: "Developer Tools",
    tags: ["fonts", "open-source"],
  },
  {
    url: "https://github.com/microsoft/playwright",
    title: "Playwright",
    description:
      "Cross-browser end-to-end testing with auto-waiting, web-first assertions and trace viewer.",
    type: "github",
    collection: "Developer Tools",
    tags: ["testing", "open-source"],
  },
  {
    url: "https://vitest.dev/",
    title: "Vitest",
    description: "Vite-native unit test runner with a Jest-compatible API and fast watch mode.",
    type: "tool",
    collection: "Developer Tools",
    tags: ["testing", "tools"],
  },
];

export interface LoadSampleLibraryResult {
  /** Resources actually written by this call. */
  addedCount: number;
  /** Resources already present (matched by canonical URL) and left untouched. */
  skippedCount: number;
}

/**
 * Finds a top-level collection by normalized name, or creates it. Matching on
 * the same normalization the repository uses for its uniqueness check means a
 * user-created "design systems" is reused, not duplicated.
 */
async function ensureCollection(database: FluidDeckDatabase, name: string): Promise<string> {
  const normalized = normalizeCollectionName(name);
  const existing = (await listSiblings(database, null)).find(
    (collection) => normalizeCollectionName(collection.name) === normalized,
  );
  if (existing) return existing.id;
  const { collection } = await createCollection(database, { name, parentId: null });
  return collection.id;
}

/**
 * Seeds the sample library. Safe to call repeatedly: resources dedupe on
 * canonical URL, collections on normalized name, tags on normalized name.
 */
export async function loadSampleLibrary(
  database: FluidDeckDatabase,
): Promise<LoadSampleLibraryResult> {
  let addedCount = 0;
  let skippedCount = 0;

  const collectionIds = new Map<string, string>();
  for (const name of new Set(SAMPLE_RESOURCES.map((sample) => sample.collection))) {
    collectionIds.set(name, await ensureCollection(database, name));
  }

  for (const sample of SAMPLE_RESOURCES) {
    const result = await createResourceWithMembers(
      database,
      {
        url: sample.url,
        title: sample.title,
        description: sample.description,
        type: sample.type,
        source: "other",
      },
      {
        collectionIds: [collectionIds.get(sample.collection) as string],
        tagNames: sample.tags,
      },
    );
    if (result.duplicate) skippedCount += 1;
    else addedCount += 1;
  }

  return { addedCount, skippedCount };
}
