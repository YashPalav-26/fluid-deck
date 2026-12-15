/**
 * EXT-004 — web capture inbox: validation, ack-after-commit, idempotency,
 * failure mapping, and no-reply paths for untrusted traffic. Uses the real
 * Dexie repository on a fake-indexeddb fixture (not mocked helpers).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Resource } from "@fluid-deck/core";
import type { FluidDeckDatabase } from "../persistence/db.ts";
import { useTestDatabase } from "../testing/database-fixture.ts";
import { createCollection } from "../repositories/collections.ts";
import { listCollectionMembers, listResourceTags } from "../repositories/relationships.ts";
import { createResource, getResource, softDeleteResource } from "../repositories/resources.ts";
import {
  MAX_ENVELOPE_BYTES,
  PROTOCOL,
  PROTOCOL_VERSION,
  type CaptureDraft,
  type Envelope,
} from "./contract.ts";
import type { CreateResourceResult } from "../repositories/resources.ts";
import {
  NONCE_STORAGE_KEY,
  notifyArchiveSnapshotsPreference,
  notifyLibraryRemoved,
  startInbox,
  type InboxWindow,
} from "./inbox.ts";

const ORIGIN = "http://127.0.0.1:5199";
const fixture = useTestDatabase();
let db: FluidDeckDatabase;
beforeEach(() => {
  db = fixture.db;
});

function createWindow(origin = ORIGIN) {
  const listeners = new Set<(event: MessageEvent) => void>();
  const posted: Array<{ message: Envelope; targetOrigin: string }> = [];
  const win: InboxWindow = {
    location: { origin },
    addEventListener: (_type, listener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type, listener) => {
      listeners.delete(listener);
    },
    postMessage: (message, targetOrigin) => {
      posted.push({ message: message as Envelope, targetOrigin });
    },
  };
  const emit = (data: unknown, options: { origin?: string; source?: unknown } = {}) => {
    for (const listener of [...listeners]) {
      listener({
        origin: options.origin ?? origin,
        source: options.source ?? win,
        data,
      } as MessageEvent);
    }
  };
  return { win, posted, emit, listeners };
}

function draftInput(id: string, overrides: Partial<CaptureDraft> = {}): Record<string, unknown> {
  return {
    captureId: id,
    url: "https://example.com/article",
    title: "Bridge capture",
    capturedAt: 1_700_000_000_000,
    source: "extension",
    ...overrides,
  };
}

function deliverEnvelope(
  id: string,
  nonce: string,
  payload: Record<string, unknown> = draftInput(id),
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    protocol: PROTOCOL,
    protocolVersion: PROTOCOL_VERSION,
    type: "capture.deliver",
    messageId: crypto.randomUUID(),
    captureId: id,
    senderRole: "extension",
    payload,
    meta: { nonce },
    ...overrides,
  };
}

function verifyEnvelope(nonce: string, urls: string[]): Record<string, unknown> {
  return {
    protocol: PROTOCOL,
    protocolVersion: PROTOCOL_VERSION,
    type: "library.verify",
    messageId: crypto.randomUUID(),
    captureId: crypto.randomUUID(),
    senderRole: "extension",
    payload: { urls },
    meta: { nonce },
  };
}

function start(win: InboxWindow, options: Partial<Parameters<typeof startInbox>[0]> = {}) {
  return startInbox({
    database: db,
    windowRef: win,
    sessionStorageRef: null,
    now: () => 1_000,
    ...options,
  });
}

function acked(posted: Array<{ message: Envelope }>) {
  return posted.filter((entry) => entry.message.type === "capture.ack");
}
function nacked(posted: Array<{ message: Envelope }>) {
  return posted.filter((entry) => entry.message.type === "capture.nack");
}

function fakeResource(id: string, url = "https://example.com/article"): Resource {
  return {
    id,
    url,
    canonicalUrl: url,
    title: "T",
    description: "",
    thumbnailUrl: "",
    faviconUrl: "",
    domain: "example.com",
    type: "other",
    source: "extension",
    notes: "",
    extractionStatus: "complete",
    extractionNotes: [],
    createdAt: 1,
    updatedAt: 1,
    lastOpenedAt: null,
    deletedAt: null,
  };
}

describe("capture inbox", () => {
  it("announces readiness once with the per-load nonce", () => {
    const { win, posted, listeners } = createWindow();
    const handle = start(win, { createNonce: () => "nonce-1" });

    expect(handle.nonce).toBe("nonce-1");
    expect(listeners.size).toBe(1);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      targetOrigin: ORIGIN,
      message: {
        type: "capture.ready",
        protocol: PROTOCOL,
        protocolVersion: PROTOCOL_VERSION,
        senderRole: "webapp",
        payload: { nonce: "nonce-1", protocolVersion: PROTOCOL_VERSION },
      },
    });

    handle.stop();
    expect(listeners.size).toBe(0);
  });

  it("commits the resource, then acks created", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const id = crypto.randomUUID();

    emit(deliverEnvelope(id, handle.nonce));

    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
    expect(acked(posted)[0]!.message.payload).toMatchObject({
      captureId: id,
      outcome: "created",
      resourceId: id,
    });
    const stored = await getResource(db, id);
    expect(stored?.title).toBe("Bridge capture");
    expect(stored?.canonicalUrl).toBe("https://example.com/article");
  });

  it("stores the detected type when a draft carries one", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const id = crypto.randomUUID();

    emit(
      deliverEnvelope(
        id,
        handle.nonce,
        draftInput(id, {
          url: "https://github.com/org/repo",
          type: "github",
          extractionNotes: ["type:detected:github"],
        }),
      ),
    );
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
    expect(await getResource(db, id)).toMatchObject({
      type: "github",
      extractionNotes: ["type:detected:github"],
    });
  });

  it("classifies an older draft that arrives without a type", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const id = crypto.randomUUID();

    emit(deliverEnvelope(id, handle.nonce, draftInput(id, { url: "https://github.com/org/repo" })));
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
    expect(await getResource(db, id)).toMatchObject({
      type: "github",
      extractionNotes: ["type:detected:github"],
    });
  });

  it("re-classifies a draft whose extension fell back to other", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const id = crypto.randomUUID();

    emit(
      deliverEnvelope(
        id,
        handle.nonce,
        draftInput(id, {
          url: "https://chatgpt.com/c/abc-123",
          type: "other",
          extractionNotes: ["type:fallback:other"],
        }),
      ),
    );
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
    expect(await getResource(db, id)).toMatchObject({
      type: "chat",
      extractionNotes: ["type:detected:chat"],
    });
  });

  it("upgrades an untyped old bookmark when the page is saved again", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const existing = await createResource(db, {
      url: "https://github.com/org/repo",
      type: "other",
      extractionNotes: [],
    });
    const id = crypto.randomUUID();

    emit(
      deliverEnvelope(
        id,
        handle.nonce,
        draftInput(id, {
          url: "https://github.com/org/repo",
          type: "github",
          extractionNotes: ["type:detected:github"],
        }),
      ),
    );
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
    expect(acked(posted)[0]!.message.payload).toMatchObject({ outcome: "duplicate" });
    expect((await getResource(db, existing.resource.id))?.type).toBe("github");
  });

  it("keeps a type the user chose when the page is saved again", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const existing = await createResource(db, {
      url: "https://github.com/org/repo",
      type: "other",
      extractionNotes: ["type:override:other"],
    });
    const id = crypto.randomUUID();

    emit(
      deliverEnvelope(
        id,
        handle.nonce,
        draftInput(id, {
          url: "https://github.com/org/repo",
          type: "github",
          extractionNotes: ["type:detected:github"],
        }),
      ),
    );
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
    expect((await getResource(db, existing.resource.id))?.type).toBe("other");
  });

  it("acks a duplicate without creating a second resource", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const id = crypto.randomUUID();

    emit(deliverEnvelope(id, handle.nonce));
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
    emit(deliverEnvelope(id, handle.nonce));
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(2));

    expect(acked(posted)[1]!.message.payload).toMatchObject({ outcome: "duplicate" });
    expect(await db.resources.count()).toBe(1);
  });

  it("never acks before the transaction commits", async () => {
    const { win, posted, emit } = createWindow();
    let release!: () => void;
    const persist = vi.fn(
      (draft: CaptureDraft) =>
        new Promise<CreateResourceResult>((resolve) => {
          release = () => resolve({ resource: fakeResource(draft.captureId), duplicate: false });
        }),
    );
    const handle = start(win, { createNonce: () => "n", persist });
    const id = crypto.randomUUID();

    emit(deliverEnvelope(id, handle.nonce));
    await Promise.resolve();
    await Promise.resolve();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(acked(posted)).toHaveLength(0);
    expect(nacked(posted)).toHaveLength(0);

    release();
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
  });

  it("maps commit failures to retryable nacks and never acks", async () => {
    const cases: Array<{ error: unknown; code: string; permanent: boolean }> = [
      {
        error: Object.assign(new Error("full"), { name: "QuotaExceededError" }),
        code: "quota",
        permanent: false,
      },
      {
        error: Object.assign(new Error("closed"), { name: "DatabaseClosedError" }),
        code: "db_unavailable",
        permanent: false,
      },
      { error: new Error("boom"), code: "transient", permanent: false },
    ];

    for (const testCase of cases) {
      const { win, posted, emit } = createWindow();
      const handle = start(win, {
        createNonce: () => "n",
        persist: vi.fn(async () => {
          throw testCase.error;
        }),
      });

      emit(deliverEnvelope(crypto.randomUUID(), handle.nonce));
      await vi.waitFor(() => expect(nacked(posted)).toHaveLength(1));
      expect(nacked(posted)[0]!.message.payload).toMatchObject({
        code: testCase.code,
        permanent: testCase.permanent,
      });
      expect(acked(posted)).toHaveLength(0);
    }
  });

  it("nacks a version mismatch permanently", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    emit(deliverEnvelope(crypto.randomUUID(), handle.nonce, undefined, { protocolVersion: 99 }));
    await vi.waitFor(() => expect(nacked(posted)).toHaveLength(1));
    expect(nacked(posted)[0]!.message.payload).toMatchObject({ code: "version", permanent: true });
  });

  it("nacks oversized envelopes permanently before touching the database", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const id = crypto.randomUUID();
    emit(
      deliverEnvelope(
        id,
        handle.nonce,
        draftInput(id, { title: "x".repeat(MAX_ENVELOPE_BYTES + 1) }),
      ),
    );
    await vi.waitFor(() => expect(nacked(posted)).toHaveLength(1));
    expect(nacked(posted)[0]!.message.payload).toMatchObject({
      code: "payload_too_large",
      permanent: true,
    });
    expect(await db.resources.count()).toBe(0);
  });

  it("distinguishes an invalid URL from an invalid payload", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });

    const badUrl = crypto.randomUUID();
    emit(deliverEnvelope(badUrl, handle.nonce, draftInput(badUrl, { url: "javascript:alert(1)" })));
    await vi.waitFor(() => expect(nacked(posted)).toHaveLength(1));
    expect(nacked(posted)[0]!.message.payload).toMatchObject({
      code: "invalid_url",
      permanent: true,
    });

    const badPayload = crypto.randomUUID();
    const withoutTitle = draftInput(badPayload);
    delete withoutTitle.title;
    emit(deliverEnvelope(badPayload, handle.nonce, withoutTitle));
    await vi.waitFor(() => expect(nacked(posted)).toHaveLength(2));
    expect(nacked(posted)[1]!.message.payload).toMatchObject({
      code: "invalid_payload",
      permanent: true,
    });
    expect(await db.resources.count()).toBe(0);
  });

  it("ignores wrong origin, wrong source, wrong nonce and wrong role without replying", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const id = crypto.randomUUID();
    const valid = deliverEnvelope(id, handle.nonce);

    emit(valid, { origin: "https://evil.example" });
    emit(valid, { source: { other: true } });
    emit(deliverEnvelope(id, "stale"));
    emit({ ...valid, senderRole: "webapp" });
    emit({ ...valid, meta: undefined });

    await new Promise((resolve) => setTimeout(resolve, 10));
    // Only the app's own announcements are allowed out; untrusted traffic
    // gets no ack and no nack.
    expect(
      posted.filter(
        (entry) =>
          entry.message.type !== "capture.ready" &&
          entry.message.type !== "library.collections" &&
          entry.message.type !== "library.settings",
      ),
    ).toEqual([]);
  });

  it("announces its collections so the extension can offer real destinations", async () => {
    const { win, posted } = createWindow();
    const { collection } = await createCollection(db, { name: "Reading" });
    const handle = start(win, { createNonce: () => "n" });

    await vi.waitFor(() =>
      expect(posted.filter((entry) => entry.message.type === "library.collections")).toHaveLength(
        1,
      ),
    );
    const announcement = posted.find((entry) => entry.message.type === "library.collections");
    expect(announcement?.message.payload).toMatchObject({
      collections: [{ id: collection.id, name: "Reading" }],
    });
    expect(announcement?.message.meta?.nonce).toBe(handle.nonce);
  });

  it("announces the mirrored archive preference and notifies later changes", async () => {
    const { win, posted } = createWindow();
    const handle = start(win, { createNonce: () => "n" });

    await vi.waitFor(() =>
      expect(posted.filter((entry) => entry.message.type === "library.settings")).toHaveLength(1),
    );
    expect(
      posted.find((entry) => entry.message.type === "library.settings")?.message.payload,
    ).toMatchObject({ archiveSnapshotsEnabled: false });

    expect(
      notifyArchiveSnapshotsPreference(true, {
        windowRef: win,
        sessionStorageRef: {
          getItem: () => handle.nonce,
          setItem: () => undefined,
        },
      }),
    ).toBe(true);
    const latest = posted.filter((entry) => entry.message.type === "library.settings").at(-1);
    expect(latest?.message.payload).toMatchObject({ archiveSnapshotsEnabled: true });
    expect(latest?.message.meta?.nonce).toBe(handle.nonce);
  });

  it("stores an opt-in archive snapshot and keeps bookmark and article fields", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const id = crypto.randomUUID();
    const archiveHtml = "<!doctype html><html><body><p>Offline</p></body></html>";

    emit(
      deliverEnvelope(
        id,
        handle.nonce,
        draftInput(id, {
          articleText: "Reader text",
          archiveHtml,
        }),
      ),
    );
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
    expect((await db.resourceArchives.get(id))?.htmlSnapshot).toBe(archiveHtml);
    expect((await db.resourceArticles.get(id))?.articleText).toBe("Reader text");
  });

  it("stores the captured thumbnail and drops one that failed validation", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const thumbnail = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";

    const withThumbnail = crypto.randomUUID();
    emit(deliverEnvelope(withThumbnail, handle.nonce, draftInput(withThumbnail, { thumbnail })));
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
    expect((await getResource(db, withThumbnail))?.thumbnail).toBe(thumbnail);

    // An SVG data URL is markup, not a picture: dropped, bookmark kept.
    const withBadThumbnail = crypto.randomUUID();
    emit(
      deliverEnvelope(
        withBadThumbnail,
        handle.nonce,
        draftInput(withBadThumbnail, {
          url: "https://example.com/second",
          thumbnail: "data:image/svg+xml;base64,PHN2Zy8+",
        }),
      ),
    );
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(2));
    const stored = await getResource(db, withBadThumbnail);
    expect(stored?.title).toBe("Bridge capture");
    expect(stored?.thumbnail).toBe("");
  });

  it("persists title, description, favicon and thumbnail together", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const id = crypto.randomUUID();
    const thumbnail = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";

    emit(
      deliverEnvelope(
        id,
        handle.nonce,
        draftInput(id, {
          title: "Captured page title",
          description: "Captured page description",
          faviconUrl: "https://example.com/favicon.ico",
          thumbnailUrl: "https://example.com/cover.png",
          thumbnail,
        }),
      ),
    );

    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
    expect(await getResource(db, id)).toMatchObject({
      title: "Captured page title",
      description: "Captured page description",
      faviconUrl: "https://example.com/favicon.ico",
      thumbnailUrl: "https://example.com/cover.png",
      thumbnail,
    });
  });

  it("restores a trashed bookmark when the page is captured again", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const first = crypto.randomUUID();

    emit(deliverEnvelope(first, handle.nonce));
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
    await softDeleteResource(db, first);

    const again = crypto.randomUUID();
    emit(deliverEnvelope(again, handle.nonce));
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(2));
    expect(acked(posted)[1]!.message.payload).toMatchObject({
      outcome: "duplicate",
      resourceId: first,
    });
    expect((await getResource(db, first))?.deletedAt).toBeNull();
  });

  it("fills a saved page's missing screenshot and metadata on a re-capture", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const thumbnail = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";
    const first = crypto.randomUUID();

    // Saved before viewport capture existed: no image, and the address is the title.
    emit(
      deliverEnvelope(
        first,
        handle.nonce,
        draftInput(first, { url: "https://gpt.me/", title: "https://gpt.me/" }),
      ),
    );
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));

    const again = crypto.randomUUID();
    emit(
      deliverEnvelope(
        again,
        handle.nonce,
        draftInput(again, {
          url: "https://gpt.me/",
          title: "GPT.me — chat",
          description: "Captured description",
          faviconUrl: "https://gpt.me/favicon.ico",
          thumbnailUrl: "https://gpt.me/og.png",
          thumbnail,
        }),
      ),
    );
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(2));

    expect(acked(posted)[1]!.message.payload).toMatchObject({
      outcome: "duplicate",
      resourceId: first,
    });
    expect(await getResource(db, first)).toMatchObject({
      id: first,
      title: "GPT.me — chat",
      description: "Captured description",
      faviconUrl: "https://gpt.me/favicon.ico",
      thumbnailUrl: "https://gpt.me/og.png",
      thumbnail,
    });
    expect(await db.resources.count()).toBe(1);
  });

  it("keeps its own capture and title when a page is saved again", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const firstThumbnail = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQB";
    const secondThumbnail = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQC";
    const first = crypto.randomUUID();

    emit(
      deliverEnvelope(
        first,
        handle.nonce,
        draftInput(first, { title: "My own title", thumbnail: firstThumbnail }),
      ),
    );
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));

    const again = crypto.randomUUID();
    emit(
      deliverEnvelope(
        again,
        handle.nonce,
        draftInput(again, { title: "The page's title", thumbnail: secondThumbnail }),
      ),
    );
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(2));

    const stored = await getResource(db, first);
    expect(stored?.title).toBe("My own title");
    expect(stored?.thumbnail).toBe(firstThumbnail);
  });

  it("answers a library verify with the pages it no longer holds", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });

    const live = crypto.randomUUID();
    emit(
      deliverEnvelope(live, handle.nonce, draftInput(live, { url: "https://example.com/live" })),
    );
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));

    const trashed = crypto.randomUUID();
    emit(
      deliverEnvelope(
        trashed,
        handle.nonce,
        draftInput(trashed, { url: "https://example.com/trashed" }),
      ),
    );
    await vi.waitFor(() => expect(acked(posted)).toHaveLength(2));
    await softDeleteResource(db, trashed);

    emit(
      verifyEnvelope(handle.nonce, [
        "https://example.com/live",
        "https://example.com/trashed",
        "https://example.com/never-saved",
      ]),
    );
    await vi.waitFor(() =>
      expect(posted.filter((e) => e.message.type === "library.removed")).toHaveLength(1),
    );
    expect(
      posted.filter((e) => e.message.type === "library.removed")[0]!.message.payload,
    ).toMatchObject({ urls: ["https://example.com/trashed", "https://example.com/never-saved"] });

    // A verify without the relay nonce is never answered.
    emit(verifyEnvelope("stale", ["https://example.com/never-saved"]));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(posted.filter((e) => e.message.type === "library.removed")).toHaveLength(1);
  });

  it("tells the extension which pages left the library, nonce-gated", () => {
    const { win, posted } = createWindow();
    const values = new Map<string, string>([[NONCE_STORAGE_KEY, "nonce-1"]]);
    const sessionStorageRef = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };

    expect(notifyLibraryRemoved([], { windowRef: win, sessionStorageRef })).toBe(false);
    expect(
      notifyLibraryRemoved(["https://example.com/gone"], {
        windowRef: win,
        sessionStorageRef,
        now: () => 5,
      }),
    ).toBe(true);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      targetOrigin: ORIGIN,
      message: {
        type: "library.removed",
        senderRole: "webapp",
        sentAt: 5,
        payload: { urls: ["https://example.com/gone"] },
        meta: { nonce: "nonce-1" },
      },
    });

    // No relay nonce (no extension installed, or this load never announced):
    // nothing is posted, and the library update itself still stands.
    expect(
      notifyLibraryRemoved(["https://example.com/gone"], {
        windowRef: win,
        sessionStorageRef: { getItem: () => null, setItem: () => undefined },
      }),
    ).toBe(false);
    expect(posted).toHaveLength(1);
  });

  it("resolves tag names and drops unknown collection ids", async () => {
    const { win, posted, emit } = createWindow();
    const handle = start(win, { createNonce: () => "n" });
    const { collection } = await createCollection(db, { name: "Known", parentId: null });
    const id = crypto.randomUUID();

    emit(
      deliverEnvelope(
        id,
        handle.nonce,
        draftInput(id, {
          collectionIds: [collection.id, crypto.randomUUID()],
          tagNames: ["Bridge", "reading"],
        }),
      ),
    );

    await vi.waitFor(() => expect(acked(posted)).toHaveLength(1));
    expect((await listCollectionMembers(db, collection.id)).map((r) => r.id)).toEqual([id]);
    expect(await listResourceTags(db, id)).toHaveLength(2);
  });
});
