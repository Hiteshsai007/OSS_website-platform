import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";

export const maxDuration = 30;

interface RetentionRpcResult {
  run_id?: string;
  trigger_source?: string;
  dry_run?: boolean;
  total_affected?: number;
  categories?: Record<string, unknown>;
  pending_resume_paths?: unknown;
}

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

  if (!cronSecret || !supabaseUrl || !supabaseSecretKey) {
    return NextResponse.json(
      { error: "Data retention processing is not configured." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!isCronAuthorized(request.headers.get("authorization"), cronSecret)) {
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const dryRun = request.nextUrl.searchParams.get("dry_run") === "true";

  const supabase = createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });

  const { data, error } = await supabase.rpc("execute_data_retention_job", {
    p_dry_run: dryRun,
    p_trigger_source: "scheduled_cron",
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    console.error("Data retention job failed.", error?.code ?? "invalid_result");
    return NextResponse.json(
      { error: "Data retention processing failed." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const result = data as RetentionRpcResult;
  const resumePaths = Array.isArray(result.pending_resume_paths)
    ? result.pending_resume_paths.filter(
        (item): item is string => typeof item === "string" && item.length > 0,
      )
    : [];

  if (!dryRun && resumePaths.length > 0) {
    const { error: storageError } = await supabase.storage
      .from("recruitment-resumes")
      .remove(resumePaths);
    if (storageError) {
      console.error("Failed to remove redacted recruitment resumes from storage:", storageError);
      return NextResponse.json(
        {
          completed: false,
          error: "Storage cleanup failed; pending resume deletions remain queued for retry.",
          run_id: result.run_id ?? null,
          pending_resumes: resumePaths.length,
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    const { error: ackError } = await supabase.rpc("mark_retention_storage_deleted", {
      p_bucket_id: "recruitment-resumes",
      p_object_paths: resumePaths,
    });
    if (ackError) {
      console.error("Failed to acknowledge deleted retention resumes:", ackError);
    }
  }

  return NextResponse.json(
    {
      completed: true,
      run_id: result.run_id ?? null,
      trigger_source: result.trigger_source ?? "scheduled_cron",
      dry_run: Boolean(result.dry_run),
      total_affected: typeof result.total_affected === "number" ? result.total_affected : 0,
      categories: result.categories ?? {},
      resumes_purged: dryRun ? 0 : resumePaths.length,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
