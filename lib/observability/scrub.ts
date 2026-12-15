// Log and error-report scrubbing for production observability (issue #36).
// Everything that leaves the application — Sentry envelopes, log lines, the
// client error beacon — passes through here first, so secrets and unnecessary
// personal data never reach a third party.

const SECRET_KEY_PATTERN =
  /(authorization|cookie|password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|session|credential|bearer)/i;
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BEARER_PATTERN =
  /\b(?:bearer|token|key|secret|password|passwd)[\s:=]+[A-Za-z0-9._~+/-]{12,}=*/gi;
const LONG_OPAQUE_PATTERN = /\b[A-Za-z0-9_-]{40,}\b/g;

export const REDACTED = "[redacted]";
export const REDACTED_EMAIL = "[email]";

/** Redact secret-looking substrings from free text. */
export function scrubText(value: string): string {
  return value
    .replace(BEARER_PATTERN, REDACTED)
    .replace(EMAIL_PATTERN, REDACTED_EMAIL)
    .replace(LONG_OPAQUE_PATTERN, REDACTED);
}

type JsonLike = unknown;

/** Recursively scrub an arbitrary JSON-like payload. */
export function scrubPayload(value: JsonLike, depth = 0): JsonLike {
  if (depth > 8) {
    return REDACTED;
  }
  if (typeof value === "string") {
    return scrubText(value);
  }
  if (Array.isArray(value)) {
    return value.map((entry) => scrubPayload(entry, depth + 1));
  }
  if (value && typeof value === "object") {
    const out: Record<string, JsonLike> = {};
    for (const [key, entry] of Object.entries(value as Record<string, JsonLike>)) {
      out[key] = SECRET_KEY_PATTERN.test(key) ? REDACTED : scrubPayload(entry, depth + 1);
    }
    return out;
  }
  return value;
}

export type ScrubbedError = {
  name: string;
  message: string;
  stack: string | null;
};

/** Scrub an Error (or unknown throw) into a log-safe shape. */
export function scrubError(error: unknown): ScrubbedError {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: scrubText(error.message),
      stack: error.stack ? scrubText(error.stack) : null,
    };
  }
  return {
    name: "NonError",
    message: scrubText(typeof error === "string" ? error : JSON.stringify(error ?? null)),
    stack: null,
  };
}
