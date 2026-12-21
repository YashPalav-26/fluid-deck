import { useSyncExternalStore } from "react";
import type { IntegrityReport } from "../persistence/integrity.ts";
import { getBootIntegrityReport, subscribeBootIntegrityReport } from "../services/boot-status.ts";

/** Reads the integrity report published by the idle boot scan. */
export function useBootIntegrityReport(): IntegrityReport | null {
  return useSyncExternalStore(subscribeBootIntegrityReport, getBootIntegrityReport, () => null);
}
