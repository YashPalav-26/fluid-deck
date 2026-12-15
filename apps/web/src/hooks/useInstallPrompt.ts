/**
 * Stage 1 — install + offline state for the PWA.
 *
 * `beforeinstallprompt` is the browser's permission to show our own install
 * button; it only fires once the manifest, icons and a service worker are all
 * valid, so the button appearing is itself the signal that the app is
 * installable. `appinstalled` and `display-mode: standalone` both mean "already
 * installed", so the UI shows a badge instead of a button.
 *
 * The service worker registration is read from `virtual:pwa-register` only when
 * the plugin is active; in tests and dev-without-PWA the hook degrades to
 * "not installable, not offline, no update" without throwing.
 */
import { useCallback, useEffect, useState } from "react";

export interface InstallPromptState {
  /** The browser offered an install prompt and we have not used it yet. */
  canInstall: boolean;
  /** Running as an installed app (standalone display mode or appinstalled). */
  installed: boolean;
  /** `navigator.onLine` — false while the browser reports no network. */
  online: boolean;
  /** A new service worker is waiting; `applyUpdate` reloads into it. */
  updateReady: boolean;
}

export interface InstallPromptApi extends InstallPromptState {
  /** Show the browser's install prompt. Resolves true when accepted. */
  promptInstall: () => Promise<boolean>;
  /** Reload into the waiting service worker. */
  applyUpdate: () => void;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
  }
  // iOS Safari's non-standard flag, still the only signal there.
  const navigatorWithStandalone = window.navigator as Navigator & { standalone?: boolean };
  return navigatorWithStandalone.standalone === true;
}

export function useInstallPrompt(): InstallPromptApi {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState<boolean>(() => isStandalone());
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      // Without preventDefault the browser shows its own mini-infobar and the
      // event is gone; we keep it for the Settings button instead.
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferred(null);
    };
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // Service worker updates are only wired when the PWA plugin is present.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    let cancelled = false;
    let registration: ServiceWorkerRegistration | undefined;

    const check = () => {
      if (cancelled || !registration) return;
      if (registration.waiting) setUpdateReady(true);
    };

    void navigator.serviceWorker
      .getRegistration()
      .then((found) => {
        if (cancelled || !found) return;
        registration = found;
        check();
        found.addEventListener("updatefound", () => {
          const installing = found.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              setUpdateReady(true);
            }
          });
        });
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<boolean> => {
    if (!deferred) return false;
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      setDeferred(null);
      return choice.outcome === "accepted";
    } catch {
      return false;
    }
  }, [deferred]);

  const applyUpdate = useCallback(() => {
    void navigator.serviceWorker?.getRegistration().then((registration) => {
      registration?.waiting?.postMessage({ type: "SKIP_WAITING" });
      window.location.reload();
    });
  }, []);

  return {
    canInstall: deferred !== null && !installed,
    installed,
    online,
    updateReady,
    promptInstall,
    applyUpdate,
  };
}
