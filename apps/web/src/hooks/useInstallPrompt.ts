/** PWA install and offline state; installability comes from beforeinstallprompt, and the hook degrades cleanly without the PWA plugin. */
import { useCallback, useEffect, useState } from "react";

export interface InstallPromptState {
  canInstall: boolean;
  installed: boolean;
  online: boolean;
  /** A new service worker is waiting; `applyUpdate` reloads into it. */
  updateReady: boolean;
}

export interface InstallPromptApi extends InstallPromptState {
  promptInstall: () => Promise<boolean>;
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
