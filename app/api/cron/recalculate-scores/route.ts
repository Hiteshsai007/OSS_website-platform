import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";

export const maxDuration = 60;

interface RecalculationRpcResult {
  inserted_events?: number;
  awarded_achievements?: number;
  all_time_snapshot_id?: string | null;
  monthly_snapshot_id?: string | null;
  yearly_snapshot_id?: string | null;
  month_key?: string | null;
  year_key?: string | null;
}

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

  if (!cronSecret || !supabaseUrl || !supabaseSecretKey) {
    return NextResponse.json(
      { error: "Contribution scoring recalculation is not configured." },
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

  const { data, error } = await supabase.rpc("recalculate_contribution_scores_and_snapshots", {
    p_reference_time: new Date().toISOString(),
    p_trigger_source: "scheduled_cron",
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    console.error("Contribution score recalculation failed.", error?.code ?? "invalid_result");
    return NextResponse.json(
      { error: "Contribution score recalculation failed." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const result = data as RecalculationRpcResult;

  return NextResponse.json(
    {
      completed: true,
      inserted_events: typeof result.inserted_events === "number" ? result.inserted_events : 0,
      awarded_achievements:
        typeof result.awarded_achievements === "number" ? result.awarded_achievements : 0,
      all_time_snapshot_id: result.all_time_snapshot_id ?? null,
      monthly_snapshot_id: result.monthly_snapshot_id ?? null,
      yearly_snapshot_id: result.yearly_snapshot_id ?? null,
      month_key: result.month_key ?? null,
      year_key: result.year_key ?? null,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
