import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isCronAuthorized } from "@/lib/cron-auth";

export const maxDuration = 30;
const jobsSchema = z.array(z.object({ job_id: z.string().uuid(), token: z.string().uuid() })).max(10);
const healthSchema = z.array(z.object({ failed_count: z.number().int().nonnegative(), overdue_count: z.number().int().nonnegative() })).length(1);
const attemptSchema = z.array(z.object({ result: z.enum(["ready", "needs_review", "stale"]), generation: z.number().int().nonnegative().nullable() })).length(1);
const recipientSchema = z.array(z.object({
  recipient_email: z.string().email(),
  interview_at: z.string().nullable(),
  interview_details: z.string().nullable(),
})).max(1);

function formatInterviewTime(value: string | null): string {
  if (!value) {
    return "See the recruitment page for the confirmed time";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "See the recruitment page for the confirmed time";
  }
  return new Intl.DateTimeFormat("en", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(parsed);
}

// Disabled by default. This is only the explicit interview-scheduling event,
// not a general recruitment notification dispatcher.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  const providerKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim() || process.env.FROM_EMAIL?.trim();
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  let siteOrigin: string | undefined;
  try {
    const parsed = new URL(site ?? "");
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password && parsed.pathname === "/" && !parsed.search && !parsed.hash) {
      siteOrigin = parsed.origin;
    }
  } catch { /* malformed configuration is treated as disabled */ }
  if (process.env.RECRUITMENT_INTERVIEW_EMAIL_ENABLED !== "true" || !secret || !url || !key || !providerKey || !from || !siteOrigin) {
    return NextResponse.json({ error: "Recruitment interview email processing is not configured." }, { status: 503 });
  }
  if (!isCronAuthorized(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const db = createClient(url, key, { auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false } });
  const { data, error } = await db.rpc("claim_recruitment_interview_emails");
  const jobs = jobsSchema.safeParse(data);
  if (error || !jobs.success) {
    console.error("Recruitment interview email claim failed.", error?.code ?? "invalid_result");
    return NextResponse.json({ error: "Recruitment interview email processing failed." }, { status: 503 });
  }
  const results = await Promise.all(jobs.data.map(async ({ job_id, token }) => {
    try {
      const prepared = await db.rpc("prepare_recruitment_interview_recipient", { target_job: job_id, target_token: token });
      const recipients = recipientSchema.safeParse(prepared.data);
      if (prepared.error || !recipients.success) return false; // Let lease expire on DB errors.
      let accepted = false;
      let failure = "unavailable_recipient";
      if (recipients.data.length === 1) {
        const recipient = recipients.data[0];
        failure = "provider_failure";
        const body = JSON.stringify({
          from,
          to: [recipient.recipient_email],
          subject: "Your OSS Club interview is scheduled",
          text: [
            "Your OSS Club interview has been scheduled.",
            "",
            `When: ${formatInterviewTime(recipient.interview_at)}`,
            recipient.interview_details ? `Details: ${recipient.interview_details}` : "",
            "",
            `You can always see the latest details on ${siteOrigin}/recruitment.`,
          ].filter(Boolean).join("\n"),
        });
        // A keyed digest avoids persisting the recipient or reversible payload.
        // Rotating CRON_SECRET intentionally causes retries to require review.
        const fingerprint = createHmac("sha256", secret).update(body).digest("hex");
        const started = await db.rpc("begin_recruitment_interview_email_attempt", { target_job: job_id, target_token: token, fingerprint });
        const attempt = attemptSchema.safeParse(started.data);
        if (started.error || !attempt.success || attempt.data[0].result !== "ready" || attempt.data[0].generation === null) return false;
        try {
          const response = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${providerKey}`, "Content-Type": "application/json", "Idempotency-Key": `recruitment-interview/${job_id}/${attempt.data[0].generation}` },
            body,
            signal: AbortSignal.timeout(8_000),
          });
          if (response.ok) {
            // HTTP success without the provider's message ID is ambiguous and
            // must remain retryable using the same idempotency key.
            const providerBody: unknown = await response.json().catch(() => null);
            accepted = z.object({ id: z.string().min(1) }).safeParse(providerBody).success;
          }
        } catch { /* Network errors are retryable; no provider data is logged. */ }
      }
      const finished = await db.rpc("finish_recruitment_interview_email", {
        target_job: job_id, target_token: token, accepted, failure: accepted ? null : failure,
      });
      return !finished.error && finished.data === true && accepted;
    } catch {
      // An unexpected error leaves the lease for retry, never report success.
      return false;
    }
  }));
  const failures = results.filter((result) => !result).length;
  const healthResult = await db.rpc("recruitment_interview_email_health");
  const health = healthSchema.safeParse(healthResult.data);
  if (healthResult.error || !health.success) {
    console.error("Recruitment interview email health check failed.");
    return NextResponse.json({ error: "Recruitment interview email processing failed." }, { status: 503 });
  }
  const { failed_count: failedCount, overdue_count: overdueCount } = health.data[0];
  if (failures || failedCount || overdueCount) {
    console.error("Recruitment interview email batch needs attention.", { failures, failedCount, overdueCount });
    return NextResponse.json({ processed: results.length, failed: failures, failedCount, overdueCount }, { status: 503 });
  }
  return NextResponse.json({ processed: results.length, failed: 0, failedCount: 0, overdueCount: 0 });
}
