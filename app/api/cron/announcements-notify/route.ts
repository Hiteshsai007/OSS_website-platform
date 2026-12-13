import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";

export const maxDuration = 30;

/**
 * Scheduled sweep for announcement publish notifications: delivers the
 * audience fan-out for scheduled announcements whose time has come and
 * reconciles any publish whose fan-out was interrupted. Idempotent — the
 * `notify_due_announcements` RPC marks each announcement as notified.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

  if (!cronSecret || !supabaseUrl || !supabaseSecretKey) {
    return NextResponse.json(
      { error: "Announcement notifications are not configured." },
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

  const { data, error } = await supabase.rpc("notify_due_announcements");

  if (error || typeof data !== "number") {
    console.error("Announcement notification sweep failed.", error?.code ?? "invalid_result");
    return NextResponse.json(
      { error: "Announcement notification sweep failed." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { completed: true, announcements_notified: data },
    { headers: { "Cache-Control": "no-store" } },
  );
}
