/** Resources: canonicalUrl is the dedup authority and soft delete keeps join rows for lossless restore. */
import type { z } from "zod";
import {
  canonicalizeUrl,
  extractDomain,
  parsePurgeRetentionDays,
  resourceInputSchema,
  resourcePatchSchema,
  resourceSchema,
  type Resource,
  type ResourceInput,
  type ResourcePatch,
} from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { nextCoverColorForGitHubSave, waitForCoverColorInit } from "../services/cover-colors.ts";
import { parseOrThrow, parsePersisted, RepositoryError } from "./errors.ts";
import { addResourceToCollection, addTagToResource } from "./relationships.ts";
import { ensureTags } from "./tags.ts";
import { isTrashExpired, trashExpiryCutoff } from "./trash.ts";

export interface CreateResourceResult {
  resource: Resource;
  duplicate: boolean;
}

export interface CreateResourceOptions {
  /** Capture ID becomes resources.id for idempotent replays; defaults to a new UUID. */
  id?: string;
  /** Bridge path only: unknown collection/tag IDs are dropped instead of rejecting a valid capture. */
  dropMissingMembers?: boolean;
}

export interface CreateResourceMembers {
  collectionIds?: readonly string[];
  tagIds?: readonly string[];
  /** Create-or-get tags by display name (normalized inside the same transaction). */
  tagNames?: readonly string[];
}

type ValidatedResourceInput = z.output<typeof resourceInputSchema>;

function buildResource(input: ValidatedResourceInput, id: string, coverColor?: string): Resource {
  const canonicalUrl = canonicalizeUrl(input.url);
  const now = Date.now();
  return parseOrThrow(
    resourceSchema,
    {
      ...input,
      id,
      canonicalUrl,
      domain: extractDomain(canonicalUrl),
      ...(coverColor === undefined ? {} : { coverColor }),
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: null,
      deletedAt: null,
    },
    "resource",
  );
}

async function createResourceInStore(
  database: FluidDeckDatabase,
  valid: ValidatedResourceInput,
  options: CreateResourceOptions,
): Promise<CreateResourceResult> {
  const canonicalUrl = canonicalizeUrl(valid.url);
  const id = options.id ?? crypto.randomUUID();

  if (options.id !== undefined) {
    const byId = await database.resources.get(id);
    if (byId) {
      if (byId.canonicalUrl !== canonicalUrl) {
        throw new RepositoryError(
          "CONSTRAINT",
          `Capture ${id} was already created for a different URL`,
        );
      }
      return { resource: byId, duplicate: true };
    }
  }

  const existing = await database.resources.where("canonicalUrl").equals(canonicalUrl).first();
  if (existing) return { resource: existing, duplicate: true };

  const coverColor = await nextCoverColorForGitHubSave(database, valid.url, canonicalUrl);
  const resource = buildResource(valid, id, coverColor);
  try {
    await database.resources.add(resource);
  } catch (error) {
    const winner =
      (await database.resources.get(id)) ??
      (await database.resources.where("canonicalUrl").equals(canonicalUrl).first());
    if (winner) {
      if (winner.id === id && winner.canonicalUrl !== canonicalUrl) {
        throw new RepositoryError(
          "CONSTRAINT",
          `Capture ${id} was already created for a different URL`,
        );
      }
      return { resource: winner, duplicate: true };
    }
    throw error;
  }
  return { resource, duplicate: false };
}

/** Creates a resource or returns the existing canonical URL match, including soft-deleted rows; an explicit capture ID is never rebound to another URL. */
export async function createResource(
  database: FluidDeckDatabase,
  input: ResourceInput,
  options: CreateResourceOptions = {},
): Promise<CreateResourceResult> {
  await waitForCoverColorInit(database);
  const valid = parseOrThrow(resourceInputSchema, input, "resource");
  return createResourceInStore(database, valid, options);
}

