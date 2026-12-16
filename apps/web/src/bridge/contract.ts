/** Re-exports the shared bridge protocol from extension-core; no duplicate schemas here. */
export {
  PROTOCOL,
  PROTOCOL_VERSION,
  MESSAGE_TYPES,
  NACK_CODES,
  PERMANENT_NACK_CODES,
  envelopeSchema,
  captureDraftSchema,
  ackPayloadSchema,
  nackPayloadSchema,
  readyPayloadSchema,
  libraryVerifyPayloadSchema,
  isSupportedVersion,
  MAX_ENVELOPE_BYTES,
  MAX_STRING_LENGTH,
} from "@fluid-deck/extension-core";
export type { Envelope, CaptureDraft, MessageType, NackCode } from "@fluid-deck/extension-core";

import {
  ackPayloadSchema,
  captureDraftSchema,
  envelopeSchema,
  nackPayloadSchema,
  readyPayloadSchema,
} from "@fluid-deck/extension-core";
export const PROTOCOL_PACKAGE_NAME = "@fluid-deck/extension-core";
export const PRETTY_PROTOCOL = "fluiddeck.capture";

export function parseEnvelope(data: unknown) {
  return envelopeSchema.safeParse(data);
}

export function parseCaptureDraft(data: unknown) {
  return captureDraftSchema.safeParse(data);
}

export function parseAckPayload(data: unknown) {
  return ackPayloadSchema.safeParse(data);
}

export function parseNackPayload(data: unknown) {
  return nackPayloadSchema.safeParse(data);
}

export function parseReadyPayload(data: unknown) {
  return readyPayloadSchema.safeParse(data);
}
