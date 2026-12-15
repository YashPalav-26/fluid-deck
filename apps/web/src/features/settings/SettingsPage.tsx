/**
 * UI-010 — settings screen. Theme, trash retention, import/export entry points,
 * storage safety, backup reminders, record recovery and the danger zone. Reading
 * width is capped at 720px by the shell; the theme control is a segmented switch
 * because there are only two options and a select hides the alternative.
 *
 * Durability additions (M9):
 * - the persistence badge and the `Protect storage` button act on the browser's
 *   own `navigator.storage` state, not on a value cached at boot;
 * - the backup card uses the shared `services/backup.ts` rules, the same ones the
 *   session toast uses, so the two cannot disagree;
 * - quarantined rows are inspected here and repaired or deleted by explicit click;
 * - the integrity action repairs join rows and tag counters only, never a resource.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DEFAULT_PURGE_RETENTION_DAYS } from "@fluid-deck/core";
import { Moon, Sun } from "lucide-react";
import { LayoutGroup } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@fluid-deck/ui";
import { SPRING_CONTROL } from "../../motion/presets.ts";
import { db } from "../../persistence/db.ts";
import { listQuarantined, type QuarantinedRecord } from "../../persistence/quarantine.ts";
import { getArchiveStorageStats, purgeAllResourceArchives } from "../../repositories/archives.ts";
import { getPreference, setPreference } from "../../repositories/preferences.ts";
import { notifyArchiveSnapshotsPreference } from "../../bridge/inbox.ts";
import { deleteQuarantinedRow, repairQuarantinedResource } from "../../services/recovery.ts";
import { repairLibraryOrphans } from "../../services/integrity.ts";
import {
  BACKUP_DISMISSED_PREFERENCE,
  BACKUP_STALE_DAYS,
  backupAgeDays,
  backupMessage,
  backupNeedsReminder,
  backupStatus,
} from "../../services/backup.ts";
import {
  formatBytes,
  readStorageEstimate,
  requestPersistentStorage,
  STORAGE_GUARANTEE,
  STORAGE_STEPS,
  storageAdvice,
  storageLevel,
  storageRatio,
  type StorageLevel,
} from "../../services/storage.ts";
import { useAnimatedTheme } from "../../motion/useAnimatedTheme.ts";
import { useToast } from "../../contexts/toast.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/Input.tsx";
import { ImportDialog } from "../import-export/ImportDialog.tsx";
import { ConfirmDialog } from "../dialogs/ConfirmDialog.tsx";
import { EmptyTrashButton, PurgeExpiredButton } from "../trash/TrashActions.tsx";
import { useTrashCounts, useLoadSampleLibrary } from "../../hooks/queries.ts";
import { useInstallPrompt } from "../../hooks/useInstallPrompt.ts";
import { Blur, blurStaggerDelay } from "../../components/ui/animate/blur.tsx";

/** Short label for the readout; the advice line carries the sentence. */
const STORAGE_LABEL: Record<StorageLevel, string> = {
  ok: "Room to spare",
  warning: "Nearly full",
  full: "Full",
  unknown: "Not reported",
};

async function readPrefs() {
  const [theme, days, lastBackupAt, dismissedAt, archiveSnapshotsEnabled] = await Promise.all([
    getPreference(db, "theme").catch(() => undefined),
    getPreference(db, "purgeRetentionDays").catch(() => undefined),
    getPreference(db, "lastBackupAt").catch(() => undefined),
    getPreference(db, "backupReminderDismissedAt").catch(() => undefined),
    getPreference(db, "archiveSnapshotsEnabled").catch(() => undefined),
  ]);
  return {
    theme: theme === "dark" || theme === "light" ? theme : "light",
    days: Number(days) || DEFAULT_PURGE_RETENTION_DAYS,
    lastBackupAt: lastBackupAt ?? "",
    dismissedAt: dismissedAt ?? "",
    archiveSnapshotsEnabled: archiveSnapshotsEnabled === "true",
  };
}

