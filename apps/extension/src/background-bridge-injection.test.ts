/**
 * EXT-004 — bridge recovery on an open app tab.
 *
 * Reloading the unpacked extension drops every content-script context while
 * the app tab keeps running, so `tabs.sendMessage` fails with "receiving end
 * does not exist" and the outbox retries forever. The background must inject
 * the relay into that tab and finish the delivery in the same attempt.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const APP_TAB_ID = 7;
const APP_URL = "http://localhost:5199/deck";
const CAPTURE_ID = "11111111-1111-4111-8111-111111111111";
const BRIDGE_FILES = ["content-scripts/bridge.js"];

type SentMessage = { type?: unknown; captureId?: unknown };

const sent: SentMessage[] = [];
let receiversPresent = false;

const sendMessage = vi.fn(async (_tabId: number, message: unknown) => {
  sent.push(message as SentMessage);
  if (!receiversPresent) {
    throw new Error("Could not establish connection. Receiving end does not exist.");
  }
  return undefined;
});

const executeScript = vi.fn(async () => {
  // Injecting the relay is what makes a receiver exist again.
  receiversPresent = true;
  return [];
});

const record = {
  captureId: CAPTURE_ID,
  payload: {
    captureId: CAPTURE_ID,
    url: "https://example.com/a",
    title: "A",
    capturedAt: 1,
    source: "extension",
  },
  status: "waiting" as const,
  attempts: 5,
  nextAttemptAt: 0,
  createdAt: 1,
};

const stored: Record<string, unknown> = {};

const browserStub = {
  runtime: {
    id: "test-extension",
    getManifest: () => ({
      content_scripts: [
        { matches: ["http://127.0.0.1:5199/*", "http://localhost:5199/*"], js: BRIDGE_FILES },
        { matches: ["<all_urls>"], js: ["content-scripts/capture.js"] },
      ],
    }),
    onStartup: { addListener: vi.fn() },
    onInstalled: { addListener: vi.fn() },
    onMessage: { addListener: vi.fn() },
    lastError: undefined,
  },
  alarms: {
    create: vi.fn(),
    clear: vi.fn(async () => true),
    getAll: vi.fn(async () => []),
    onAlarm: { addListener: vi.fn() },
  },
  scripting: { executeScript },
  tabs: {
    query: vi.fn(async () => [{ id: APP_TAB_ID, url: APP_URL }]),
    get: vi.fn(),
    sendMessage,
    onRemoved: { addListener: vi.fn() },
    onUpdated: { addListener: vi.fn() },
  },
  commands: { onCommand: { addListener: vi.fn() } },
  contextMenus: {
    removeAll: vi.fn((callback?: () => void) => callback?.()),
    create: vi.fn((_properties: unknown, callback?: () => void) => callback?.()),
    onClicked: { addListener: vi.fn() },
  },
  storage: {
    local: {
      get: vi.fn(async (key: string) => ({ [key]: stored[key] })),
      set: vi.fn(async (values: Record<string, unknown>) => {
        Object.assign(stored, values);
      }),
    },
  },
};

type TestApi = {
  transport: { routeAck: (tabId: number, envelope: unknown) => unknown };
  queue: () => unknown[];
};

let reconcile: () => Promise<void>;

beforeAll(async () => {
  vi.stubGlobal("browser", browserStub);
  vi.stubGlobal("defineBackground", (definition: () => void) => definition);
  ({ reconcile } = await import("../entrypoints/background.ts"));
});

beforeEach(() => {
  sent.length = 0;
  receiversPresent = false;
  sendMessage.mockClear();
  executeScript.mockClear();
  for (const key of Object.keys(stored)) delete stored[key];
  stored["fluid-deck:outbox"] = [{ ...record }];
});

afterAll(() => {
  vi.unstubAllGlobals();
  delete (globalThis as { __fluidDeck?: unknown }).__fluidDeck;
});

function api(): TestApi {
  const value = (globalThis as { __fluidDeck?: unknown }).__fluidDeck as TestApi | undefined;
  if (value === undefined) throw new Error("background never exposed its test surface");
  return value;
}

async function waitFor(check: () => boolean, label: string): Promise<void> {
  const startedAt = Date.now();
  while (!check()) {
    if (Date.now() - startedAt > 2_000) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function ackEnvelope(captureId: string) {
  return {
    protocol: "fluiddeck.capture",
    protocolVersion: 1,
    type: "capture.ack",
    messageId: crypto.randomUUID(),
    captureId,
    sentAt: Date.now(),
    senderRole: "webapp",
    payload: { captureId, outcome: "created" },
  };
}

describe("bridge recovery", () => {
  it("injects the relay into an app tab with no receiver and finishes the delivery", async () => {
    const settled = reconcile();

    await waitFor(
      () => sent.some((message) => message.type === "capture.deliver"),
      "the delivery envelope",
    );

    expect(executeScript).toHaveBeenCalledWith({
      target: { tabId: APP_TAB_ID },
      files: BRIDGE_FILES,
    });
    // The envelope was sent after the injection, not before it.
    const deliverIndex = sent.findIndex((message) => message.type === "capture.deliver");
    const firstPingIndex = sent.findIndex((message) => message.type === "fluiddeck:bridge:ping");
    expect(firstPingIndex).toBe(0);
    expect(deliverIndex).toBeGreaterThan(firstPingIndex);

    // The app answered: the queued record is flushed out of the outbox.
    api().transport.routeAck(APP_TAB_ID, ackEnvelope(CAPTURE_ID));
    await settled;

    expect(api().queue()).toEqual([]);
  });

  it("does not inject into a tab that already answers", async () => {
    receiversPresent = true;
    const settled = reconcile();
    await waitFor(
      () => sent.some((message) => message.type === "capture.deliver"),
      "the delivery envelope",
    );
    api().transport.routeAck(APP_TAB_ID, ackEnvelope(CAPTURE_ID));
    await settled;

    expect(executeScript).not.toHaveBeenCalled();
    expect(api().queue()).toEqual([]);
  });
});
