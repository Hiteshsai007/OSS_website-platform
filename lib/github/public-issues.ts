import { z } from "zod";
import {
  githubCommentResponseSchema,
  githubIssueResponseSchema,
  githubLabelResponseSchema,
  githubMilestoneResponseSchema,
} from "@/lib/github/issue-sync-client";

const cacheTtlMs = 60_000;
const apiBaseUrl = "https://api.github.com";

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

const listCache = new Map<string, CacheEntry<PublicGitHubRepoSnapshot>>();
const pullRequestCache = new Map<string, CacheEntry<PublicGitHubPullRequestsSnapshot>>();
const detailCache = new Map<string, CacheEntry<PublicGitHubIssueWithComments>>();

const publicRepoSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  full_name: z.string(),
  html_url: z.string().url(),
  description: z.string().nullable().optional(),
  default_branch: z.string().optional(),
  private: z.boolean().optional(),
  archived: z.boolean().optional(),
  open_issues_count: z.number().int().nonnegative().optional(),
});

export type PublicGitHubIssueItem = z.infer<typeof githubIssueResponseSchema> & {
  comments?: number;
};

export const githubPullRequestResponseSchema = z.object({
  id: z.number().int().positive(),
  number: z.number().int().positive(),
  title: z.string(),
  html_url: z.string().url(),
  state: z.enum(["open", "closed"]),
  draft: z.boolean().optional(),
  merged_at: z.string().nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
  user: z.object({ login: z.string() }).nullable().optional(),
  labels: z
    .array(
      z.object({
        id: z.number().int().optional(),
        name: z.string(),
        color: z.string().optional(),
      }),
    )
    .optional(),
});

export type PublicGitHubPullRequestItem = z.infer<typeof githubPullRequestResponseSchema>;

export type PublicGitHubPullRequestsSnapshot = {
  ok: boolean;
  complete: boolean;
  pullRequests: PublicGitHubPullRequestItem[];
  fetchedAt: string;
  rateLimited: boolean;
};

export type PublicGitHubLabel = z.infer<typeof githubLabelResponseSchema>;
export type PublicGitHubMilestone = z.infer<typeof githubMilestoneResponseSchema>;
export type PublicGitHubComment = z.infer<typeof githubCommentResponseSchema>;

export type PublicGitHubRepoSnapshot = {
  ok: boolean;
  complete: boolean;
  repo: z.infer<typeof publicRepoSchema> | null;
  issues: PublicGitHubIssueItem[];
  labels: PublicGitHubLabel[];
  milestones: PublicGitHubMilestone[];
  fetchedAt: string;
  rateLimited: boolean;
};

export type PublicGitHubIssueWithComments = {
  repoId: number;
  issue: PublicGitHubIssueItem;
  comments: PublicGitHubComment[];
  commentsComplete: boolean;
};

export function parseGitHubRepositoryUrl(
  rawUrl: string | null | undefined,
): { owner: string; name: string; fullName: string; htmlUrl: string } | null {
  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl.trim());
    if (url.hostname !== "github.com" && url.hostname !== "www.github.com") {
      return null;
    }
    const parts = url.pathname
      .replace(/\.git$/i, "")
      .split("/")
      .map((p) => p.trim())
      .filter(Boolean);

    if (parts.length < 2) return null;
    const owner = parts[0];
    const name = parts[1];
    if (!owner || !name) return null;

    return {
      owner,
      name,
      fullName: `${owner}/${name}`,
      htmlUrl: `https://github.com/${owner}/${name}`,
    };
  } catch {
    return null;
  }
}

