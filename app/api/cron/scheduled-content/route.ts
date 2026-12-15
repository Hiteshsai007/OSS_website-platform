import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { runExclusiveCronJob } from "@/lib/background-jobs";
import { isCronAuthorized } from "@/lib/cron-auth";

export const maxDuration = 30;

/**
 * Scheduled sweep for timed announcements: publishes scheduled announcements
 * whose publish time has arrived. The `publish_due_scheduled_content` RPC is
 * idempotent (only rows still in `scheduled` status flip), so overlapping runs
 * never double-publish, and every run is recorded in the background job ledger
 * for the admin health screen. Audience fan-out remains the job of the
 * `notify_due_announcements` sweep.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

  if (!cronSecret || !supabaseUrl || !supabaseSecretKey) {
    return NextResponse.json(
      { error: "Scheduled content publishing is not configured." },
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
      jobType: "scheduled_content",
      runKey: new Date().toISOString().slice(0, 15),
      work: async () => {
        const { data, error } = await supabase.rpc(
          "publish_due_scheduled_content",
        );
        if (error || typeof data !== "number") {
          throw new Error(
            error?.message ??
              "Scheduled content sweep returned an invalid result.",
          );
        }
        return { announcements_published: data };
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
      "Scheduled content sweep failed.",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: "Scheduled content sweep failed." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
