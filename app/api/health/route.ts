import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getSupabaseUrl, normalizeEnvValue } from "@/lib/env";

export const maxDuration = 30;

type ProbeResult = {
  status: "ok" | "degraded" | "down";
  latencyMs: number;
  detail?: string;
};

async function timed(probe: () => Promise<ProbeResult>): Promise<ProbeResult> {
  const start = Date.now();
  try {
    const result = await probe();
    return { ...result, latencyMs: Date.now() - start };
  } catch (error) {
    return {
      status: "down",
      latencyMs: Date.now() - start,
      detail: error instanceof Error ? error.message : "probe failed",
    };
  }
}

// Aggregated platform health for independent uptime checks and monitoring
// (issue #36). Returns 503 when the database is down (site is effectively
// down); 200 with per-component states otherwise. No secrets in the payload.
export async function GET() {
  const supabaseUrl = getSupabaseUrl();
  const supabaseSecretKey = normalizeEnvValue(process.env.SUPABASE_SECRET_KEY);
  if (!supabaseUrl || !supabaseSecretKey) {
    return NextResponse.json({ error: "Health checks are not configured." }, { status: 503 });
  }
  const db = createClient(supabaseUrl, supabaseSecretKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });

  const [database, storage, jobs, email] = await Promise.all([
    timed(() => probeDatabase(db)),
    timed(() => probeStorage(db)),
    timed(() => probeJobs(db)),
    timed(() => probeEmail(db)),
  ]);

  const components = { database, storage, jobs, email };
  const overall =
    database.status === "down"
      ? "down"
      : Object.values(components).some((component) => component.status !== "ok")
        ? "degraded"
        : "ok";

  return NextResponse.json(
    {
      status: overall,
      checkedAt: new Date().toISOString(),
      components,
    },
    { status: database.status === "down" ? 503 : 200, headers: { "cache-control": "no-store" } },
  );
}

async function probeDatabase(db: SupabaseClient): Promise<ProbeResult> {
  const { error } = await db.from("roles").select("id").limit(1);
  return error
    ? { status: "down", latencyMs: 0, detail: "database query failed" }
    : { status: "ok", latencyMs: 0 };
}

async function probeStorage(db: SupabaseClient): Promise<ProbeResult> {
  const { error } = await db.storage.listBuckets();
  return error
    ? { status: "degraded", latencyMs: 0, detail: "storage is unavailable" }
    : { status: "ok", latencyMs: 0 };
}

async function probeJobs(db: SupabaseClient): Promise<ProbeResult> {
  const { data, error } = await db.rpc("get_background_jobs_health");
  if (error) {
    return { status: "degraded", latencyMs: 0, detail: "job health is unavailable" };
  }
  const dead = (data ?? []).reduce(
    (sum: number, row: { dead_count?: number | string }) => sum + Number(row.dead_count ?? 0),
    0,
  );
  return dead > 0
    ? { status: "degraded", latencyMs: 0, detail: `${dead} dead background job(s)` }
    : { status: "ok", latencyMs: 0 };
}

async function probeEmail(db: SupabaseClient): Promise<ProbeResult> {
  const { data, error } = await db.rpc("email_delivery_health");
  if (error) {
    return { status: "degraded", latencyMs: 0, detail: "email delivery health is unavailable" };
  }
  const rows = (data ?? []) as Array<{ state: string; total: number | string }>;
  const byState = new Map(rows.map((row) => [row.state, Number(row.total)]));
  const dead = byState.get("dead") ?? 0;
  const retrying = byState.get("retrying") ?? 0;
  if (dead > 0) {
    return { status: "degraded", latencyMs: 0, detail: `${dead} dead-lettered email(s)` };
  }
  if (retrying > 5) {
    return { status: "degraded", latencyMs: 0, detail: `${retrying} email(s) awaiting retry` };
  }
  return { status: "ok", latencyMs: 0 };
}
