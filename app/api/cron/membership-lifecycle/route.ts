import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";

export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;
  if (!cronSecret || !supabaseUrl || !supabaseSecretKey) {
    return NextResponse.json({ error: "Membership lifecycle processing is not configured." }, { status: 503 });
  }
  if (!isCronAuthorized(request.headers.get("authorization"), cronSecret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const supabase = createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
  const { data, error } = await supabase.rpc("process_membership_lifecycle");
  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    console.error("Membership lifecycle processing failed.", error?.code ?? "invalid_result");
    return NextResponse.json({ error: "Membership lifecycle processing failed." }, { status: 503 });
  }

  return NextResponse.json({ completed: true, ...data });
}
