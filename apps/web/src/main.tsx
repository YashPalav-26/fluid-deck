import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "./App.tsx";
import { Button } from "./components/ui/Button.tsx";
import { ThemeProvider } from "./contexts/theme.tsx";
import { ShellProvider } from "./contexts/shell.tsx";
import { ToastProvider } from "./contexts/toast.tsx";
import { MotionRoot } from "./motion/MotionRoot.tsx";
import { db, openDatabase } from "./persistence/db.ts";
import { requestPersistentStorage } from "./services/storage.ts";
import { checkIntegrity } from "./persistence/integrity.ts";
import type { IntegrityReport } from "./persistence/integrity.ts";
import { startInbox } from "./bridge/inbox.ts";
import { backfillResourceTypes } from "./services/type-backfill.ts";
import { startCoverColorInit } from "./services/cover-colors.ts";
import { invalidateResourceQueries } from "./hooks/queries.ts";
import { startSearch } from "./services/search.ts";
import "./index.css";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Missing #root element");
const appRoot: HTMLElement = rootElement;

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 0 } },
});

function render(app: React.ReactNode) {
  createRoot(appRoot).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionRoot>
          <ThemeProvider>
            <ShellProvider>
              <ToastProvider>{app}</ToastProvider>
            </ShellProvider>
          </ThemeProvider>
        </MotionRoot>
      </QueryClientProvider>
    </StrictMode>,
  );
}

/** Opens Dexie, runs the read-only integrity check, then renders; a database failure shows an error screen, never a blank page. */
async function bootstrap(): Promise<void> {
  try {
    await openDatabase();
    // Durability: ask the browser once to keep this origin's data under disk
    // pressure. Unsupported browsers and private mode resolve false, never throw.
    void requestPersistentStorage();
    const integrity: IntegrityReport = await checkIntegrity(db);
    // Older bookmarks saved before type detection carry `other`; classify them
    // from their URL before the UI reads the library. A failure never blocks boot.
    await backfillResourceTypes(db).catch((error) => {
      console.error("[Fluid Deck] type backfill failed", error);
    });
    // Cover colors must be settled before any save handler assigns the next color.
    await startCoverColorInit(db);
    // The capture inbox attaches only after IndexedDB is open, so an
    // inbound deliver can never race a closed database. A bridge failure must
    // not take down the app shell.
    try {
      startInbox({
        database: db,
        onCommitted: () => void invalidateResourceQueries(queryClient),
      });
    } catch (error) {
      console.error("[Fluid Deck] capture bridge unavailable", error);
    }
    render(<App integrity={integrity} />);
    // Build the index in a lazy module worker after first paint,
    // with a bounded main-thread fallback. Never blocks DB boot or browse.
    void startSearch(db).catch((error) => {
      console.error("[Fluid Deck] search index build failed", error);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    render(
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-6">
        <h1 className="text-xl font-semibold tracking-[-0.01em]">Database unavailable</h1>
        <p role="alert" className="text-sm text-ink-2">
          Fluid Deck could not open its local database ({message}). Your data has not been deleted.
          Free some storage space and reload, or restore from a JSON backup.
        </p>
        <Button variant="secondary" className="w-fit" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </main>,
    );
  }
}

void bootstrap();
