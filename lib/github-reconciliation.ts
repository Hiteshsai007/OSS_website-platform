import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  githubIssueWebhookSchema,
  githubPullRequestReviewWebhookSchema,
  githubPullRequestWebhookSchema,
  githubRepositoryWebhookSchema,
} from "@/lib/github-webhooks";
import type { GitHubAppClient } from "@/lib/github-app";

const pageSize = 100;
const maxPages = 100;

function parseGitHubPullRequest(value: unknown) {
  if (typeof value !== "object" || value === null) {
    return githubPullRequestWebhookSchema.safeParse(value);
  }
  const pullRequest = value as Record<string, unknown>;
  return githubPullRequestWebhookSchema.safeParse({
    ...pullRequest,
    merged: typeof pullRequest.merged === "boolean"
      ? pullRequest.merged
      : pullRequest.merged_at !== null,
  });
}

export class GitHubReconciliationError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "GitHubReconciliationError";
  }
}

export type GitHubReconciliationResult = {
  repositoryCount: number;
  workItemCount: number;
  rateLimitRemaining: number | null;
  rateLimitResetAt: string | null;
};

function createReconciliationDeliveryId(
  kind: string,
  objectId: number,
  payload: unknown,
): string {
  const digest = createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32);
  return `reconcile:${kind}:${objectId}:${digest}`;
}

function parseRepositoryFullName(fullName: string): { owner: string; name: string } {
  const separator = fullName.indexOf("/");
  if (separator <= 0 || separator === fullName.length - 1) {
    throw new GitHubReconciliationError("GitHub returned an invalid repository name.", "invalid_response");
  }
  return {
    owner: fullName.slice(0, separator),
    name: fullName.slice(separator + 1),
  };
}

async function getAllPages(
  github: GitHubAppClient,
  path: string,
  since?: string | null,
  parameters: Record<string, string> = {},
): Promise<unknown[]> {
  const items: unknown[] = [];

  for (let page = 1; page <= maxPages; page += 1) {
    const url = new URL(path, "https://api.github.com");
    for (const [key, value] of Object.entries(parameters)) {
      url.searchParams.set(key, value);
    }
    url.searchParams.set("per_page", String(pageSize));
    url.searchParams.set("page", String(page));
    if (since) {
      url.searchParams.set("since", since);
    }

    const response = await github.getJson(`${url.pathname}${url.search}`);
    if (!Array.isArray(response)) {
      throw new GitHubReconciliationError("GitHub returned an invalid list response.", "invalid_response");
    }
    items.push(...response);
    if (response.length < pageSize) {
      return items;
    }
  }

  throw new GitHubReconciliationError("GitHub pagination exceeded its safety limit.", "pagination_limit");
}

async function getUpdatedPullRequests(
  github: GitHubAppClient,
  path: string,
  since: string | null,
): Promise<unknown[]> {
  const items: unknown[] = [];
  const sinceTime = since ? Date.parse(since) : null;

  for (let page = 1; page <= maxPages; page += 1) {
    const url = new URL(path, "https://api.github.com");
    url.searchParams.set("state", "all");
    url.searchParams.set("sort", "updated");
    url.searchParams.set("direction", "desc");
    url.searchParams.set("per_page", String(pageSize));
    url.searchParams.set("page", String(page));

    const response = await github.getJson(`${url.pathname}${url.search}`);
    if (!Array.isArray(response)) {
      throw new GitHubReconciliationError("GitHub returned an invalid pull-request list.", "invalid_response");
    }

    const pageItems = response.flatMap((item) => {
      const parsed = parseGitHubPullRequest(item);
      if (!parsed.success) {
        throw new GitHubReconciliationError("GitHub returned an invalid pull request.", "invalid_response");
      }
      return sinceTime === null || Date.parse(parsed.data.updated_at) >= sinceTime
        ? [parsed.data]
        : [];
    });
    items.push(...pageItems);

    const allOlderThanSince = sinceTime !== null
      && response.length > 0
      && response.every((item) => {
        const parsed = parseGitHubPullRequest(item);
        return parsed.success && Date.parse(parsed.data.updated_at) < sinceTime;
      });
    if (response.length < pageSize || allOlderThanSince) {
      return items;
    }
  }

  throw new GitHubReconciliationError("GitHub pagination exceeded its safety limit.", "pagination_limit");
}

