/** Bridge transport (background side): turns outbox entries into envelopes; owns no queue, retries or state. */
import {
  PROTOCOL,
  PROTOCOL_VERSION,
  ackPayloadSchema,
  envelopeSchema,
  isSupportedVersion,
  nackPayloadSchema,
  readyPayloadSchema,
  type Envelope,
} from "./index.ts";
import type { DeliveryOutcome, OutboxEntry } from "./outbox.ts";

export interface BridgeTransportOptions {
  sendToTab: (tabId: number, message: unknown) => Promise<void>;
  now?: () => number;
  createMessageId?: () => string;
}

export interface AckRoute {
  captureId: string;
  outcome: "created" | "duplicate";
  consumed: boolean;
}

export interface NackRoute {
  captureId: string;
  code: string;
  permanent: boolean;
  consumed: boolean;
}

type PendingDelivery = {
  tabId: number;
  resolve: (outcome: DeliveryOutcome) => void;
};

export class BridgeTransport {
  readonly #sendToTab: (tabId: number, message: unknown) => Promise<void>;
  readonly #now: () => number;
  readonly #createMessageId: () => string;
  readonly #tabs = new Set<number>();
  readonly #pending = new Map<string, PendingDelivery>();

  constructor(options: BridgeTransportOptions) {
    this.#sendToTab = options.sendToTab;
    this.#now = options.now ?? (() => Date.now());
    this.#createMessageId = options.createMessageId ?? (() => crypto.randomUUID());
  }

  /** Registers a ready handshake tab; invalid or version-mismatched envelopes return false. */
  markReady(tabId: number, envelope: unknown): boolean {
    const parsed = envelopeSchema.safeParse(envelope);
    if (!parsed.success) return false;
    const message = parsed.data;
    if (message.type !== "capture.ready" || message.senderRole !== "webapp") return false;
    if (!isSupportedVersion(message.protocolVersion)) return false;
    const payload = readyPayloadSchema.safeParse(message.payload);
    if (!payload.success) return false;
    if (!isSupportedVersion(payload.data.protocolVersion)) return false;
    this.#tabs.add(tabId);
    return true;
  }

  /** Registers a tab found by URL after a worker restart (the relay still holds its nonce). */
  markCandidate(tabId: number): void {
    this.#tabs.add(tabId);
  }

  forgetTab(tabId: number): void {
    this.#tabs.delete(tabId);
    for (const [captureId, pending] of this.#pending) {
      if (pending.tabId === tabId) this.#pending.delete(captureId);
    }
  }

  knownTabs(): number[] {
    return [...this.#tabs];
  }

  async deliver(entry: OutboxEntry): Promise<DeliveryOutcome> {
    if (this.#tabs.size === 0) return "timeout";

    const envelope: Envelope = {
      protocol: PROTOCOL,
      protocolVersion: PROTOCOL_VERSION,
      type: "capture.deliver",
      messageId: this.#createMessageId(),
      captureId: entry.captureId,
      sentAt: this.#now(),
      senderRole: "extension",
      payload: entry.payload,
    };

    return new Promise<DeliveryOutcome>((resolve) => {
      // Tab ids outlive tabs (restart, missed onRemoved): try each candidate and prune the rejected ones.
      const tryNext = (candidates: number[]): void => {
        const tabId = candidates[0];
        if (tabId === undefined) {
          resolve("timeout");
          return;
        }
        // Register before sending so an ack cannot arrive before the pending id exists.
        this.#pending.set(entry.captureId, { tabId, resolve });
        this.#sendToTab(tabId, envelope).catch(() => {
          // No receiver: prune this tab and try the next; never reject, or the machine counts the failure twice.
          const current = this.#pending.get(entry.captureId);
          if (current?.resolve !== resolve || current.tabId !== tabId) return;
          this.#pending.delete(entry.captureId);
          this.#tabs.delete(tabId);
          tryNext(candidates.slice(1));
        });
      };

      tryNext([...this.#tabs]);
    });
  }

  /** Validates a web-originated ack. Returns null when it must be ignored. */
  routeAck(tabId: number, envelope: unknown): AckRoute | null {
    const message = this.#parseFromWebapp(tabId, envelope, "capture.ack");
    if (!message) return null;
    const payload = ackPayloadSchema.safeParse(message.payload);
    if (!payload.success) return null;
    if (payload.data.captureId !== message.captureId) return null;

    const pending = this.#pending.get(message.captureId);
    const consumed = pending !== undefined && pending.tabId === tabId;
    if (consumed) {
      this.#pending.delete(message.captureId);
      pending.resolve("ack");
    }
    return { captureId: message.captureId, outcome: payload.data.outcome, consumed };
  }

  /** Validates a web-originated nack. Returns null when it must be ignored. */
  routeNack(tabId: number, envelope: unknown): NackRoute | null {
    const message = this.#parseFromWebapp(tabId, envelope, "capture.nack");
    if (!message) return null;
    const payload = nackPayloadSchema.safeParse(message.payload);
    if (!payload.success) return null;
    if (payload.data.captureId !== message.captureId) return null;

    const pending = this.#pending.get(message.captureId);
    const consumed = pending !== undefined && pending.tabId === tabId;
    if (consumed) {
      this.#pending.delete(message.captureId);
      pending.resolve(payload.data.permanent ? "nack-permanent" : "nack-transient");
    }
    return {
      captureId: message.captureId,
      code: payload.data.code,
      permanent: payload.data.permanent,
      consumed,
    };
  }

  #parseFromWebapp(
    tabId: number,
    envelope: unknown,
    expectedType: "capture.ack" | "capture.nack",
  ): Envelope | null {
    if (!this.#tabs.has(tabId)) return null;
    const parsed = envelopeSchema.safeParse(envelope);
    if (!parsed.success) return null;
    const message = parsed.data;
    if (message.type !== expectedType) return null;
    if (message.senderRole !== "webapp") return null;
    if (!isSupportedVersion(message.protocolVersion)) return null;
    return message;
  }
}
