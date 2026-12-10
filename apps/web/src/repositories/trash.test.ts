import { describe, expect, it } from "vitest";
import { resourceSchema, type Resource } from "@fluid-deck/core";
import { countTrash, DAY_MS, isTrashExpired, trashExpiryCutoff } from "./trash.ts";

const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function makeResource(id: number, deletedAt: number | null): Resource {
  const now = 1000 + id;
  return resourceSchema.parse({
    id: UUID(id),
    url: `https://example.com/${id}`,
    canonicalUrl: `https://example.com/${id}`,
    title: `Item ${id}`,
    description: "",
    thumbnailUrl: "",
    faviconUrl: "",
    domain: "example.com",
    type: "article",
    source: "extension",
    notes: "",
    extractionStatus: "complete",
    extractionNotes: [],
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: null,
    deletedAt,
  });
}

const NOW = 1_700_000_000_000;
const RETENTION_DAYS = 30;

describe("trash counts", () => {
  it("counts a recent item in the total but not as expired", () => {
    const cutoff = trashExpiryCutoff(RETENTION_DAYS, NOW);
    const recent = makeResource(1, cutoff + 1);

    expect(countTrash([recent], RETENTION_DAYS, NOW)).toEqual({
      totalTrashCount: 1,
      expiredTrashCount: 0,
    });
  });

  it("counts an item past the window in both numbers", () => {
    const cutoff = trashExpiryCutoff(RETENTION_DAYS, NOW);
    const old = makeResource(2, cutoff - 1);

    expect(countTrash([old], RETENTION_DAYS, NOW)).toEqual({
      totalTrashCount: 1,
      expiredTrashCount: 1,
    });
  });

  it("treats an item sitting exactly on the boundary as not expired", () => {
    const cutoff = trashExpiryCutoff(RETENTION_DAYS, NOW);
    const boundary = makeResource(3, cutoff);

    expect(countTrash([boundary], RETENTION_DAYS, NOW)).toEqual({
      totalTrashCount: 1,
      expiredTrashCount: 0,
    });
    expect(isTrashExpired(cutoff, RETENTION_DAYS, NOW)).toBe(false);
    expect(isTrashExpired(cutoff - 1, RETENTION_DAYS, NOW)).toBe(true);
  });

  it("returns zeros for an empty trash", () => {
    expect(countTrash([], RETENTION_DAYS, NOW)).toEqual({
      totalTrashCount: 0,
      expiredTrashCount: 0,
    });
  });

  it("ignores rows that are not trashed", () => {
    const live = makeResource(4, null);
    const trashed = makeResource(5, NOW - 100 * DAY_MS);

    expect(countTrash([live, trashed], RETENTION_DAYS, NOW)).toEqual({
      totalTrashCount: 1,
      expiredTrashCount: 1,
    });
  });

  it("moves the expired count with the window and leaves the total alone", () => {
    const items = [makeResource(6, NOW - 10 * DAY_MS), makeResource(7, NOW - 40 * DAY_MS)];

    expect(countTrash(items, 30, NOW)).toEqual({
      totalTrashCount: 2,
      expiredTrashCount: 1,
    });
    expect(countTrash(items, 60, NOW)).toEqual({
      totalTrashCount: 2,
      expiredTrashCount: 0,
    });
    expect(countTrash(items, 5, NOW)).toEqual({
      totalTrashCount: 2,
      expiredTrashCount: 2,
    });
  });
});
