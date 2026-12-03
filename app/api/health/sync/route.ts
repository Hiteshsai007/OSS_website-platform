import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getPublicSupabaseConfig, normalizeEnvValue } from "@/lib/env";

const staleAfterMs = 30 * 60 * 1000;

export async function GET() {
  const supabaseUrl = getPublicSupabaseConfig()?.url;
  const supabaseSecretKey = normalizeEnvValue(process.env.SUPABASE_SECRET_KEY);
  if (!supabaseUrl || !supabaseSecretKey) {
    return NextResponse.json({ error: "Sync health is not configured." }, { status: 503 });
  }

  const supabase = createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
  const [{ data: state, error: stateError }, { count, error: failuresError }] = await Promise.all([
    supabase
      .from("github_sync_state")
      .select("last_success_at")
      .eq("sync_name", "github_reconcile")
      .maybeSingle(),
    supabase
      .from("github_webhook_failures")
      .select("delivery_id", { count: "exact", head: true }),
  ]);

  if (stateError || failuresError || !state) {
    console.error("Unable to read GitHub sync health.");
    return NextResponse.json({ error: "Sync health is unavailable." }, { status: 503 });
  }

  const lastSuccessfulSyncAt = state.last_success_at;
  const lastSuccessfulSyncMs = lastSuccessfulSyncAt ? Date.parse(lastSuccessfulSyncAt) : Number.NaN;
  return NextResponse.json({
    lastSuccessfulSyncAt,
    stale: !Number.isFinite(lastSuccessfulSyncMs) || Date.now() - lastSuccessfulSyncMs > staleAfterMs,
    failedWebhookDeliveries: count ?? 0,
  });
}