function buildPublicHeaders(): HeadersInit {
  const token = (process.env.GITHUB_PUBLIC_READ_TOKEN ?? "").trim();
  return {
    Accept: "application/vnd.github+json",
    "User-Agent": "OSS-Club-Platform/1.0",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function fetchPublicJson(path: string, fetcher: typeof fetch = fetch): Promise<{
  ok: boolean;
  status: number;
  data: unknown;
}> {
  try {
    const response = await fetcher(`${apiBaseUrl}${path}`, {
      headers: buildPublicHeaders(),
      signal: AbortSignal.timeout(8_000),
      next: { revalidate: 60 },
    });
    if (!response.ok) {
      return { ok: false, status: response.status, data: null };
    }
    const data = await response.json();
    return { ok: true, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

export async function fetchPublicGitHubRepoSnapshot(
  fullName: string,
  fetcher: typeof fetch = fetch,
): Promise<PublicGitHubRepoSnapshot> {
  const cacheKey = fullName.toLowerCase();
  const cached = listCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const repoRes = await fetchPublicJson(`/repos/${fullName}`, fetcher);
  const repoRateLimited = repoRes.status === 403 || repoRes.status === 429;
  const repoParsed = repoRes.ok ? publicRepoSchema.safeParse(repoRes.data) : null;

  // Fail closed: never expose issue/label/milestone data unless GitHub explicitly confirms private === false.
  if (!repoParsed?.success || repoParsed.data.private !== false) {
    return {
      ok: false,
      complete: false,
      repo: null,
      issues: [],
      labels: [],
      milestones: [],
      fetchedAt: new Date().toISOString(),
      rateLimited: repoRateLimited,
    };
  }

  const [labelsRes, milestonesRes] = await Promise.all([
    fetchPublicJson(`/repos/${fullName}/labels?per_page=100`, fetcher),
    fetchPublicJson(`/repos/${fullName}/milestones?state=all&per_page=50`, fetcher),
  ]);

  // Follow GitHub issue pagination so older open work is not omitted by a fixed 2-page cap.
  const maxIssuePages = 20;
  const rawIssues: unknown[] = [];
  let rateLimited = repoRateLimited;
  let issuesFetchOk = true;
  let issuesComplete = false;

  for (let page = 1; page <= maxIssuePages; page += 1) {
    const pageRes = await fetchPublicJson(
      `/repos/${fullName}/issues?state=all&per_page=100&page=${page}&sort=updated&direction=desc`,
      fetcher,
    );
    if (pageRes.status === 403 || pageRes.status === 429) {
      rateLimited = true;
      issuesFetchOk = false;
      issuesComplete = false;
      break;
    }
    if (!pageRes.ok || !Array.isArray(pageRes.data)) {
      issuesFetchOk = false;
      issuesComplete = false;
      break;
    }
    rawIssues.push(...pageRes.data);
    if (pageRes.data.length < 100) {
      issuesComplete = true;
      break;
    }
  }

  const seenNumbers = new Set<number>();
  const issues: PublicGitHubIssueItem[] = [];
  for (const item of rawIssues) {
    if (typeof item === "object" && item !== null && "pull_request" in item) {
      continue;
    }
    const parsed = githubIssueResponseSchema.safeParse(item);
    if (!parsed.success || parsed.data.pull_request !== undefined) continue;
    if (seenNumbers.has(parsed.data.number)) continue;
    seenNumbers.add(parsed.data.number);
    const commentCount =
      typeof item === "object" && item !== null && "comments" in item && typeof item.comments === "number"
        ? item.comments
        : 0;
    issues.push({ ...parsed.data, comments: commentCount });
  }

  const labels = (Array.isArray(labelsRes.data) ? labelsRes.data : [])
    .map((l) => githubLabelResponseSchema.safeParse(l))
    .filter((r) => r.success)
    .map((r) => r.data);

  const milestones = (Array.isArray(milestonesRes.data) ? milestonesRes.data : [])
    .map((m) => githubMilestoneResponseSchema.safeParse(m))
    .filter((r) => r.success)
    .map((r) => r.data);

  const snapshot: PublicGitHubRepoSnapshot = {
    ok: issuesFetchOk,
    complete: issuesFetchOk && issuesComplete,
    repo: repoParsed.data,
    issues,
    labels,
    milestones,
    fetchedAt: new Date().toISOString(),
    rateLimited,
  };

  if (!rateLimited && issuesFetchOk) {
    listCache.set(cacheKey, {
      value: snapshot,
      expiresAt: Date.now() + cacheTtlMs,
    });
  }

  return snapshot;
}

export async function fetchPublicGitHubPullRequests(
  fullName: string,
  fetcher: typeof fetch = fetch,
): Promise<PublicGitHubPullRequestsSnapshot> {
  const cacheKey = fullName.toLowerCase();
  const cached = pullRequestCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  // Reuse an already-verified public repository check from listCache when fresh
  // so parallel Issues + PR fetches do not duplicate the /repos/:fullName request.
  const cachedRepoSnapshot = listCache.get(cacheKey);
  let repoConfirmedPublic =
    cachedRepoSnapshot !== undefined &&
    cachedRepoSnapshot.expiresAt > Date.now() &&
    cachedRepoSnapshot.value.repo?.private === false;
  let rateLimited = false;

  if (!repoConfirmedPublic) {
    const repoRes = await fetchPublicJson(`/repos/${fullName}`, fetcher);
    rateLimited = repoRes.status === 403 || repoRes.status === 429;
    const repoParsed = repoRes.ok ? publicRepoSchema.safeParse(repoRes.data) : null;
    repoConfirmedPublic = Boolean(repoParsed?.success && repoParsed.data.private === false);
  }

  // Fail closed: never expose pull request data unless GitHub explicitly confirms private === false.
  if (!repoConfirmedPublic) {
    return {
      ok: false,
      complete: false,
      pullRequests: [],
      fetchedAt: new Date().toISOString(),
      rateLimited,
    };
  }

  // Query GitHub's dedicated Pull Requests endpoint separately for open and closed/merged PRs
  // so high-volume historical merged/closed PRs can never push older open PRs out of the window,
  // and Issues and PRs are never conflated.
  const maxOpenPages = 5;
  const rawPulls: unknown[] = [];
  let pullsFetchOk = true;
  let pullsComplete = false;

  for (let page = 1; page <= maxOpenPages; page += 1) {
    const pageRes = await fetchPublicJson(
      `/repos/${fullName}/pulls?state=open&per_page=100&page=${page}&sort=updated&direction=desc`,
      fetcher,
    );
    if (pageRes.status === 403 || pageRes.status === 429) {
      rateLimited = true;
      pullsFetchOk = false;
      pullsComplete = false;
      break;
    }
    if (!pageRes.ok || !Array.isArray(pageRes.data)) {
      pullsFetchOk = false;
      pullsComplete = false;
      break;
    }
    rawPulls.push(...pageRes.data);
    if (pageRes.data.length < 100) {
      pullsComplete = true;
      break;
    }
  }

  if (pullsFetchOk) {
    const closedRes = await fetchPublicJson(
      `/repos/${fullName}/pulls?state=closed&per_page=100&page=1&sort=updated&direction=desc`,
      fetcher,
    );
    if (closedRes.status === 403 || closedRes.status === 429) {
      rateLimited = true;
      pullsFetchOk = false;
      pullsComplete = false;
    } else if (!closedRes.ok || !Array.isArray(closedRes.data)) {
      pullsFetchOk = false;
      pullsComplete = false;
    } else {
      rawPulls.push(...closedRes.data);
      if (closedRes.data.length >= 100) {
        pullsComplete = false;
      }
    }
  }

  const seenNumbers = new Set<number>();
  const pullRequests: PublicGitHubPullRequestItem[] = [];
  for (const item of rawPulls) {
    const parsed = githubPullRequestResponseSchema.safeParse(item);
    if (!parsed.success) continue;
    if (seenNumbers.has(parsed.data.number)) continue;
    seenNumbers.add(parsed.data.number);
    pullRequests.push(parsed.data);
  }
  pullRequests.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));

  const snapshot: PublicGitHubPullRequestsSnapshot = {
    ok: pullsFetchOk,
    complete: pullsFetchOk && pullsComplete,
    pullRequests,
    fetchedAt: new Date().toISOString(),
    rateLimited,
  };

  if (!rateLimited && pullsFetchOk) {
    pullRequestCache.set(cacheKey, {
      value: snapshot,
      expiresAt: Date.now() + cacheTtlMs,
    });
  }

  return snapshot;
}

export async function fetchPublicGitHubIssueDetail(
  fullName: string,
  issueNumber: number,
  fetcher: typeof fetch = fetch,
): Promise<PublicGitHubIssueWithComments | null> {
  const cacheKey = `${fullName.toLowerCase()}#${issueNumber}`;
  const cached = detailCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  // Verify the repository is explicitly public before returning issue body or comments.
  const repoRes = await fetchPublicJson(`/repos/${fullName}`, fetcher);
  const repoParsed = repoRes.ok ? publicRepoSchema.safeParse(repoRes.data) : null;
  if (!repoParsed?.success || repoParsed.data.private !== false) {
    return null;
  }

  const issueRes = await fetchPublicJson(`/repos/${fullName}/issues/${issueNumber}`, fetcher);
  if (!issueRes.ok || !issueRes.data) return null;
  if (typeof issueRes.data === "object" && "pull_request" in issueRes.data) return null;

  const parsedIssue = githubIssueResponseSchema.safeParse(issueRes.data);
  if (!parsedIssue.success) return null;

  const commentCount =
    typeof issueRes.data === "object" &&
    "comments" in issueRes.data &&
    typeof (issueRes.data as { comments?: unknown }).comments === "number"
      ? ((issueRes.data as { comments: number }).comments)
      : 0;

  // Follow GitHub comment pagination so threads with >100 comments are not truncated.
  const comments: PublicGitHubComment[] = [];
  const maxCommentPages = 20;
  let commentsComplete = false;
  for (let page = 1; page <= maxCommentPages; page += 1) {
    const pagePath =
      page === 1
        ? `/repos/${fullName}/issues/${issueNumber}/comments?per_page=100`
        : `/repos/${fullName}/issues/${issueNumber}/comments?per_page=100&page=${page}`;
    const commentsRes = await fetchPublicJson(pagePath, fetcher);
    if (!commentsRes.ok || !Array.isArray(commentsRes.data)) {
      commentsComplete = false;
      break;
    }
    if (commentsRes.data.length === 0) {
      commentsComplete = true;
      break;
    }
    for (const rawComment of commentsRes.data) {
      const parsed = githubCommentResponseSchema.safeParse(rawComment);
      if (parsed.success) comments.push(parsed.data);
    }
    if (commentsRes.data.length < 100) {
      commentsComplete = true;
      break;
    }
  }

  const result: PublicGitHubIssueWithComments = {
    repoId: repoParsed.data.id,
    issue: { ...parsedIssue.data, comments: commentCount },
    comments,
    commentsComplete,
  };

  if (commentsComplete) {
    detailCache.set(cacheKey, {
      value: result,
      expiresAt: Date.now() + cacheTtlMs,
    });
  }

  return result;
}