async function processRepository(
  supabase: SupabaseClient,
  github: GitHubAppClient,
  repositoryId: number,
  since: string | null,
): Promise<{ workItemCount: number }> {
  const rawRepository = await github.getJson(`/repositories/${repositoryId}`);
  const repository = githubRepositoryWebhookSchema.safeParse(rawRepository);
  if (!repository.success || repository.data.id !== repositoryId) {
    throw new GitHubReconciliationError("GitHub returned invalid repository metadata.", "invalid_response");
  }

  const repositoryResult = await supabase.rpc("process_github_repository_reconciliation", {
    p_delivery_id: createReconciliationDeliveryId("repository", repositoryId, repository.data),
    p_repository: repository.data,
  });
  if (repositoryResult.error) {
    throw new GitHubReconciliationError("The repository snapshot could not be stored.", "database_error");
  }
  if (typeof repositoryResult.data !== "boolean") {
    throw new GitHubReconciliationError("Repository reconciliation returned an invalid result.", "database_error");
  }

  const { owner, name } = parseRepositoryFullName(repository.data.full_name);
  const repositoryPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const rawIssues = await getAllPages(
    github,
    `${repositoryPath}/issues`,
    since,
    { state: "all" },
  );
  const issues = rawIssues.filter((item) => (
    typeof item === "object"
    && item !== null
    && !("pull_request" in item)
  ));
  const pullRequests = await getUpdatedPullRequests(github, `${repositoryPath}/pulls`, since);
  let workItemCount = 0;

  for (const rawIssue of issues) {
    const issue = githubIssueWebhookSchema.safeParse(rawIssue);
    if (!issue.success) {
      throw new GitHubReconciliationError("GitHub returned an invalid issue.", "invalid_response");
    }
    const result = await supabase.rpc("process_github_activity_reconciliation", {
      p_delivery_id: createReconciliationDeliveryId("issue", issue.data.id, issue.data),
      p_event_name: "issues",
      p_repository: { id: repositoryId },
      p_issue: issue.data,
      p_pull_request: null,
      p_review: null,
    });
    if (result.error || typeof result.data !== "boolean") {
      throw new GitHubReconciliationError("The issue snapshot could not be stored.", "database_error");
    }
    workItemCount += 1;
  }

  for (const rawPullRequest of pullRequests) {
    const pullRequest = githubPullRequestWebhookSchema.safeParse(rawPullRequest);
    if (!pullRequest.success) {
      throw new GitHubReconciliationError("GitHub returned an invalid pull request.", "invalid_response");
    }
    const pullResult = await supabase.rpc("process_github_activity_reconciliation", {
      p_delivery_id: createReconciliationDeliveryId("pull-request", pullRequest.data.id, pullRequest.data),
      p_event_name: "pull_request",
      p_repository: { id: repositoryId },
      p_issue: null,
      p_pull_request: pullRequest.data,
      p_review: null,
    });
    if (pullResult.error || typeof pullResult.data !== "boolean") {
      throw new GitHubReconciliationError("The pull-request snapshot could not be stored.", "database_error");
    }
    workItemCount += 1;

    const rawReviews = await getAllPages(
      github,
      `${repositoryPath}/pulls/${pullRequest.data.number}/reviews`,
    );
    const reviews = rawReviews.flatMap((rawReview) => {
      if (typeof rawReview !== "object" || rawReview === null || !("state" in rawReview)) {
        return [];
      }
      const normalized = {
        ...rawReview,
        state: typeof rawReview.state === "string" ? rawReview.state.toLowerCase() : rawReview.state,
      };
      const parsed = githubPullRequestReviewWebhookSchema.safeParse(normalized);
      return parsed.success ? [parsed.data] : [];
    });
    const latestByReviewer = new Map<string, (typeof reviews)[number]>();
    for (const review of reviews) {
      const reviewerKey = review.user?.login?.trim().toLowerCase();
      if (!reviewerKey) continue;
      const existing = latestByReviewer.get(reviewerKey);
      if (!existing || Date.parse(review.submitted_at) >= Date.parse(existing.submitted_at)) {
        latestByReviewer.set(reviewerKey, review);
      }
    }

    const reviewsToSync = Array.from(latestByReviewer.values()).sort(
      (a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at),
    );

    for (const review of reviewsToSync) {
      const reviewResult = await supabase.rpc("process_github_activity_reconciliation", {
        p_delivery_id: createReconciliationDeliveryId(
          "pull-request-review",
          pullRequest.data.id,
          review,
        ),
        p_event_name: "pull_request_review",
        p_repository: { id: repositoryId },
        p_issue: null,
        p_pull_request: pullRequest.data,
        p_review: review,
      });
      if (reviewResult.error || typeof reviewResult.data !== "boolean") {
        throw new GitHubReconciliationError("The pull-request review snapshot could not be stored.", "database_error");
      }
    }
  }

  return { workItemCount };
}

export async function reconcileGitHubData(
  supabase: SupabaseClient,
  github: GitHubAppClient,
  since: string | null,
): Promise<GitHubReconciliationResult> {
  const { data: projects, error } = await supabase
    .from("projects")
    .select("github_repository_id")
    .not("github_repository_id", "is", null);

  if (error) {
    throw new GitHubReconciliationError("Linked GitHub repositories could not be loaded.", "database_error");
  }

  const repositoryIds = [...new Set((projects ?? [])
    .map((project) => Number(project.github_repository_id))
    .filter((id) => Number.isSafeInteger(id) && id > 0))];
  let nextRepository = 0;
  let workItemCount = 0;
  let firstError: unknown = null;
  const workerCount = Math.min(3, repositoryIds.length);

  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextRepository;
      nextRepository += 1;
      const repositoryId = repositoryIds[index];
      if (repositoryId === undefined) {
        return;
      }

      try {
        const result = await processRepository(supabase, github, repositoryId, since);
        workItemCount += result.workItemCount;
      } catch (error) {
        firstError ??= error;
      }
    }
  }));

  if (firstError) {
    throw firstError;
  }

  const rateLimit = github.getRateLimit();
  return {
    repositoryCount: repositoryIds.length,
    workItemCount,
    rateLimitRemaining: rateLimit.remaining,
    rateLimitResetAt: rateLimit.resetAt,
  };
}
