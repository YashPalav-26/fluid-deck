import type { z } from "zod";
import { quarantineRecord } from "../persistence/quarantine.ts";

export type RepositoryErrorCode =
  "VALIDATION" | "NOT_FOUND" | "INVALID_REFERENCE" | "CONSTRAINT" | "CYCLE";

/** Named failures so callers branch on `code`, not on message text. */
export class RepositoryError extends Error {
  readonly code: RepositoryErrorCode;

  constructor(code: RepositoryErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RepositoryError";
    this.code = code;
  }
}

export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new RepositoryError("VALIDATION", `Invalid ${label}: ${issues}`);
  }
  return result.data;
}

/** Stored rows that fail validation are quarantined and return null, never deleted. */
export function parsePersisted<T>(
  schema: z.ZodType<T>,
  value: unknown,
  store: string,
  id: string,
): T | null {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  quarantineRecord({
    store,
    id,
    // The raw row is kept so Settings can show it and repair it.
    payload: value,
    reason: result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; "),
    quarantinedAt: Date.now(),
  });
  return null;
}
