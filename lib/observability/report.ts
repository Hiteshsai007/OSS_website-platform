import { scrubError, scrubPayload, type ScrubbedError } from "./scrub";

// Error reporting for production observability (issue #36). With no
// `SENTRY_DSN` configured this is log-only; with one set, events are sent
// as Sentry envelopes over plain HTTPS (no SDK dependency). captureError
// never throws — reporting must not take the request path down with it.

export type ErrorContext = {
  /** Request path or journey name ("critical user journeys"). */
  feature?: string;
  /** Additional tags/annotations; scrubbed before leaving the app. */
  metadata?: Record<string, unknown>;
};

type DsnParts = {
  host: string;
  projectId: string;
  publicKey: string;
  protocol: string;
};

function parseDsn(dsn: string): DsnParts | null {
  try {
    const url = new URL(dsn);
    const publicKey = decodeURIComponent(url.username);
    const projectId = url.pathname.replace(/^\//, "");
    if (!publicKey || !projectId) {
      return null;
    }
    return {
      host: url.host,
      projectId,
      publicKey,
      protocol: url.protocol.replace(":", ""),
    };
  } catch {
    return null;
  }
}

function envelopeFor(error: ScrubbedError, context: ErrorContext, environment: string): string {
  const eventId = crypto.randomUUID().replace(/-/g, "");
  const header = {
    event_id: eventId,
    sent_at: new Date().toISOString(),
    sdk: { name: "oss-website-platform", version: "1.0" },
  };
  const itemHeader = { type: "event" };
  const event = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "other",
    level: "error",
    environment,
    logger: context.feature ?? "app",
    tags: Object.fromEntries(
      Object.entries(context.metadata ?? {}).map(([key, value]) => [key, String(value)]),
    ),
    exception: {
      values: [{ type: error.name, value: error.message, stacktrace: error.stack ? { frames: error.stack } : undefined }],
    },
  };
  return [JSON.stringify(header), JSON.stringify(itemHeader), JSON.stringify(event)].join("\n");
}

/** Report an error to the configured tracker. Safe to call anywhere. */
export async function captureError(error: unknown, context: ErrorContext = {}): Promise<void> {
  try {
    const scrubbed = scrubError(error);
    const metadata = (scrubPayload(context.metadata ?? {}) as Record<string, unknown>) ?? {};
    const dsn = process.env.SENTRY_DSN?.trim();
    const environment = process.env.SENTRY_ENVIRONMENT?.trim() || "development";

    if (!dsn) {
      console.error(
        JSON.stringify({
          level: "error",
          message: scrubbed.message,
          name: scrubbed.name,
          feature: context.feature ?? "app",
          metadata,
        }),
      );
      return;
    }

    const parts = parseDsn(dsn);
    if (!parts) {
      console.error("SENTRY_DSN is configured but invalid; logging the error locally.");
      return;
    }

    await fetch(
      `${parts.protocol}://${parts.host}/api/${parts.projectId}/envelope/?sentry_key=${parts.publicKey}&sentry_version=7`,
      {
        method: "POST",
        headers: { "content-type": "application/x-sentry-envelope" },
        body: envelopeFor(scrubbed, { ...context, metadata }, environment),
      },
    );
  } catch {
    // Observability must never break the request path.
  }
}
