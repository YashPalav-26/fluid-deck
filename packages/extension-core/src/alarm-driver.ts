/** MV3 wake-up fallback: one-shot alarms recreated on reconcile; a late alarm never delivers early. */

export const ALARM_NAME = "fluid-deck:outbox-retry";

export interface AlarmApi {
  create(name: string, whenSec: number): void;
  clear(name: string): void;
  getAll(): Promise<Array<{ name: string; scheduledTime: number }>>;
}

export interface AlarmScheduler {
  scheduleAt(deadlineMs: number | null): void;
  clear(): void;
  reconcile(deadlineMs: number | null): void;
  hasAlarm(): Promise<boolean>;
}

export type AlarmHead = {
  status: "pending" | "waiting";
  nextAttemptAt: number;
  ackDeadlineAt?: number;
};

/** Next future wake deadline (the ACK deadline for an in-flight head), or null when none is armed. */
export function effectiveDeadlineMs(head: AlarmHead | undefined, nowMs: number): number | null {
  if (!head) return null;
  const candidates: number[] = [];
  if (head.status === "waiting" && head.nextAttemptAt > nowMs) candidates.push(head.nextAttemptAt);
  if (head.ackDeadlineAt != null && head.ackDeadlineAt > nowMs) candidates.push(head.ackDeadlineAt);
  return candidates.length > 0 ? Math.min(...candidates) : null;
}

export function createAlarmAdapter(api: AlarmApi): AlarmScheduler {
  const toSeconds = (ms: number) => ms / 1000;
  return {
    scheduleAt(deadlineMs) {
      // 0/negative = "no deadline" (e.g. empty queue head): clear, never arm epoch-0.
      if (deadlineMs == null || !Number.isFinite(deadlineMs) || deadlineMs <= 0) {
        api.clear(ALARM_NAME);
        return;
      }
      api.create(ALARM_NAME, toSeconds(deadlineMs));
    },
    clear() {
      api.clear(ALARM_NAME);
    },
    reconcile(deadlineMs) {
      api.clear(ALARM_NAME);
      if (deadlineMs != null && Number.isFinite(deadlineMs)) {
        api.create(ALARM_NAME, toSeconds(deadlineMs));
      }
    },
    async hasAlarm() {
      const all = await api.getAll();
      return all.some((a) => a.name === ALARM_NAME);
    },
  };
}