/** Live (not trashed) resources; the reminder threshold counts what a backup saves. */
async function countLibraryResources(): Promise<number> {
  return db.resources.filter((row) => row.deletedAt === null).count();
}

interface SettingsPageProps {
  /** The export dialog is mounted by `App` (it needs the grid's selection and view). */
  onExport?: () => void;
}

function Section({
  index = 0,
  title,
  description,
  children,
}: {
  /** Position on the page; feeds the reveal delay. */
  index?: number;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-line pt-6 first:border-t-0 first:pt-0">
      {/* The reveal wraps the copy and the controls, not the section's border,
          and it never delays focus: a field is typeable during the blur. */}
      <Blur inView initialBlur={6} delay={blurStaggerDelay(index)}>
        <h3 className="text-sm font-medium text-ink">{title}</h3>
        {description ? <p className="mt-1 text-sm text-ink-2">{description}</p> : null}
        <div className="mt-3">{children}</div>
      </Blur>
    </section>
  );
}

export function SettingsPage({ onExport }: SettingsPageProps) {
  // The same hook the header's toggle uses: both theme controls play the
  // identical 700ms View Transitions wipe, and both persist the choice.
  const { theme, switchTheme } = useAnimatedTheme();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const loadSample = useLoadSampleLibrary();
  const install = useInstallPrompt();
  const prefs = useQuery({ queryKey: ["prefs"], queryFn: readPrefs });
  const [days, setDays] = useState(String(DEFAULT_PURGE_RETENTION_DAYS));
  const [importOpen, setImportOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<QuarantinedRecord | null>(null);
  const [archivePurgeOpen, setArchivePurgeOpen] = useState(false);
  // Always fresh: the number the user acts on must not be a five-minute-old cache.
  const storage = useQuery({
    queryKey: ["storage-estimate"],
    queryFn: () => readStorageEstimate(),
  });
  const level: StorageLevel = storage.data ? storageLevel(storage.data) : "unknown";
  const advice = storageAdvice(level);
  const ratio = storage.data ? storageRatio(storage.data) : null;
  const percent = ratio === null ? null : Math.round(ratio * 100);
  const persisted = storage.data?.persisted ?? false;

  const libraryCount = useQuery({ queryKey: ["resource-count"], queryFn: countLibraryResources });
  const archiveStats = useQuery({
    queryKey: ["archive-stats"],
    queryFn: () => getArchiveStorageStats(db),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const archiveCount = archiveStats.data?.count ?? 0;
  const archiveBytes = archiveStats.data?.bytes ?? 0;
  // Memory-only quarantine list: re-read on mount, or a reload shows nothing.
  const quarantine = useQuery({
    queryKey: ["quarantine"],
    queryFn: async () => listQuarantined(),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const quarantined = quarantine.data ?? [];

  useEffect(() => {
    if (prefs.data) setDays(String(prefs.data.days));
  }, [prefs.data]);

  const mutatePrefs = useMutation({
    mutationFn: async (values: { days: string }) => {
      await setPreference(db, "purgeRetentionDays", values.days);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["prefs"] });
      // The saved window feeds the trash counts, so they have to be re-read.
      void queryClient.invalidateQueries({ queryKey: ["trash-counts"] });
      pushToast("Settings saved");
    },
    onError: () => pushToast("Could not save settings"),
  });

  const toggleArchive = useMutation({
    mutationFn: async (enabled: boolean) => {
      await setPreference(db, "archiveSnapshotsEnabled", enabled ? "true" : "false");
      notifyArchiveSnapshotsPreference(enabled);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["prefs"] });
      pushToast("Offline snapshot setting saved");
    },
    onError: () => pushToast("Could not save the offline snapshot setting"),
  });

  const purgeArchives = useMutation({
    mutationFn: () => purgeAllResourceArchives(db),
    onSuccess: (removed) => {
      setArchivePurgeOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["archive-stats"] });
      void queryClient.invalidateQueries({ queryKey: ["storage-estimate"] });
      pushToast(
        removed.count === 0
          ? "No HTML snapshots to purge"
          : `Purged ${removed.count} HTML snapshot${removed.count === 1 ? "" : "s"}`,
      );
    },
    onError: () => pushToast("Could not purge HTML snapshots"),
  });

  const protect = useMutation({
    mutationFn: () => requestPersistentStorage(),
    onSuccess: (granted) => {
      void storage.refetch();
      pushToast(
        granted
          ? "This browser now keeps your library under disk pressure"
          : "The browser did not grant protection",
      );
    },
    onError: () => pushToast("Could not request storage protection"),
  });

  const dismissReminder = useMutation({
    mutationFn: async () => {
      await setPreference(db, BACKUP_DISMISSED_PREFERENCE, new Date().toISOString());
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["prefs"] });
      pushToast("Reminder hidden for two weeks");
    },
    onError: () => pushToast("Could not save the reminder choice"),
  });

  const repair = useMutation({
    mutationFn: (record: QuarantinedRecord) => repairQuarantinedResource(db, record),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["quarantine"] });
      void queryClient.invalidateQueries({ queryKey: ["resources"] });
      void queryClient.invalidateQueries({ queryKey: ["resource-count"] });
      pushToast(
        result.repaired
          ? "Record repaired and restored to the capture inbox"
          : (result.reason ?? "Could not repair the record"),
      );
    },
    onError: () => pushToast("Could not repair the record"),
  });

  const remove = useMutation({
    mutationFn: (record: QuarantinedRecord) => deleteQuarantinedRow(db, record),
    onSuccess: () => {
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["quarantine"] });
      pushToast("Quarantined record deleted");
    },
    onError: () => pushToast("Could not delete the record"),
  });

  const health = useMutation({
    mutationFn: () => repairLibraryOrphans(db),
    onSuccess: (outcome) => {
      void queryClient.invalidateQueries({ queryKey: ["quarantine"] });
      void queryClient.invalidateQueries({ queryKey: ["resources"] });
      void queryClient.invalidateQueries({ queryKey: ["tags"] });
      void queryClient.invalidateQueries({ queryKey: ["collections"] });
      pushToast(
        outcome.report.ok
          ? "Integrity check passed"
          : "Integrity check found problems to review below",
      );
    },
    onError: () => pushToast("The integrity check could not finish"),
  });

  // The window the delete path will use: the field the user is looking at,
  // falling back to the default exactly like the purge call did.
  const effectiveDays = Number(days) || DEFAULT_PURGE_RETENTION_DAYS;
  // Both counts come from the same rows and the same boundary rule the delete
  // path uses, so each button announces what it will actually destroy.
  const trashCounts = useTrashCounts(effectiveDays);
  const totalTrashCount = trashCounts.data?.totalTrashCount ?? 0;
  const expiredTrashCount = trashCounts.data?.expiredTrashCount ?? 0;

  const now = Date.now();
  const backup = backupStatus(prefs.data?.lastBackupAt, libraryCount.data ?? 0, now);
  const backupAge = backupAgeDays(prefs.data?.lastBackupAt, now);
  const dismissedAge = backupAgeDays(prefs.data?.dismissedAt, now);
  const reminderHidden = dismissedAge !== null && dismissedAge <= BACKUP_STALE_DAYS;
  const showReminder = backupNeedsReminder(backup) && !reminderHidden;
  const problemCount = health.data
    ? health.data.report.invalid.length +
      health.data.report.orphanJoins.length +
      health.data.report.usageMismatches.length +
      health.data.report.missingCanonicalUrl.length +
      health.data.report.duplicateCanonicalUrls.length +
      health.data.report.brokenParents.length
    : 0;

  return (
    <section aria-label="Settings">
      <header className="mb-6">
        <h2 className="text-xl font-semibold tracking-[-0.01em] text-ink">Settings</h2>
        <p className="mt-0.5 text-sm text-ink-2">Preferences are stored locally in this browser.</p>
      </header>

      <div className="space-y-6">
        <Section
          index={0}
          title="Appearance"
          description="Dark is the designed theme; light is warm neutral."
        >
          <div
            role="group"
            aria-label="Theme"
            className="inline-flex rounded-control border border-line-strong p-0.5"
          >
            <LayoutGroup id="theme">
              {[
                { value: "light" as const, label: "Light", icon: Sun },
                { value: "dark" as const, label: "Dark", icon: Moon },
              ].map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={theme === value}
                  onClick={() => {
                    // Switching to the theme already shown is a no-op, not a wipe.
                    if (theme === value) return;
                    switchTheme(value);
                    void queryClient.invalidateQueries({ queryKey: ["prefs"] });
                  }}
                  className={cn(
                    "relative inline-flex h-8 items-center gap-1.5 rounded-[4px] px-3 text-sm",
                    "transition-colors duration-[120ms] ease-deck",
                    theme === value ? "font-medium text-ink" : "text-ink-3 hover:text-ink",
                  )}
                >
                  {theme === value ? (
                    <m.span
                      aria-hidden="true"
                      layoutId="theme-indicator"
                      transition={SPRING_CONTROL}
                      className="absolute inset-0 rounded-[4px] bg-raised"
                    />
                  ) : null}
                  <Icon aria-hidden="true" className="relative h-3.5 w-3.5" strokeWidth={1.75} />
                  <span className="relative">{label}</span>
                </button>
              ))}
            </LayoutGroup>
          </div>
        </Section>

        <Section
          index={1}
          title="Trash retention"
          description="Items in trash older than this are eligible for purge (explicit confirm required)."
        >
          <label className="flex w-fit flex-col gap-1.5">
            <span className="text-xs text-ink-3">Retention in days</span>
            <Input
              type="number"
              min={0}
              value={days}
              onChange={(event) => setDays(event.target.value)}
              className="w-32"
            />
          </label>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={() => mutatePrefs.mutate({ days })}
            disabled={mutatePrefs.isPending}
          >
            Save retention
          </Button>
        </Section>

        <Section
          index={2}
          title="Import"
          description="Bring in browser bookmarks (HTML) or a Raindrop export (JSON). You see a preview and resolve duplicates before anything is saved."
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
              Import bookmarks…
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                loadSample.mutate(undefined, {
                  onSuccess: (result) => {
                    if (result.addedCount === 0) {
                      pushToast("Sample library is already loaded");
                      return;
                    }
                    pushToast(`Loaded ${result.addedCount} sample resources`);
                  },
                  onError: () => pushToast("Could not load the sample library"),
                })
              }
              disabled={loadSample.isPending}
            >
              {loadSample.isPending ? "Loading sample…" : "Load sample library"}
            </Button>
          </div>
        </Section>

        <Section
          index={3}
          title="Export"
          description="Download everything, the current filter, a selection, or one collection, as JSON, HTML bookmarks, Markdown or CSV."
        >
          <Button variant="secondary" size="sm" onClick={() => onExport?.()}>
            Export library…
          </Button>
        </Section>

        <Section
          index={4}
          title="App & Offline"
          description="Install Fluid Deck as an app and keep it working without a connection."
        >
          <div className="flex flex-wrap items-center gap-2">
            {install.installed ? (
              <span
                data-testid="install-badge"
                className="rounded-full border border-accent/40 bg-accent-soft px-2 py-0.5 text-xs text-ink"
              >
                Installed as app
              </span>
            ) : install.canInstall ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  void install.promptInstall().then((accepted) => {
                    if (accepted) pushToast("Installing Fluid Deck");
                  })
                }
              >
                Install Fluid Deck
              </Button>
            ) : (
              <p className="text-sm text-ink-2" data-testid="install-hint">
                Use your browser's install option to add Fluid Deck to this device.
              </p>
            )}
          </div>
          <p className="mt-2 text-sm text-ink-2" data-testid="offline-status">
            {install.online
              ? "Online — your library is stored on this device and works without a connection."
              : "Offline — your library is still available from this device."}
          </p>
        </Section>

        <Section
          index={5}
          title="Storage"
          description="How much room this browser gives your library, and what happens when it runs out."
        >
          <div className="rounded-control border border-line bg-raised p-3">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm text-ink" data-testid="storage-usage">
                {storage.isLoading
                  ? "Reading storage use…"
                  : storage.data === undefined || storage.data.usage === null
                    ? "Usage is not reported by this browser."
                    : `${formatBytes(storage.data.usage)} used${
                        storage.data.quota === null ? "" : ` of ${formatBytes(storage.data.quota)}`
                      }`}
              </p>
              <span
                data-testid="storage-level"
                className={cn("shrink-0 text-xs", level === "full" ? "text-danger" : "text-ink-3")}
              >
                {STORAGE_LABEL[level]}
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Browser storage used"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent ?? 0}
              aria-valuetext={percent === null ? "Usage not reported" : `${percent}% used`}
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-line"
            >
              <div
                aria-hidden="true"
                className={cn(
                  "h-full rounded-full transition-[width] duration-[180ms] ease-deck",
                  level === "full" ? "bg-danger" : "bg-accent",
                )}
                style={{ width: `${percent ?? 0}%` }}
              />
            </div>

            <p className="mt-2 text-sm text-ink-2" data-testid="storage-advice">
              {advice.headline}
              {advice.detail === "" ? null : ` ${advice.detail}`}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span
                data-testid="storage-persistence"
                className={cn(
                  "rounded-full border px-2 py-0.5 text-xs",
                  persisted
                    ? "border-accent/40 bg-accent-soft text-ink"
                    : "border-line-strong text-ink-2",
                )}
              >
                {persisted ? "Protected (Persistent)" : "Best-effort (Browser may evict)"}
              </span>
              {persisted ? null : (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => protect.mutate()}
                  disabled={protect.isPending}
                >
                  {protect.isPending ? "Asking…" : "Protect storage"}
                </Button>
              )}
            </div>
            <p className="mt-1 text-xs text-ink-3">
              {persisted
                ? "This browser promised to keep the data on this device."
                : "This browser may clear the data if the device runs short of space. Protecting it asks the browser to keep it."}
            </p>
          </div>

          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink-2">
            {STORAGE_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-ink-3">{STORAGE_GUARANTEE}</p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={() => void storage.refetch()}
            disabled={storage.isFetching}
          >
            Check again
          </Button>

          <div
            data-testid="archive-storage"
            className="mt-4 rounded-control border border-line bg-raised p-3"
          >
            <label className="flex items-start gap-2 text-sm text-ink">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={prefs.data?.archiveSnapshotsEnabled ?? false}
                disabled={prefs.isLoading || toggleArchive.isPending}
                onChange={(event) => toggleArchive.mutate(event.target.checked)}
              />
              <span>
                Save offline HTML snapshots
                <span className="mt-0.5 block text-xs text-ink-3">
                  When on, captures made with the browser extension also save a self-contained HTML
                  copy of the page for offline viewing. Off by default to save disk space.
                </span>
              </span>
            </label>
            <p className="mt-3 text-sm text-ink-2" data-testid="archive-stats">
              {archiveStats.isLoading
                ? "Reading HTML snapshots…"
                : `${archiveCount} HTML snapshot${archiveCount === 1 ? "" : "s"} · ${formatBytes(archiveBytes)}`}
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-2"
              disabled={archiveCount === 0 || purgeArchives.isPending}
              onClick={() => setArchivePurgeOpen(true)}
            >
              Purge all HTML snapshots
            </Button>
            <p className="mt-1 text-xs text-ink-3">
              Purging removes saved snapshots only. Bookmarks, notes and Reader View text stay
              intact.
            </p>
          </div>
        </Section>

        <Section
          index={6}
          title="Backup"
          description="This library lives only in this browser. A backup file is the only copy that survives it."
        >
          {showReminder ? (
            <div
              data-testid="backup-reminder"
              className="rounded-control border border-warning/40 bg-warning/10 p-3"
            >
              <p className="text-sm text-ink">{backupMessage(backup, backupAge)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="primary" size="sm" onClick={() => onExport?.()}>
                  Export backup now
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => dismissReminder.mutate()}
                  disabled={dismissReminder.isPending}
                >
                  Remind me later
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-ink-2" data-testid="backup-status">
              {backupMessage(backup, backupAge)}
            </p>
          )}
        </Section>

        <Section
          index={7}
          title="Data health"
          description="Quarantined records are kept, not deleted. They are hidden from the library while you decide what to do with them."
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => health.mutate()}
              disabled={health.isPending}
            >
              {health.isPending ? "Checking…" : "Run integrity check & repair orphans"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void quarantine.refetch()}>
              Refresh list
            </Button>
          </div>

          {health.data ? (
            <p role="status" data-testid="integrity-summary" className="mt-2 text-sm text-ink-2">
              {health.data.report.ok
                ? `No problems found. ${health.data.removedJoins} orphaned join ${
                    health.data.removedJoins === 1 ? "row" : "rows"
                  } removed, ${health.data.fixedUsageCounts} tag ${
                    health.data.fixedUsageCounts === 1 ? "count" : "counts"
                  } fixed.`
                : `${problemCount} problem${problemCount === 1 ? "" : "s"} remain. ${health.data.removedJoins} orphaned join ${
                    health.data.removedJoins === 1 ? "row" : "rows"
                  } removed, ${health.data.fixedUsageCounts} tag ${
                    health.data.fixedUsageCounts === 1 ? "count" : "counts"
                  } fixed.`}
            </p>
          ) : null}

          {quarantined.length === 0 ? (
            <p className="mt-3 text-sm text-ink-2" data-testid="quarantine-empty">
              No quarantined records.
            </p>
          ) : (
            <ul className="mt-3 space-y-2" aria-label="Quarantined records">
              {quarantined.map((record) => {
                const key = `${record.store}:${record.id}`;
                return (
                  <li
                    key={key}
                    data-testid="quarantine-row"
                    className="rounded-control border border-line bg-raised p-3"
                  >
                    <p className="text-sm text-ink">
                      {record.store}
                      <span className="text-ink-3"> · {record.id}</span>
                    </p>
                    <p className="mt-1 text-xs text-ink-2">{record.reason}</p>
                    {record.preview === "" ? null : (
                      <p className="mt-1 break-all font-mono text-xs text-ink-3">
                        {record.preview}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-2">
                      {record.store === "resources" ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => repair.mutate(record)}
                          disabled={repair.isPending}
                        >
                          Repair &amp; restore
                        </Button>
                      ) : null}
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => setDeleteTarget(record)}
                        disabled={remove.isPending}
                      >
                        Delete permanently
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section
          index={8}
          title="Danger zone"
          description={
            totalTrashCount === 0
              ? "Trash is empty — nothing to purge."
              : `${totalTrashCount} item${totalTrashCount === 1 ? "" : "s"} in trash (${expiredTrashCount} older than ${effectiveDays} days).`
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <PurgeExpiredButton expiredCount={expiredTrashCount} retentionDays={effectiveDays} />
            <EmptyTrashButton totalCount={totalTrashCount} />
          </div>
        </Section>
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete this quarantined record permanently?"
        description={
          deleteTarget === null
            ? ""
            : `${deleteTarget.store} · ${deleteTarget.id} will be removed from this browser. This cannot be undone.`
        }
        confirmLabel="Delete permanently"
        isPending={remove.isPending}
        onConfirm={() => {
          if (deleteTarget) remove.mutate(deleteTarget);
        }}
      />

      <ConfirmDialog
        open={archivePurgeOpen}
        onOpenChange={setArchivePurgeOpen}
        title={`Purge all ${archiveCount} HTML snapshot${archiveCount === 1 ? "" : "s"}?`}
        description="This permanently deletes every saved offline HTML snapshot to free disk space. Bookmarks, notes and Reader View text are kept."
        confirmLabel="Purge all HTML snapshots"
        isPending={purgeArchives.isPending}
        onConfirm={() => purgeArchives.mutate()}
      />

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
    </section>
  );
}
