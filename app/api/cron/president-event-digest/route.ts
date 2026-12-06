import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";

export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (process.env.PRESIDENT_EVENT_DIGEST_ENABLED !== "true" || !secret || !url || !key) {
    return NextResponse.json({ error: "Event digest processing is not enabled." }, { status: 503 });
  }
  if (!isCronAuthorized(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const supabase = createClient(url, key, { auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false } });
  const { data, error } = await supabase.rpc("process_president_event_digests");
  if (error || typeof data !== "number" || !Number.isInteger(data) || data < 0) {
    console.error("Event digest processing failed.", error?.code ?? "invalid_result");
    return NextResponse.json({ error: "Event digest processing failed." }, { status: 503 });
  }
  return NextResponse.json({ completed: true, digestsCreated: data });
}
