import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { runExclusiveCronJob } from "@/lib/background-jobs";
import { isCronAuthorized } from "@/lib/cron-auth";

export const maxDuration = 30;

/**
 * Scheduled analytics report: snapshots the weekly platform summary into
 * `analytics_reports` (idempotent per period via the (kind, period_start)
 * key and the background-job run ledger). Runs through the durable job
 * queue from #34 so failures are retried and visible on the admin health
 * screen.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

  if (!cronSecret || !supabaseUrl || !supabaseSecretKey) {
    return NextResponse.json(
      { error: "Analytics reports are not configured." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!isCronAuthorized(request.headers.get("authorization"), cronSecret)) {
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const supabase = createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });

  try {
    const run = await runExclusiveCronJob(supabase, {
      jobType: "analytics_report",
      runKey: new Date().toISOString().slice(0, 10),
      work: async () => {
        const { data, error } = await supabase.rpc(
          "generate_scheduled_analytics_report",
          {},
        );
        if (error || typeof data !== "number") {
          throw new Error(
            error?.message ?? "The analytics report returned an invalid result.",
          );
        }
        return { report_id: data };
      },
    });

    if (run.status === "skipped") {
      return NextResponse.json(
        { completed: true, skipped: true, reason: run.reason },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(
      { completed: true, ...run.result },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error(
      "Analytics report generation failed.",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: "Analytics report generation failed." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
