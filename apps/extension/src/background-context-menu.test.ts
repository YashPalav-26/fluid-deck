/**
 * EXT-005 — context menu registration is idempotent.
 *
 * The service worker re-runs registration on install and on startup. Chrome
 * reports a duplicate menu id through `runtime.lastError`, so the callback
 * pair must remove first, then create, and the create callback must consume
 * that error instead of leaving it "unchecked".
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type CreateProperties = { id: string; title: string; contexts: string[] };

const calls: string[] = [];
let lastErrorReads = 0;
let lastError: { message: string } | undefined;

const contextMenus = {
  removeAll: vi.fn((callback?: () => void) => {
    calls.push("removeAll");
    callback?.();
  }),
  create: vi.fn((properties: CreateProperties, callback?: () => void) => {
    calls.push(`create:${properties.id}`);
    callback?.();
  }),
  onClicked: { addListener: vi.fn() },
};

const browserStub = {
  runtime: {
    id: "test-extension",
    onStartup: { addListener: vi.fn() },
    onInstalled: { addListener: vi.fn() },
    onMessage: { addListener: vi.fn() },
  },
  contextMenus,
  alarms: {
    create: vi.fn(),
    clear: vi.fn(),
    getAll: vi.fn(async () => []),
    onAlarm: { addListener: vi.fn() },
  },
  tabs: {
    query: vi.fn(async () => []),
    get: vi.fn(),
    sendMessage: vi.fn(),
    onRemoved: { addListener: vi.fn() },
    onUpdated: { addListener: vi.fn() },
  },
  commands: { onCommand: { addListener: vi.fn() } },
  storage: {
    local: {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => undefined),
    },
  },
};

Object.defineProperty(browserStub.runtime, "lastError", {
  get() {
    lastErrorReads += 1;
    return lastError;
  },
});

let registerContextMenus: () => Promise<void>;

beforeAll(async () => {
  // WXT injects these globals at build time; the module only needs them to load.
  vi.stubGlobal("browser", browserStub);
  vi.stubGlobal("defineBackground", (definition: () => void) => definition);
  ({ registerContextMenus } = await import("../entrypoints/background.ts"));
});

beforeEach(() => {
  calls.length = 0;
  lastErrorReads = 0;
  lastError = undefined;
  contextMenus.removeAll.mockClear();
  contextMenus.create.mockClear();
});

afterAll(() => {
  vi.unstubAllGlobals();
  delete (globalThis as { __fluidDeck?: unknown }).__fluidDeck;
});

describe("registerContextMenus", () => {
  it("removes existing menus before creating the save item", async () => {
    await registerContextMenus();

    expect(calls).toEqual(["removeAll", "create:fluid-deck:save-page"]);
    expect(contextMenus.create).toHaveBeenCalledWith(
      { id: "fluid-deck:save-page", title: "Save to Fluid Deck", contexts: ["page"] },
      expect.any(Function),
    );
  });

  it("stays idempotent when registration runs again", async () => {
    await registerContextMenus();
    await registerContextMenus();

    expect(calls).toEqual([
      "removeAll",
      "create:fluid-deck:save-page",
      "removeAll",
      "create:fluid-deck:save-page",
    ]);
  });

  it("consumes a duplicate-id runtime.lastError instead of throwing", async () => {
    lastError = { message: "Cannot create item with duplicate id fluid-deck:save-page" };

    await expect(registerContextMenus()).resolves.toBeUndefined();

    expect(lastErrorReads).toBe(1);
  });
});
