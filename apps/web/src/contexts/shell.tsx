/** Shell state: collapsed rail is persisted, mobile drawer is transient, and viewMode is a preference rather than URL state. */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { db } from "../persistence/db.ts";
import { getPreference, setPreference } from "../repositories/preferences.ts";

export type ViewMode = "grid" | "list";

interface ShellContextValue {
  collapsed: boolean;
  toggleCollapsed: () => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  drawerTriggerRef: RefObject<HTMLButtonElement | null>;
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
}

const ShellContext = createContext<ShellContextValue | null>(null);

export function ShellProvider({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsedState] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [viewMode, setViewModeState] = useState<ViewMode>("grid");
  const drawerTriggerRef = useRef<HTMLButtonElement>(null);

  // Read the two persisted shell preferences once. A failure is not worth
  // blocking the shell over: defaults are already applied.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [storedSidebar, storedMode] = await Promise.all([
        getPreference(db, "sidebarOpen").catch(() => undefined),
        getPreference(db, "viewMode").catch(() => undefined),
      ]);
      if (cancelled) return;
      if (storedSidebar === "false") setCollapsedState(true);
      if (storedMode === "list" || storedMode === "grid") setViewModeState(storedMode);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsedState((current) => {
      // `sidebarOpen` is the inverse of `collapsed`, so the value to persist is
      // the state as it was before this flip.
      void setPreference(db, "sidebarOpen", String(current)).catch(() => undefined);
      return !current;
    });
  }, []);

  const setViewMode = useCallback((next: ViewMode) => {
    setViewModeState(next);
    void setPreference(db, "viewMode", next).catch(() => undefined);
  }, []);

  return (
    <ShellContext.Provider
      value={{
        collapsed,
        toggleCollapsed,
        drawerOpen,
        setDrawerOpen,
        drawerTriggerRef,
        viewMode,
        setViewMode,
      }}
    >
      {children}
    </ShellContext.Provider>
  );
}

export function useShell(): ShellContextValue {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell must be used within ShellProvider");
  return value;
}
