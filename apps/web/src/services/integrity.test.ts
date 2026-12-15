import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Resource } from "@fluid-deck/core";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { createResource } from "../repositories/resources.ts";
import { createTag } from "../repositories/tags.ts";
import {
  checksumPayload,
  computeSha256,
  hasChecksum,
  repairLibraryOrphans,
  runLibraryIntegrityCheck,
  verifyExportChecksum,
} from "./integrity.ts";
import type { FluidDeckDatabase } from "../persistence/db.ts";

const fixture = useTestDatabase();
let db: FluidDeckDatabase;
beforeEach(() => {
  db = fixture.db;
});

/** Writes a raw row, skipping the repository guards on purpose. */
async function addRawResource(row: Record<string, unknown>): Promise<string> {
  const id = crypto.randomUUID();
  await db.resources.add({ ...row, id } as unknown as Resource);
  return id;
}

describe("computeSha256", () => {
  it('matches the published SHA-256 of "abc"', async () => {
    expect(await computeSha256("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("rejects when the browser has no Web Crypto", async () => {
    vi.stubGlobal("crypto", {});
    try {
      await expect(computeSha256("abc")).rejects.toThrow(/not available/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("export checksum", () => {
  async function signed(payload: object): Promise<string> {
    const body = JSON.stringify(payload);
    const checksum = await computeSha256(body.replace('"checksum":""', '"checksum":""'));
    return body.replace('"checksum":""', `"checksum":"${checksum}"`);
  }

  it("accepts the file the export wrote and empties the field before hashing", async () => {
    const original = '{"result":true,"checksum":"","items":[]}';
    const checksum = await computeSha256(original);
    const text = original.replace('"checksum":""', `"checksum":"${checksum}"`);

    expect(hasChecksum(text)).toBe(true);
    expect(checksumPayload(text)).toBe(original);
    expect(await verifyExportChecksum(text)).toBe("valid");
  });

  it("calls a changed file invalid and an unsigned file missing", async () => {
    const text = await signed({ result: true, checksum: "", items: [{ _id: "a" }] });
    expect(await verifyExportChecksum(text)).toBe("valid");
    expect(await verifyExportChecksum(text.replace('"_id":"a"', '"_id":"b"'))).toBe("invalid");
    expect(await verifyExportChecksum('{"result":true,"items":[]}')).toBe("missing");
    // An empty value means the export could not hash; it is not tampering.
    expect(await verifyExportChecksum('{"result":true,"checksum":"","items":[]}')).toBe("missing");
  });
});

describe("runLibraryIntegrityCheck", () => {
  it("reports a healthy library", async () => {
    await createResource(db, { url: "https://example.com/ok" });
    const report = await runLibraryIntegrityCheck(db);
    expect(report.ok).toBe(true);
    expect(report.duplicateCanonicalUrls).toEqual([]);
    expect(report.missingCanonicalUrl).toEqual([]);
    expect(report.brokenParents).toEqual([]);
  });

  it("finds a row with no canonical URL and a broken collection parent", async () => {
    const id = await addRawResource({ url: "https://example.com/x", canonicalUrl: "" });
    // A real UUID parent that no row owns: the only problem is the missing parent.
    const childId = crypto.randomUUID();
    await db.collections.add({
      id: childId,
      name: "Child",
      parentId: crypto.randomUUID(),
      orderIndex: 0,
      createdAt: 1,
      updatedAt: 1,
    });

    const report = await runLibraryIntegrityCheck(db);
    expect(report.ok).toBe(false);
    expect(report.missingCanonicalUrl.map((issue) => issue.id)).toContain(id);
    expect(report.brokenParents.map((issue) => issue.id)).toContain(childId);
  });

  it("finds rows that differ only by surrounding space on the same canonical URL", async () => {
    await addRawResource({
      url: "https://example.com/dup",
      canonicalUrl: "https://example.com/dup",
    });
    // The unique index allows the second row because the bytes differ.
    await addRawResource({
      url: "https://example.com/dup",
      canonicalUrl: "https://example.com/dup ",
    });

    const report = await runLibraryIntegrityCheck(db);
    expect(report.duplicateCanonicalUrls).toHaveLength(2);
    expect(report.duplicateCanonicalUrls[0]?.message).toContain("2 resources share");
  });
});

describe("repairLibraryOrphans", () => {
  it("deletes orphaned join rows and fixes drifted tag counters", async () => {
    const { resource } = await createResource(db, { url: "https://example.com/keep" });
    const { tag } = await createTag(db, "drifted");
    await db.tags.update(tag.id, { usageCount: 9 });

    await db.resourceCollections.add({
      resourceId: crypto.randomUUID(),
      collectionId: crypto.randomUUID(),
      addedAt: 1,
    });
    await db.resourceTags.add({
      resourceId: resource.id,
      tagId: crypto.randomUUID(),
    });

    const outcome = await repairLibraryOrphans(db);
    expect(outcome.removedJoins).toBe(2);
    expect(outcome.fixedUsageCounts).toBe(1);
    expect(await db.resourceCollections.count()).toBe(0);
    expect(await db.resourceTags.count()).toBe(0);
    expect((await db.tags.get(tag.id))?.usageCount).toBe(0);
    // The resource itself is untouched: repair never deletes data the user keeps.
    expect(await db.resources.get(resource.id)).toBeDefined();
    expect(outcome.report.ok).toBe(true);
  });

  it("finds and removes orphan offline archive rows while keeping valid snapshots", async () => {
    const { resource } = await createResource(db, { url: "https://example.com/valid-archive" });
    const keepId = resource.id;
    const orphanId = crypto.randomUUID();
    await db.resourceArchives.bulkPut([
      {
        resourceId: keepId,
        htmlSnapshot: "<html><body>keep</body></html>",
        byteSize: 31,
        capturedAt: 1,
        sourceUrl: resource.url,
      },
      {
        resourceId: orphanId,
        htmlSnapshot: "<html><body>orphan</body></html>",
        byteSize: 33,
        capturedAt: 1,
        sourceUrl: "https://example.com/orphan",
      },
    ]);

    const report = await runLibraryIntegrityCheck(db);
    expect(report.ok).toBe(false);
    expect(
      report.orphanJoins.filter((issue) => issue.store === "resourceArchives").map((i) => i.id),
    ).toEqual([orphanId]);

    const outcome = await repairLibraryOrphans(db);
    expect(outcome.removedArchives).toBe(1);
    expect(await db.resourceArchives.get(orphanId)).toBeUndefined();
    expect(await db.resourceArchives.get(keepId)).toBeDefined();
    expect(outcome.report.ok).toBe(true);
  });
});
