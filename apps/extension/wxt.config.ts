import { defineConfig } from "wxt";

/** MV3 manifest: <all_urls> is required to capture any page; no other host permissions. */
export default defineConfig({
  manifest: ({ browser }) => ({
    name: "Fluid Deck",
    description: "Capture and organize your internet resources. Local-first, zero telemetry.",
    version: "0.1.0",
    permissions: ["storage", "activeTab", "scripting", "contextMenus", "alarms"],
    host_permissions: ["<all_urls>"],
    // Toolbar icon includes its own plate so it reads on any browser chrome.
    icons: {
      16: "icons/icon-16.png",
      32: "icons/icon-32.png",
      48: "icons/icon-48.png",
      128: "icons/icon-128.png",
    },
    action: {
      default_icon: {
        16: "icons/icon-16.png",
        32: "icons/icon-32.png",
        48: "icons/icon-48.png",
        128: "icons/icon-128.png",
      },
    },
    // The only keyboard trigger (Ctrl+Shift+S / ⌘⇧S); rebindable in the browser.
    commands: {
      "save-current-tab": {
        suggested_key: { default: "Ctrl+Shift+S", mac: "Command+Shift+S" },
        description: "Save the current page to Fluid Deck",
      },
    },
    // Firefox MV3 requires a stable add-on ID; the data-collection declaration is
    // "none" because Fluid Deck has zero telemetry (FF 2025 store requirement).
    ...(browser === "firefox"
      ? {
          browser_specific_settings: {
            gecko: {
              id: "extension@fluiddeck.app",
              data_collection_permissions: { required: ["none"] },
            },
          },
        }
      : {}),
  }),
});
