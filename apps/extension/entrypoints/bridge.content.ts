import { createBridgeRelay } from "@fluid-deck/extension-core";
import { APP_ORIGINS } from "../src/bridge-config.ts";

/** Bridge relay content script, injected at document_start on exact app origins; the nonce survives reloads in sessionStorage. */
const RELAY_NONCE_KEY = "fluid-deck:relay-nonce";

export default defineContentScript({
  matches: APP_ORIGINS.map((origin) => `${origin}/*`),
  runAt: "document_start",
  main() {
    // Belt-and-braces: `matches` already restricts injection, but a manifest
    // mistake must never widen the allowlist.
    if (!APP_ORIGINS.some((origin) => origin === location.origin)) return;

    // The background re-injects this script after an extension reload; first instance wins to avoid double-forwarding.
    const scope = window as unknown as { __fluidDeckBridgeRelay?: boolean };
    if (scope.__fluidDeckBridgeRelay === true) return;
    scope.__fluidDeckBridgeRelay = true;

    const relay = createBridgeRelay({
      allowedOrigin: location.origin,
      pageWindow: window,
      postToPage: (message, targetOrigin) => window.postMessage(message, targetOrigin),
      sendToBackground: (message) => {
        try {
          void browser.runtime.sendMessage(message).catch(() => undefined);
        } catch {
          // Background restarting; the outbox retries.
        }
      },
      readNonce: () => {
        try {
          return sessionStorage.getItem(RELAY_NONCE_KEY) ?? "";
        } catch {
          return "";
        }
      },
      writeNonce: (nonce) => {
        try {
          sessionStorage.setItem(RELAY_NONCE_KEY, nonce);
        } catch {
          // Privacy mode: keep the nonce in the closure only.
        }
      },
    });

    window.addEventListener("message", (event) => {
      relay.handlePageMessage(event);
    });

    browser.runtime.onMessage.addListener((message) => {
      relay.handleBackgroundMessage(message);
    });
  },
});
