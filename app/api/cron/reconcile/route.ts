import { createHash, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createGitHubAppClient, GitHubApiError } from "@/lib/github-app";
import {
  GitHubReconciliationError,
  reconcileGitHubData,
} from "@/lib/github-reconciliation";

export const maxDuration = 120;

function isAuthorized(request: NextRequest, secret: string): boolean {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return false;
  }
  const supplied = authorization.slice("Bearer ".length);
  const expectedDigest = createHash("sha256").update(secret).digest();
  const suppliedDigest = createHash("sha256").update(supplied).digest();
  return timingSafeEqual(expectedDigest, suppliedDigest);
}

function getErrorCode(error: unknown): string {
  if (error instanceof GitHubApiError || error instanceof GitHubReconciliationError) {
    return error.code;
  }
  return "unexpected_error";
}

function getFailureStatus(error: unknown): number {
  if (error instanceof GitHubApiError && error.code === "rate_limited") {
    return 503;
  }
  if (error instanceof GitHubApiError && error.code === "configuration_error") {
    return 503;
  }
  return 502;
}

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;
  if (!cronSecret || !supabaseUrl || !supabaseSecretKey) {
    return NextResponse.json({ error: "GitHub reconciliation is not configured." }, { status: 503 });
  }
  if (!isAuthorized(request, cronSecret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const forceValue = request.nextUrl.searchParams.get("force");
  if (forceValue !== null && forceValue !== "1") {
    return NextResponse.json({ error: "The force parameter must be 1 when provided." }, { status: 400 });
  }

  const supabase = createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
  const { data: state, error: stateReadError } = await supabase
    .from("github_sync_state")
    .select("last_success_at")
    .eq("sync_name", "github_reconcile")
    .maybeSingle();

  if (stateReadError || !state) {
    console.error("Unable to load GitHub reconciliation state.");
    return NextResponse.json({ error: "GitHub reconciliation state is unavailable." }, { status: 503 });
  }

  const startedAt = Date.now();
  const { error: startError } = await supabase
    .from("github_sync_state")
    .update({
      last_started_at: new Date(startedAt).toISOString(),
      last_error_code: null,
      updated_at: new Date(startedAt).toISOString(),
    })
    .eq("sync_name", "github_reconcile");
  if (startError) {
    console.error("Unable to record GitHub reconciliation start.");
    return NextResponse.json({ error: "Unable to start GitHub reconciliation." }, { status: 503 });
  }

  let githubClient: Awaited<ReturnType<typeof createGitHubAppClient>> | null = null;
  try {
    githubClient = await createGitHubAppClient();
    const result = await reconcileGitHubData(
      supabase,
      githubClient,
      forceValue === "1" ? null : state.last_success_at,
    );
    const finishedAt = Date.now();
    const { error: finishError } = await supabase
      .from("github_sync_state")
      .update({
        last_success_at: new Date(finishedAt).toISOString(),
        last_duration_ms: finishedAt - startedAt,
        repository_count: result.repositoryCount,
        work_item_count: result.workItemCount,
        rate_limit_remaining: result.rateLimitRemaining,
        rate_limit_reset_at: result.rateLimitResetAt,
        last_error_code: null,
        updated_at: new Date(finishedAt).toISOString(),
      })
      .eq("sync_name", "github_reconcile");
    if (finishError) {
      throw new GitHubReconciliationError("Unable to record reconciliation completion.", "database_error");
    }

    return NextResponse.json({
      completed: true,
      repositoryCount: result.repositoryCount,
      workItemCount: result.workItemCount,
      durationMs: finishedAt - startedAt,
      rateLimitRemaining: result.rateLimitRemaining,
      rateLimitResetAt: result.rateLimitResetAt,
    });
  } catch (error) {
    const finishedAt = Date.now();
    const failureCode = getErrorCode(error);
    console.error("GitHub reconciliation failed:", failureCode);
    const rateLimit = githubClient?.getRateLimit();
    const { error: failureUpdateError } = await supabase
      .from("github_sync_state")
      .update({
        last_error_at: new Date(finishedAt).toISOString(),
        last_error_code: /^[A-Za-z0-9_-]{1,64}$/.test(failureCode) ? failureCode : "unexpected_error",
        last_duration_ms: finishedAt - startedAt,
        rate_limit_remaining: rateLimit?.remaining ?? null,
        rate_limit_reset_at: rateLimit?.resetAt ?? null,
        updated_at: new Date(finishedAt).toISOString(),
      })
      .eq("sync_name", "github_reconcile");
    if (failureUpdateError) {
      console.error("Unable to record GitHub reconciliation failure.");
    }

    return NextResponse.json(
      { error: "GitHub reconciliation failed.", code: failureCode },
      { status: getFailureStatus(error) },
    );
  }
}
