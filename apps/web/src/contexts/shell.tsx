/**
 * UI-003 shell context. Two independent pieces of state:
 * - `collapsed` is the desktop rail (248px <-> 56px) and is a preference, so it
 *   survives a reload through the same store the theme uses;
 * - `drawerOpen` is the transient mobile drawer and is never persisted.
 *
 * `viewMode` lives here too: the toolbar sets it, the grid reads it, and it is
 * a preference rather than URL state because it does not describe a result set.
 */
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { db } from "../persistence/db.ts";
import { getPreference, setPreference } from "../repositories/preferences.ts";

export type ViewMode = "grid" | "list";

interface ShellContextValue {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  toggleCollapsed: () => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
}

const ShellContext = createContext<ShellContextValue | null>(null);

export function ShellProvider({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsedState] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [viewMode, setViewModeState] = useState<ViewMode>("grid");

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

  const setCollapsed = useCallback((next: boolean) => {
    setCollapsedState(next);
    void setPreference(db, "sidebarOpen", String(!next)).catch(() => undefined);
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsedState((current) => {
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
        setCollapsed,
        toggleCollapsed,
        drawerOpen,
        setDrawerOpen,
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
