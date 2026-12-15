import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { captureError } from "@/lib/observability/report";

export const maxDuration = 10;

const MAX_BODY_BYTES = 32 * 1024;

const reportSchema = z.object({
  message: z.string().min(1).max(2000),
  name: z.string().max(120).optional(),
  stack: z.string().max(16000).optional(),
  url: z.string().max(500).optional(),
  feature: z.string().max(120).optional(),
});

// Client error beacon (issue #36). The payload is scrubbed before it reaches
// any tracker. Unauthenticated by design — same posture as a public Sentry
// DSN — but body-size capped; tracking is env-gated (SENTRY_DSN optional).
export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Report is too large." }, { status: 413 });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Report must be valid JSON." }, { status: 400 });
  }

  const report = reportSchema.safeParse(parsed);
  if (!report.success) {
    return NextResponse.json({ error: "Invalid error report." }, { status: 400 });
  }

  const error = new Error(report.data.message);
  if (report.data.name) {
    error.name = report.data.name;
  }
  if (report.data.stack) {
    error.stack = report.data.stack;
  }
  await captureError(error, {
    feature: report.data.feature ? `client:${report.data.feature}` : "client",
    metadata: { url: report.data.url ?? "unknown" },
  });

  return new NextResponse(null, { status: 204 });
}
