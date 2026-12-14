import { beforeEach, describe, expect, it } from "vitest";
import type { Resource } from "@fluid-deck/core";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { listQuarantined, quarantineRecord } from "../persistence/quarantine.ts";
import { checkIntegrity } from "../persistence/integrity.ts";
import { listResources } from "../repositories/resources.ts";
import {
  deleteQuarantinedRow,
  quarantineKey,
  readQuarantinedRow,
  repairQuarantinedResource,
} from "./recovery.ts";
import type { FluidDeckDatabase } from "../persistence/db.ts";

const fixture = useTestDatabase();
let db: FluidDeckDatabase;
beforeEach(() => {
  db = fixture.db;
});

async function addRawResource(row: Record<string, unknown>): Promise<string> {
  const id = crypto.randomUUID();
  await db.resources.add({ ...row, id } as unknown as Resource);
  return id;
}

describe("quarantine inspector", () => {
  it("keeps the raw payload and a capped preview", async () => {
    const id = await addRawResource({ url: "not-a-url", title: "Broken" });
    const report = await checkIntegrity(db);
    expect(report.ok).toBe(false);

    const [record] = listQuarantined();
    expect(record?.id).toBe(id);
    expect(record?.payload).toMatchObject({ url: "not-a-url" });
    expect(record?.preview).toContain("not-a-url");
    // The store copy wins over the remembered payload.
    expect(await readQuarantinedRow(db, record!)).toMatchObject({ id });
  });

  it("repairs a row whose URL is usable and removes the corrupt copy", async () => {
    // Valid URL, invalid timestamp: the row cannot be read, but it can be rebuilt.
    const id = await addRawResource({
      url: "https://example.com/fixed",
      title: "Fixed",
      createdAt: "bad",
    });
    await checkIntegrity(db);
    const record = listQuarantined().find((row) => row.id === id);
    expect(record).toBeDefined();

    const result = await repairQuarantinedResource(db, record!);

    expect(result.repaired).toBe(true);
    // The row is rebuilt in place: one row, same id, now readable.
    const restored = await db.resources.get(id);
    expect(restored?.title).toBe("Fixed");
    expect(restored?.canonicalUrl).toBe("https://example.com/fixed");
    expect(restored?.source).toBe("other");
    expect(listQuarantined()).toEqual([]);
    // A normal read path finds it again, so it shows in the capture inbox.
    expect((await listResources(db)).map((row) => row.id)).toEqual([id]);
  });

  it("refuses a row with no usable URL and leaves it in place", async () => {
    const id = await addRawResource({ url: "not-a-url", title: "Broken" });
    await checkIntegrity(db);
    const record = listQuarantined().find((row) => row.id === id);

    const result = await repairQuarantinedResource(db, record!);

    expect(result.repaired).toBe(false);
    expect(result.reason).toContain("not an http(s) URL");
    expect(await db.resources.get(id)).toBeDefined();
    expect(listQuarantined().map((row) => row.id)).toContain(id);
  });

  it("deletes a quarantined row from its store with the right composite key", async () => {
    const resourceId = crypto.randomUUID();
    const collectionId = crypto.randomUUID();
    await db.resourceCollections.add({ resourceId, collectionId, addedAt: 1 });
    quarantineRecord({
      store: "resourceCollections",
      id: `${resourceId}/${collectionId}`,
      reason: "Collection does not exist",
      quarantinedAt: Date.now(),
    });
    const record = listQuarantined()[0]!;

    expect(quarantineKey(record)).toEqual([resourceId, collectionId]);
    await deleteQuarantinedRow(db, record);

    expect(await db.resourceCollections.count()).toBe(0);
    expect(listQuarantined()).toEqual([]);
  });
});
