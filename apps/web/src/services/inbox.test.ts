import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { createResource, softDeleteResource } from "../repositories/resources.ts";
import { createCollection } from "../repositories/collections.ts";
import { addResourceToCollection } from "../repositories/relationships.ts";
import { getDatedResources, getLinkedResources } from "./inbox.ts";

const fixture = useTestDatabase();

function input(url: string, title: string) {
  return {
    url,
    title,
    description: "",
    thumbnailUrl: "",
    faviconUrl: "",
    type: "article" as const,
    source: "other" as const,
    notes: "",
    extractionStatus: "complete" as const,
    extractionNotes: [],
  };
}

describe("inbox service", () => {
  it("returns live unorganized in dated and collection members in linked", async () => {
    const { collection } = await createCollection(fixture.db, { name: "Reading", parentId: null });
    const linked = await createResource(
      fixture.db,
      input("https://example.com/older", "Linked older"),
    );
    const dated = await createResource(fixture.db, input("https://example.com/newer", "Newer"));
    const trashed = await createResource(
      fixture.db,
      input("https://example.com/trashed", "Trashed unorganized"),
    );
    await addResourceToCollection(fixture.db, linked.resource.id, collection.id);
    await softDeleteResource(fixture.db, trashed.resource.id);

    const all = await getDatedResources(fixture.db);
    expect(all.map((r) => r.title)).toEqual(["Newer"]);
    expect(dated.resource.id).not.toBe(linked.resource.id);

    const linkedOnly = await getLinkedResources(fixture.db);
    expect(linkedOnly.map((r) => r.id)).toEqual([linked.resource.id]);

    await addResourceToCollection(fixture.db, dated.resource.id, collection.id);
    expect(await getDatedResources(fixture.db)).toEqual([]);
    expect((await getLinkedResources(fixture.db)).map((r) => r.id)).toEqual([
      dated.resource.id,
      linked.resource.id,
    ]);
  });
});
