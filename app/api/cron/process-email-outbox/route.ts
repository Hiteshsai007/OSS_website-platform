import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { runExclusiveCronJob } from "@/lib/background-jobs";
import { isCronAuthorized } from "@/lib/cron-auth";
import { sendTransactionalMessage } from "@/lib/email/deliver";

export const maxDuration = 60;

const leaseSchema = z
  .array(
    z.object({
      id: z.string().uuid(),
      category: z.string(),
      template: z.string(),
      recipient: z.string(),
      payload: z.object({
        subject: z.string().min(1),
        text: z.string(),
        html: z.string(),
        reply_to: z.string().optional(),
      }),
      attempts: z.number().int().nonnegative(),
      max_attempts: z.number().int().positive(),
      lease_token: z.string().uuid(),
    }),
  )
  .max(50);

// Retries queued transactional email rows left behind by the inline send
// path (issue #20). Rows dead-letter after max_attempts inside the database.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  const providerKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  if (
    process.env.EMAIL_OUTBOX_ENABLED !== "true" ||
    !secret ||
    !url ||
    !key ||
    !providerKey ||
    !from
  ) {
    return NextResponse.json(
      { error: "Email outbox processing is not configured." },
      { status: 503 },
    );
  }
  if (!isCronAuthorized(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const db = createClient(url, key, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });

  try {
    const run = await runExclusiveCronJob(db, {
      jobType: "email_dispatch",
      runKey: `email-outbox:${new Date().toISOString().slice(0, 13)}`,
      work: async () => {
        const { data, error } = await db.rpc("lease_email_deliveries", {
          p_batch: 10,
          p_lease_seconds: 300,
        });
        if (error) {
          throw new Error(`Failed to lease email deliveries: ${error.message}`);
        }
        const rows = leaseSchema.safeParse(data ?? []);
        if (!rows.success) {
          throw new Error("Invalid lease result for email deliveries.");
        }

        let sent = 0;
        let failed = 0;
        for (const row of rows.data) {
          const outcome = await sendTransactionalMessage({
            to: row.recipient,
            subject: row.payload.subject,
            text: row.payload.text,
            html: row.payload.html,
            replyTo: row.payload.reply_to,
          });
          const record =
            outcome.ok
              ? await db.rpc("record_email_delivery_sent", {
                  p_id: row.id,
                  p_provider_message_id: outcome.messageId,
                  p_token: row.lease_token,
                })
              : await db.rpc("record_email_delivery_failed", {
                  p_id: row.id,
                  p_error:
                    outcome.reason === "not_configured"
                      ? "email provider is not configured"
                      : "provider request failed",
                  p_permanent: false,
                  p_token: row.lease_token,
                });
          if (record.error) {
            console.error("Failed to record email delivery outcome.", record.error.message);
          }
          if (outcome.ok) sent += 1;
          else failed += 1;
        }

        // Retention: delivery logs are operational data; keep 90 days.
        await db.rpc("run_email_delivery_retention");

        return { leased: rows.data.length, sent, failed };
      },
    });

    if (run.status === "skipped") {
      return NextResponse.json({ status: "skipped", reason: run.reason });
    }
    return NextResponse.json({ status: "completed", ...run.result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Email outbox processing failed.";
    console.error("Email outbox processing failed.", message);
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
