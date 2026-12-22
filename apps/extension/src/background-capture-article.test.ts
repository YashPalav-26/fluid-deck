import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OUTBOX_STORAGE_KEY,
  POPUP_PREVIEW_MESSAGE,
  READ_METADATA_MESSAGE,
  type CaptureMetadata,
} from "@fluid-deck/extension-core";

const TAB_ID = 7;
const EXTENSION_ID = "test-extension";

type MessageListener = (message: unknown, sender: unknown) => unknown;
type ExecuteScriptDetails = { target: { tabId: number }; files: string[] };

let messageListener: MessageListener | null = null;
const stored: Record<string, unknown> = {};
const metadata: CaptureMetadata = {
  title: "Docs Page",
  description: "Metadata only",
  ogType: "website",
  status: "complete",
  notes: [],
};
const article = {
  articleText: "Full article body with enough words to be an article.",
  articleHtml: "<p>Full article body with enough words to be an article.</p>",
  byline: "Ada",
  siteName: "Example Docs",
  wordCount: 42,
};

const sendMessage = vi.fn(async (_tabId: number, message: unknown) => {
  const type = (message as { type?: unknown } | null)?.type;
  if (type === READ_METADATA_MESSAGE) return metadata;
  if (type === "fluiddeck:bridge:ping") throw new Error("Receiving end does not exist");
  return undefined;
});

const executeScript = vi.fn(async (details: ExecuteScriptDetails) => {
  if (details.files.includes("readability.js")) return [{ result: article }];
  return [];
});

const browserStub = {
  runtime: {
    id: EXTENSION_ID,
    getManifest: () => ({ content_scripts: [] }),
    onStartup: { addListener: vi.fn() },
    onInstalled: { addListener: vi.fn() },
    onMessage: {
      addListener: (listener: MessageListener) => {
        messageListener = listener;
      },
    },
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
    query: vi.fn(async () => []),
    get: vi.fn(async (tabId: number) => ({
      id: tabId,
      windowId: 1,
      url: "https://docs.example.com/guide",
      favIconUrl: "",
    })),
    sendMessage,
    captureVisibleTab: vi.fn(async () => {
      throw new Error("viewport unavailable");
    }),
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
    onChanged: { addListener: vi.fn() },
  },
};

type TestApi = {
  captureTab: (
    tab: { id?: number; url?: string },
    trigger: "command",
  ) => Promise<{ status: string; captureId?: string }>;
  queue: () => Array<{ payload: Record<string, unknown> }>;
};

let api: TestApi;

beforeAll(async () => {
  vi.stubGlobal("browser", browserStub);
  vi.stubGlobal("defineBackground", (definition: () => void) => definition);
  const module = await import("../entrypoints/background.ts");
  (module.default as unknown as () => void)();
  api = (globalThis as { __fluidDeck?: TestApi }).__fluidDeck as TestApi;
});

beforeEach(() => {
  executeScript.mockClear();
  sendMessage.mockClear();
  for (const key of Object.keys(stored)) delete stored[key];
});

afterAll(() => {
  vi.unstubAllGlobals();
  delete (globalThis as { __fluidDeck?: unknown }).__fluidDeck;
});

describe("background preview and capture article paths", () => {
  it("answers popup preview from metadata without injecting Readability", async () => {
    expect(messageListener).not.toBeNull();
    const result = await messageListener!(
      { type: POPUP_PREVIEW_MESSAGE, tabId: TAB_ID },
      { id: EXTENSION_ID, tab: { url: `chrome-extension://${EXTENSION_ID}/popup.html` } },
    );

    expect(result).toEqual({ detectedType: "docs" });
    expect(executeScript).not.toHaveBeenCalled();
    expect(
      sendMessage.mock.calls.some(
        ([, message]) => (message as { type?: unknown } | null)?.type === READ_METADATA_MESSAGE,
      ),
    ).toBe(true);
  });

  it("injects Readability only for a full capture and queues the article fields", async () => {
    const result = await api.captureTab(
      { id: TAB_ID, url: "https://github.com/org/repo" },
      "command",
    );

    expect(result.status).toBe("accepted");
    expect(executeScript).toHaveBeenCalledWith({
      target: { tabId: TAB_ID },
      files: ["readability.js"],
    });
    const records = api.queue();
    expect(records).toHaveLength(1);
    expect(records[0]?.payload).toMatchObject({
      articleText: article.articleText,
      articleHtml: article.articleHtml,
      byline: "Ada",
      siteName: "Example Docs",
      wordCount: 42,
    });
    expect(stored[OUTBOX_STORAGE_KEY]).toHaveLength(1);
  });
});
