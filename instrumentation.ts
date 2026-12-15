import { captureError } from "@/lib/observability/report";

// Server-side error reporting hook (issue #36). Next.js calls onRequestError
// for uncaught request-path errors; everything is scrubbed before reporting.
export async function onRequestError(
  error: unknown,
  request: { path?: string; method?: string },
): Promise<void> {
  await captureError(error, {
    feature: "server-request",
    metadata: { path: request.path ?? "unknown", method: request.method ?? "unknown" },
  });
}
