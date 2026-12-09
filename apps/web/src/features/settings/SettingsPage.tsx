/**
 * UI-010 — settings screen. Theme, trash retention, import/export entry points
 * and the danger zone. Reading width is capped at 720px by the shell; the theme
 * control is a segmented switch because there are only two options and a select
 * hides the alternative.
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
import { getPreference, setPreference } from "../../repositories/preferences.ts";
import { listTrashedResources, purgeDeletedResources } from "../../repositories/resources.ts";
import {
  formatBytes,
  readStorageEstimate,
  STORAGE_GUARANTEE,
  STORAGE_STEPS,
  storageAdvice,
  storageLevel,
  storageRatio,
  type StorageLevel,
} from "../../services/storage.ts";
import { useTheme } from "../../contexts/theme.tsx";
import { useToast } from "../../contexts/toast.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Input } from "../../components/ui/Input.tsx";
import { ConfirmDialog } from "../dialogs/ConfirmDialog.tsx";
import { ImportDialog } from "../import-export/ImportDialog.tsx";

/** Short label for the readout; the advice line carries the sentence. */
const STORAGE_LABEL: Record<StorageLevel, string> = {
  ok: "Room to spare",
  warning: "Nearly full",
  full: "Full",
  unknown: "Not reported",
};

async function readPrefs() {
  const [theme, days] = await Promise.all([
    getPreference(db, "theme").catch(() => undefined),
    getPreference(db, "purgeRetentionDays").catch(() => undefined),
  ]);
  return {
    theme: theme === "dark" || theme === "light" ? theme : "light",
    days: Number(days) || DEFAULT_PURGE_RETENTION_DAYS,
  };
}

interface SettingsPageProps {
  /** The export dialog is mounted by `App` (it needs the grid's selection and view). */
  onExport?: () => void;
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-line pt-6 first:border-t-0 first:pt-0">
      <h3 className="text-sm font-medium text-ink">{title}</h3>
      {description ? <p className="mt-1 text-sm text-ink-2">{description}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function SettingsPage({ onExport }: SettingsPageProps) {
  const { theme, setTheme } = useTheme();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const prefs = useQuery({ queryKey: ["prefs"], queryFn: readPrefs });
  const [days, setDays] = useState(String(DEFAULT_PURGE_RETENTION_DAYS));
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const trashed = useQuery({
    queryKey: ["trashed-count"],
    queryFn: () => listTrashedResources(db),
  });
  // Always fresh: the number the user acts on must not be a five-minute-old cache.
  const storage = useQuery({
    queryKey: ["storage-estimate"],
    queryFn: () => readStorageEstimate(),
  });
  const level: StorageLevel = storage.data ? storageLevel(storage.data) : "unknown";
  const advice = storageAdvice(level);
  const ratio = storage.data ? storageRatio(storage.data) : null;
  const percent = ratio === null ? null : Math.round(ratio * 100);

  useEffect(() => {
    if (prefs.data) setDays(String(prefs.data.days));
  }, [prefs.data]);

  const mutatePrefs = useMutation({
    mutationFn: async (values: { theme?: string; days?: string }) => {
      if (values.theme) {
        await setPreference(db, "theme", values.theme);
        setTheme(values.theme === "dark" ? "dark" : "light");
      }
      if (values.days) await setPreference(db, "purgeRetentionDays", values.days);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["prefs"] });
      pushToast("Settings saved");
    },
    onError: () => pushToast("Could not save settings"),
  });

  const purge = useMutation({
    mutationFn: (retentionDays: number) =>
      purgeDeletedResources(db, { confirm: true, retentionDays }),
    onSuccess: ({ purged }) => {
      setPurgeOpen(false);
      pushToast(`Purged ${purged} items`);
      void queryClient.invalidateQueries({ queryKey: ["trashed-count"] });
      void queryClient.invalidateQueries({ queryKey: ["resources"] });
    },
    onError: () => pushToast("Purge failed"),
  });

  const trashedCount = trashed.data?.length ?? 0;

  return (
    <section aria-label="Settings">
      <header className="mb-6">
        <h2 className="text-xl font-semibold tracking-[-0.01em] text-ink">Settings</h2>
        <p className="mt-0.5 text-sm text-ink-2">Preferences are stored locally in this browser.</p>
      </header>

      <div className="space-y-6">
        <Section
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
                  onClick={() => mutatePrefs.mutate({ theme: value })}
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
          title="Trash retention"
          description="Items in trash older than this are eligible for purge (explicit confirm required)."
        >
          <label className="block">
            <span className="text-xs text-ink-3">Retention in days</span>
            <Input
              type="number"
              min={0}
              value={days}
              onChange={(event) => setDays(event.target.value)}
              className="mt-1 w-32"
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
          title="Import"
          description="Bring in browser bookmarks (HTML) or a Raindrop export (JSON). You see a preview and resolve duplicates before anything is saved."
        >
          <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
            Import bookmarks…
          </Button>
        </Section>

        <Section
          title="Export"
          description="Download everything, the current filter, a selection, or one collection, as JSON, HTML bookmarks, Markdown or CSV."
        >
          <Button variant="secondary" size="sm" onClick={() => onExport?.()}>
            Export library…
          </Button>
        </Section>

        <Section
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
            {storage.data === undefined ? null : (
              <p className="mt-1 text-xs text-ink-3">
                {storage.data.persisted
                  ? "This browser promised to keep the data on this device."
                  : "This browser may clear the data if the device runs short of space."}
              </p>
            )}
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
        </Section>

        <Section
          title="Danger zone"
          description={
            trashedCount === 0
              ? "Trash is empty — nothing to purge."
              : `${trashedCount} item${trashedCount === 1 ? "" : "s"} in trash. Purging permanently deletes items older than ${days} days. This cannot be undone.`
          }
        >
          <Button
            variant="danger"
            size="sm"
            disabled={trashedCount === 0}
            onClick={() => setPurgeOpen(true)}
          >
            Purge trash…
          </Button>
        </Section>
      </div>

      <ConfirmDialog
        open={purgeOpen}
        onOpenChange={setPurgeOpen}
        title={`Purge ${trashedCount} trashed items?`}
        description={`Permanently delete items older than ${days} days from trash. This cannot be undone.`}
        confirmLabel="Purge now"
        onConfirm={() => purge.mutate(Number(days) || DEFAULT_PURGE_RETENTION_DAYS)}
        isPending={purge.isPending}
      />

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
    </section>
  );
}
