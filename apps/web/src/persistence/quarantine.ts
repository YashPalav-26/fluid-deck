/** Read-time quarantine in session memory; invalid rows are skipped, never deleted or rewritten. */
export interface QuarantinedRecord {
  store: string;
  id: string;
  reason: string;
  quarantinedAt: number;
  /** The row exactly as Dexie returned it; absent when the caller had none. */
  payload?: unknown;
  /** One-line JSON preview for the inspector, capped at `QUARANTINE_PREVIEW_LIMIT`. */
  preview: string;
}

export type QuarantinedRecordInput = Omit<QuarantinedRecord, "preview"> & {
  /** Ignored: the preview is always derived from the payload. */
  preview?: string;
};

/** A quarantined row is shown, not dumped: 280 characters is about two lines. */
export const QUARANTINE_PREVIEW_LIMIT = 280;

export function previewPayload(payload: unknown): string {
  if (payload === undefined) return "";
  try {
    const text = JSON.stringify(payload);
    if (typeof text !== "string") return String(payload);
    return text.length > QUARANTINE_PREVIEW_LIMIT
      ? `${text.slice(0, QUARANTINE_PREVIEW_LIMIT)}…`
      : text;
  } catch {
    return "(payload could not be shown)";
  }
}

const quarantined = new Map<string, QuarantinedRecord>();

function keyOf(store: string, id: string): string {
  return `${store}:${id}`;
}

/** First record for a row wins, so repeated checks never duplicate an entry. */
export function quarantineRecord(record: QuarantinedRecordInput): void {
  const key = keyOf(record.store, record.id);
  if (quarantined.has(key)) return;
  quarantined.set(key, { ...record, preview: previewPayload(record.payload) });
}

export function listQuarantined(): QuarantinedRecord[] {
  return [...quarantined.values()];
}

export function getQuarantined(store: string, id: string): QuarantinedRecord | undefined {
  return quarantined.get(keyOf(store, id));
}

/** Called after the user repairs or deletes the row. */
export function removeQuarantined(store: string, id: string): boolean {
  return quarantined.delete(keyOf(store, id));
}

export function clearQuarantine(): void {
  quarantined.clear();
}
