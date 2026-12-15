import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { runExclusiveCronJob } from "@/lib/background-jobs";
import { isCronAuthorized } from "@/lib/cron-auth";

export const maxDuration = 30;

/**
 * Scheduled sweep for day-before event reminders: notifies eligible
 * registrants of published events starting within the next 24 hours. The
 * `process_event_reminders` RPC is idempotent (one dispatch per
 * event/user/kind), so overlapping runs never double-notify, and every run is
 * recorded in the background job ledger for the admin health screen.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

  if (!cronSecret || !supabaseUrl || !supabaseSecretKey) {
    return NextResponse.json(
      { error: "Event reminders are not configured." },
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
      jobType: "event_reminders",
      runKey: new Date().toISOString().slice(0, 13),
      work: async () => {
        const { data, error } = await supabase.rpc("process_event_reminders");
        if (error || typeof data !== "number") {
          throw new Error(
            error?.message ?? "Event reminder sweep returned an invalid result.",
          );
        }
        return { reminders_sent: data };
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
      "Event reminder sweep failed.",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: "Event reminder sweep failed." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