/** Resource, memberships and tag counts commit in one transaction. */
export async function createResourceWithMembers(
  database: FluidDeckDatabase,
  input: ResourceInput,
  members: CreateResourceMembers = {},
  options: CreateResourceOptions = {},
): Promise<CreateResourceResult> {
  await waitForCoverColorInit(database);
  const valid = parseOrThrow(resourceInputSchema, input, "resource");
  return database.transaction(
    "rw",
    [
      database.resources,
      database.collections,
      database.resourceCollections,
      database.tags,
      database.resourceTags,
    ],
    async () => {
      const result = await createResourceInStore(database, valid, options);
      if (result.duplicate) return result;

      const collectionIds = options.dropMissingMembers
        ? (await database.collections.bulkGet([...(members.collectionIds ?? [])])).flatMap(
            (collection) => (collection ? [collection.id] : []),
          )
        : (members.collectionIds ?? []);

      const namedTags =
        members.tagNames && members.tagNames.length > 0
          ? await ensureTags(database, members.tagNames)
          : [];
      const tagIds = [...(members.tagIds ?? []), ...namedTags.map((tag) => tag.id)];
      const resolvedTagIds = options.dropMissingMembers
        ? (await database.tags.bulkGet(tagIds)).flatMap((tag) => (tag ? [tag.id] : []))
        : tagIds;

      for (const collectionId of collectionIds) {
        await addResourceToCollection(database, result.resource.id, collectionId);
      }
      for (const tagId of resolvedTagIds) {
        await addTagToResource(database, result.resource.id, tagId);
      }
      const stored = await database.resources.get(result.resource.id);
      return { resource: stored ?? result.resource, duplicate: false };
    },
  );
}

export async function getResource(
  database: FluidDeckDatabase,
  id: string,
  options: { includeDeleted?: boolean } = {},
): Promise<Resource | null> {
  const row = await database.resources.get(id);
  if (!row) return null;
  if (row.deletedAt !== null && options.includeDeleted !== true) return null;
  return parsePersisted(resourceSchema, row, "resources", id);
}

export async function getResourceByCanonicalUrl(
  database: FluidDeckDatabase,
  url: string,
): Promise<Resource | null> {
  const canonicalUrl = canonicalizeUrl(url);
  const row = await database.resources.where("canonicalUrl").equals(canonicalUrl).first();
  if (!row) return null;
  return parsePersisted(resourceSchema, row, "resources", row.id);
}

export async function listResources(
  database: FluidDeckDatabase,
  options: { includeDeleted?: boolean; limit?: number } = {},
): Promise<Resource[]> {
  const query = database.resources.orderBy("createdAt").reverse();
  const rows =
    options.limit !== undefined
      ? await query.limit(options.limit).toArray()
      : await query.toArray();
  const result: Resource[] = [];
  for (const row of rows) {
    if (options.includeDeleted !== true && row.deletedAt !== null) continue;
    const parsed = parsePersisted(resourceSchema, row, "resources", row.id);
    if (parsed) result.push(parsed);
  }
  return result;
}

/** Trash view: `[deletedAt+createdAt]` index (nulls are not indexed by IndexedDB). */
export async function listTrashedResources(database: FluidDeckDatabase): Promise<Resource[]> {
  const rows = await database.resources
    .where("[deletedAt+createdAt]")
    .between([0, 0], [Infinity, Infinity])
    .toArray();
  const result: Resource[] = [];
  for (const row of rows) {
    const parsed = parsePersisted(resourceSchema, row, "resources", row.id);
    if (parsed) result.push(parsed);
  }
  return result.sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
}

export async function listDomains(database: FluidDeckDatabase): Promise<string[]> {
  const keys = await database.resources.orderBy("domain").uniqueKeys();
  return keys.filter((key): key is string => typeof key === "string").sort();
}

export async function updateResource(
  database: FluidDeckDatabase,
  id: string,
  patch: ResourcePatch,
): Promise<Resource> {
  const valid = parseOrThrow(resourcePatchSchema, patch, "resource patch");

  return database.transaction("rw", [database.resources], async () => {
    const resource = await database.resources.get(id);
    if (!resource) throw new RepositoryError("NOT_FOUND", `Resource not found: ${id}`);

    const changes: Partial<Resource> = { ...valid, updatedAt: Date.now() };

    if (valid.url !== undefined) {
      const canonicalUrl = canonicalizeUrl(valid.url);
      const clash = await database.resources.where("canonicalUrl").equals(canonicalUrl).first();
      if (clash && clash.id !== id) {
        throw new RepositoryError(
          "CONSTRAINT",
          `Another resource already uses this URL: ${clash.canonicalUrl}`,
        );
      }
      changes.canonicalUrl = canonicalUrl;
      changes.domain = extractDomain(canonicalUrl);
    }

    await database.resources.update(id, changes);
    const updated = await database.resources.get(id);
    if (!updated) throw new RepositoryError("NOT_FOUND", `Resource not found: ${id}`);
    return parseOrThrow(resourceSchema, updated, "resource");
  });
}

