import { beforeEach, describe, expect, it } from "vitest";
import { MAX_ARCHIVE_BYTES } from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { useTestDatabase } from "../testing/database-fixture.ts";
import {
  archiveByteSize,
  deleteResourceArchive,
  getArchiveStorageStats,
  getResourceArchive,
  purgeAllResourceArchives,
  saveResourceArchive,
} from "./archives.ts";
import { saveResourceArticle } from "./articles.ts";
import { createResource, softDeleteResource } from "./resources.ts";
import { emptyTrash } from "./resources.ts";

const fixture = useTestDatabase();
let db: FluidDeckDatabase;
beforeEach(() => {
  db = fixture.db;
});

describe("resourceArchives repository", () => {
  it("stores, reads, updates and deletes a snapshot with its byte size", async () => {
    const { resource } = await createResource(db, {
      url: "https://example.com/archive",
      title: "Archive",
    });
    expect(await getResourceArchive(db, resource.id)).toBeNull();

    const html = "<!doctype html><html><body><p>Saved snapshot</p></body></html>";
    const saved = await saveResourceArchive(db, resource.id, {
      htmlSnapshot: html,
      sourceUrl: resource.url,
      capturedAt: 123,
    });
    expect(saved.resourceId).toBe(resource.id);
    expect(saved.byteSize).toBe(archiveByteSize(html));
    expect(saved.sourceUrl).toBe(resource.url);
    expect(saved.capturedAt).toBe(123);
    expect((await getResourceArchive(db, resource.id))?.htmlSnapshot).toBe(html);

    const updated = await saveResourceArchive(db, resource.id, {
      htmlSnapshot: "<html><body>Updated</body></html>",
      sourceUrl: resource.url,
      capturedAt: 456,
    });
    expect(updated.htmlSnapshot).toContain("Updated");
    expect((await getArchiveStorageStats(db)).count).toBe(1);

    await deleteResourceArchive(db, resource.id);
    expect(await getResourceArchive(db, resource.id)).toBeNull();
  });

  it("rejects a snapshot above the shared 1.5 MB budget", async () => {
    const { resource } = await createResource(db, { url: "https://example.com/too-big" });
    await expect(
      saveResourceArchive(db, resource.id, {
        htmlSnapshot: "a".repeat(MAX_ARCHIVE_BYTES + 1),
        sourceUrl: resource.url,
      }),
    ).rejects.toThrow(/at most|Snapshot/i);
    expect(await getResourceArchive(db, resource.id)).toBeNull();
  });

  it("purges every snapshot and byte total while keeping bookmarks and reader text", async () => {
    const first = await createResource(db, { url: "https://example.com/one" });
    const second = await createResource(db, { url: "https://example.com/two" });
    await saveResourceArticle(db, first.resource.id, { articleText: "Keep this text" });
    const htmlOne = "<html><body>one</body></html>";
    const htmlTwo = "<html><body>two</body></html>";
    await saveResourceArchive(db, first.resource.id, {
      htmlSnapshot: htmlOne,
      sourceUrl: first.resource.url,
    });
    await saveResourceArchive(db, second.resource.id, {
      htmlSnapshot: htmlTwo,
      sourceUrl: second.resource.url,
    });

    const stats = await getArchiveStorageStats(db);
    expect(stats.count).toBe(2);
    expect(stats.bytes).toBe(archiveByteSize(htmlOne) + archiveByteSize(htmlTwo));

    const purged = await purgeAllResourceArchives(db);
    expect(purged).toEqual(stats);
    expect(await getArchiveStorageStats(db)).toEqual({ count: 0, bytes: 0 });
    expect(await db.resources.count()).toBe(2);
    expect(await db.resourceArticles.count()).toBe(1);
  });

  it("cascades snapshot cleanup when a resource is permanently purged from trash", async () => {
    const first = await createResource(db, { url: "https://example.com/trash-one" });
    const second = await createResource(db, { url: "https://example.com/trash-two" });
    await saveResourceArchive(db, first.resource.id, {
      htmlSnapshot: "<html>one</html>",
      sourceUrl: first.resource.url,
    });
    await saveResourceArchive(db, second.resource.id, {
      htmlSnapshot: "<html>two</html>",
      sourceUrl: second.resource.url,
    });

    await softDeleteResource(db, first.resource.id);
    await emptyTrash(db, { confirm: true });

    expect(await db.resources.get(first.resource.id)).toBeUndefined();
    expect(await getResourceArchive(db, first.resource.id)).toBeNull();
    expect(await getResourceArchive(db, second.resource.id)).not.toBeNull();
  });
});
