/** Holds the post-paint integrity report so the shell can surface findings after first paint. */
import type { IntegrityReport } from "../persistence/integrity.ts";

let report: IntegrityReport | null = null;
const listeners = new Set<() => void>();

export function getBootIntegrityReport(): IntegrityReport | null {
  return report;
}

export function setBootIntegrityReport(next: IntegrityReport | null): void {
  report = next;
  for (const listener of listeners) listener();
}

export function subscribeBootIntegrityReport(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
