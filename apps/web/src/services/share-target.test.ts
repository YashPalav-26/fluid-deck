import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { listResources } from "../repositories/resources.ts";
import { isShareLanding, parseSharedPayload, saveSharedResource } from "./share-target.ts";

const fixture = useTestDatabase();

describe("parseSharedPayload", () => {
  it("reads the url param and canonicalizes it", () => {
    const payload = parseSharedPayload({
      url: "https://www.Example.com/a/?utm_source=share#top",
      title: "Example",
      text: "",
    });

    expect(payload).not.toBeNull();
    expect(payload?.url).toBe("https://example.com/a/");
    expect(payload?.title).toBe("Example");
  });

  it("finds the URL embedded in Android's text param", () => {
    const payload = parseSharedPayload({
      url: "",
      title: "",
      text: "Local-first software https://www.inkandswitch.com/local-first/",
    });

    expect(payload).not.toBeNull();
    expect(payload?.url).toBe("https://inkandswitch.com/local-first/");
    // The title falls back to the remaining text, not the whole blob.
    expect(payload?.title).toBe("Local-first software");
  });

  it("keeps the leftover text as the note when it is not the URL", () => {
    const payload = parseSharedPayload({
      url: "https://example.com/read",
      title: "A read",
      text: "worth a second look",
    });

    expect(payload?.description).toBe("worth a second look");
  });

  it("suggests the GitHub repo name when the share sheet has no title", () => {
    const payload = parseSharedPayload({ url: "https://github.com/org/repo", title: "", text: "" });
    expect(payload?.title).toBe("org/repo");
    expect(payload?.description).toBe("");
  });

  it("rejects a payload with no http(s) URL", () => {
    expect(parseSharedPayload({ url: "", title: "x", text: "no link here" })).toBeNull();
    expect(parseSharedPayload({ url: "ftp://example.com/a", text: "" })).toBeNull();
    expect(parseSharedPayload({ url: "javascript:alert(1)", text: "" })).toBeNull();
    expect(parseSharedPayload({})).toBeNull();
  });
});

describe("saveSharedResource", () => {
  it("writes a new shared link into the library", async () => {
    const payload = parseSharedPayload({
      url: "https://example.com/shared",
      title: "Shared page",
      text: "",
    });
    if (payload === null) throw new Error("payload should parse");

    const result = await saveSharedResource(fixture.db, payload);

    expect(result.outcome).toBe("created");
    expect(await listResources(fixture.db)).toHaveLength(1);
    const [stored] = await listResources(fixture.db);
    expect(stored?.source).toBe("share");
    expect(stored?.canonicalUrl).toBe("https://example.com/shared");
  });

  it("detects an existing canonical URL instead of inserting a duplicate", async () => {
    const first = parseSharedPayload({
      url: "https://example.com/shared",
      title: "Shared page",
      text: "",
    });
    const second = parseSharedPayload({
      url: "https://www.example.com/shared?utm_source=android",
      title: "Shared again",
      text: "",
    });
    if (first === null || second === null) throw new Error("payloads should parse");

    const created = await saveSharedResource(fixture.db, first);
    const duplicate = await saveSharedResource(fixture.db, second);

    expect(created.outcome).toBe("created");
    expect(duplicate.outcome).toBe("duplicate");
    expect(await listResources(fixture.db)).toHaveLength(1);
  });
});

describe("isShareLanding", () => {
  it("recognises the /share path and the share=1 fallback", () => {
    expect(isShareLanding("/share", "")).toBe(true);
    expect(isShareLanding("/", "?share=1&url=https://example.com")).toBe(true);
    expect(isShareLanding("/", "?view=inbox")).toBe(false);
  });
});
