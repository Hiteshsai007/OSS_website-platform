import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { createGitHubAppClient, GitHubApiError } from "@/lib/github-app";
import {
  GitHubReconciliationError,
  reconcileGitHubData,
} from "@/lib/github-reconciliation";
import {
  processPendingGitHubSyncJobs,
  reconcileProjectRepositoryIssues,
} from "@/lib/github/sync-processor";

export const maxDuration = 120;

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
  if (!isCronAuthorized(request.headers.get("authorization"), cronSecret)) {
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
    // Share a hard remaining deadline across both queued writes and repository reconciliation
    // so neither phase can exceed Vercel's maxDuration (120s) and leave claimed jobs stranded.
    const handlerDeadlineMs = startedAt + (maxDuration - 15) * 1000;
    const remainingBudgetMs = Math.max(0, handlerDeadlineMs - Date.now());
    const [jobQueueSummary, trackerSyncSummary] =
      remainingBudgetMs > 0
        ? await Promise.all([
            processPendingGitHubSyncJobs(supabase, 30, {
              deadlineMs: handlerDeadlineMs,
            }),
            reconcileProjectRepositoryIssues(supabase, githubClient, {
              sinceOverride: forceValue === "1" ? null : undefined,
              budgetMs: Math.min(60_000, Math.max(0, remainingBudgetMs - 15_000)),
            }),
          ])
        : [
            { processed: 0, succeeded: 0, failed: 0 },
            { repositoriesAttempted: 0, repositoriesSynced: 0, repositoriesFailed: 0, issuesUpserted: 0 },
          ];
    if (trackerSyncSummary.repositoriesAttempted > 0 && trackerSyncSummary.repositoriesSynced === 0) {
      throw new GitHubReconciliationError(
        "All repository tracker reconciliations failed during cron run.",
        "tracker_sync_failed",
      );
    }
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
      completed: trackerSyncSummary.repositoriesFailed === 0,
      repositoryCount: result.repositoryCount,
      workItemCount: result.workItemCount,
      trackerRepositoriesAttempted: trackerSyncSummary.repositoriesAttempted,
      trackerRepositoriesSynced: trackerSyncSummary.repositoriesSynced,
      trackerRepositoriesFailed: trackerSyncSummary.repositoriesFailed,
      trackerIssuesUpserted: trackerSyncSummary.issuesUpserted,
      syncJobsProcessed: jobQueueSummary.processed,
      syncJobsSucceeded: jobQueueSummary.succeeded,
      syncJobsFailed: jobQueueSummary.failed,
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