export async function softDeleteResource(
  database: FluidDeckDatabase,
  id: string,
): Promise<Resource> {
  return database.transaction("rw", [database.resources], async () => {
    const resource = await database.resources.get(id);
    if (!resource) throw new RepositoryError("NOT_FOUND", `Resource not found: ${id}`);
    // Already deleted: keep the original timestamp so retention is not extended.
    if (resource.deletedAt !== null) return resource;

    const deletedAt = Date.now();
    await database.resources.update(id, { deletedAt, updatedAt: deletedAt });
    return { ...resource, deletedAt, updatedAt: deletedAt };
  });
}

export async function restoreResource(database: FluidDeckDatabase, id: string): Promise<Resource> {
  return database.transaction("rw", [database.resources], async () => {
    const resource = await database.resources.get(id);
    if (!resource) throw new RepositoryError("NOT_FOUND", `Resource not found: ${id}`);
    if (resource.deletedAt === null) return resource;

    const updatedAt = Date.now();
    await database.resources.update(id, { deletedAt: null, updatedAt });
    return { ...resource, deletedAt: null, updatedAt };
  });
}

/** Fire-and-forget in the UI; never bumps `updatedAt`. */
export async function markResourceOpened(
  database: FluidDeckDatabase,
  id: string,
  at: number = Date.now(),
): Promise<void> {
  await database.resources.update(id, { lastOpenedAt: at });
}

/** Removes the resource, its join rows and tag usage; the search index entry is removed by the caller after commit. */
async function deleteResourceCascade(
  database: FluidDeckDatabase,
  resourceId: string,
): Promise<void> {
  const tagRows = await database.resourceTags.where("resourceId").equals(resourceId).toArray();
  await database.resourceCollections.where("resourceId").equals(resourceId).delete();
  await database.resourceTags.where("resourceId").equals(resourceId).delete();
  for (const row of tagRows) {
    const tag = await database.tags.get(row.tagId);
    if (tag) {
      await database.tags.update(row.tagId, {
        usageCount: Math.max(0, tag.usageCount - 1),
      });
    }
  }
  await database.resourceArticles.delete(resourceId);
  await database.resources.delete(resourceId);
}

/** Guarded purge of resources past the retention window; the same boundary rule selects and counts them. */
export async function purgeDeletedResources(
  database: FluidDeckDatabase,
  options: {
    confirm: true;
    retentionDays?: number;
    now?: number;
  },
): Promise<{ purged: number; ids: string[] }> {
  if (options.confirm !== true) {
    throw new RepositoryError("CONSTRAINT", "Purge requires explicit confirmation");
  }
  const retentionDays = parsePurgeRetentionDays(options.retentionDays);
  const now = options.now ?? Date.now();
  const cutoff = trashExpiryCutoff(retentionDays, now);

  return database.transaction(
    "rw",
    [
      database.resources,
      database.resourceCollections,
      database.resourceTags,
      database.tags,
      database.resourceArticles,
    ],
    async () => {
      const trashed = await database.resources
        .where("[deletedAt+createdAt]")
        .between([0, 0], [cutoff, Infinity])
        .toArray();
      const expired = trashed.filter(
        (row) => row.deletedAt !== null && isTrashExpired(row.deletedAt, retentionDays, now),
      );

      for (const resource of expired) {
        await deleteResourceCascade(database, resource.id);
      }
      return { purged: expired.length, ids: expired.map((resource) => resource.id) };
    },
  );
}

/** Empties the whole trash in one transaction regardless of age; an empty trash is a no-op. */
export async function emptyTrash(
  database: FluidDeckDatabase,
  options: { confirm: true },
): Promise<{ emptied: number; ids: string[] }> {
  if (options.confirm !== true) {
    throw new RepositoryError("CONSTRAINT", "Emptying the trash requires explicit confirmation");
  }

  return database.transaction(
    "rw",
    [
      database.resources,
      database.resourceCollections,
      database.resourceTags,
      database.tags,
      database.resourceArticles,
    ],
    async () => {
      const trashed = await database.resources
        .where("[deletedAt+createdAt]")
        .between([0, 0], [Infinity, Infinity])
        .toArray();

      for (const resource of trashed) {
        await deleteResourceCascade(database, resource.id);
      }
      return { emptied: trashed.length, ids: trashed.map((resource) => resource.id) };
    },
  );
}
