import { z } from "zod";
import {
  githubCommentResponseSchema,
  githubIssueResponseSchema,
  githubLabelResponseSchema,
  githubMilestoneResponseSchema,
} from "@/lib/github/issue-sync-client";

const cacheTtlMs = 30_000;
const maxCacheEntries = 200;
const apiBaseUrl = "https://api.github.com";
const githubSegmentPattern = /^[a-zA-Z0-9._-]+$/;

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

const listCache = new Map<string, CacheEntry<PublicGitHubRepoSnapshot>>();
const repoMetaCache = new Map<string, CacheEntry<PublicGitHubRepo>>();
const pullRequestCache = new Map<string, CacheEntry<PublicGitHubPullRequestsSnapshot>>();
const detailCache = new Map<string, CacheEntry<PublicGitHubIssueWithComments>>();

function getCachedEntry<T>(cache: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedEntry<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T): void {
  const now = Date.now();
  if (cache.size >= maxCacheEntries) {
    for (const [existingKey, existingEntry] of cache) {
      if (existingEntry.expiresAt <= now) {
        cache.delete(existingKey);
      }
    }
    if (cache.size >= maxCacheEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) {
        cache.delete(oldestKey);
      }
    }
  }
  cache.set(key, {
    value,
    expiresAt: now + cacheTtlMs,
  });
}

function evictPublicRepoCaches(cacheKey: string): void {
  listCache.delete(cacheKey);
  repoMetaCache.delete(cacheKey);
  pullRequestCache.delete(cacheKey);
  const detailPrefix = `${cacheKey}#`;
  for (const key of detailCache.keys()) {
    if (key.startsWith(detailPrefix)) {
      detailCache.delete(key);
    }
  }
}

function isSafeGitHubSegment(segment: string): boolean {
  return segment.length > 0 && segment !== "." && segment !== ".." && githubSegmentPattern.test(segment);
}

function encodeGitHubRepoPath(
  fullName: string,
): { owner: string; name: string; normalizedFullName: string; encodedPath: string } | null {
  const parts = fullName.trim().split("/");
  if (parts.length !== 2) return null;
  const [owner, name] = parts;
  if (!isSafeGitHubSegment(owner) || !isSafeGitHubSegment(name)) {
    return null;
  }
  return {
    owner,
    name,
    normalizedFullName: `${owner}/${name}`,
    encodedPath: `${encodeURIComponent(owner)}/${encodeURIComponent(name)}`,
  };
}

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

export type PublicGitHubRepo = z.infer<typeof publicRepoSchema>;

export type PublicGitHubFailureReason =
  | "not_found"
  | "private_or_inaccessible"
  | "rate_limited"
  | "unavailable";

export type PublicGitHubRepoMetadataResult =
  | { ok: true; repo: PublicGitHubRepo }
  | {
      ok: false;
      reason: PublicGitHubFailureReason;
      status: number;
      retryAfterSeconds: number | null;
      rateLimitResetAt: string | null;
    };

export type PublicGitHubIssueDetailResult =
  | { ok: true; detail: PublicGitHubIssueWithComments }
  | {
      ok: false;
      reason: PublicGitHubFailureReason;
      scope?: "repository" | "issue" | "pull_request";
      status: number;
      retryAfterSeconds: number | null;
      rateLimitResetAt: string | null;
    };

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
  repo: PublicGitHubRepo | null;
  issues: PublicGitHubIssueItem[];
  labels: PublicGitHubLabel[];
  milestones: PublicGitHubMilestone[];
  fetchedAt: string;
  rateLimited: boolean;
  failureReason?: PublicGitHubFailureReason;
  retryAfterSeconds?: number | null;
  rateLimitResetAt?: string | null;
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
    if (!isSafeGitHubSegment(owner) || !isSafeGitHubSegment(name)) return null;

    return {
      owner,
      name,
      fullName: `${owner}/${name}`,
      htmlUrl: `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`,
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

function parseRetryAfterSeconds(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const numeric = Number(headerValue);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.ceil(numeric);
  }
  const dateMs = Date.parse(headerValue);
  if (Number.isFinite(dateMs)) {
    const diffSeconds = Math.ceil((dateMs - Date.now()) / 1000);
    return diffSeconds > 0 ? diffSeconds : null;
  }
  return null;
}

function parseRateLimitResetAt(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  const reset = Number(trimmed);
  if (!Number.isFinite(reset) || reset <= 0) return null;
  const resetDate = new Date(reset * 1000);
  return Number.isNaN(resetDate.getTime()) ? null : resetDate.toISOString();
}

type FetchPublicJsonResult = {
  ok: boolean;
  status: number;
  data: unknown;
  rateLimited: boolean;
  retryAfterSeconds: number | null;
  rateLimitResetAt: string | null;
  invalidPayload?: boolean;
};

async function fetchPublicJson(
  path: string,
  fetcher: typeof fetch = fetch,
): Promise<FetchPublicJsonResult> {
  try {
    const response = await fetcher(`${apiBaseUrl}${path}`, {
      headers: buildPublicHeaders(),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get("retry-after"));
    const rateLimitResetAt = parseRateLimitResetAt(response.headers.get("x-ratelimit-reset"));

    if (!response.ok) {
      const bodyText = await response.text().catch(() => "");
      const rateLimited =
        response.status === 429 ||
        (response.status === 403 &&
          (response.headers.get("x-ratelimit-remaining") === "0" ||
            response.headers.has("retry-after") ||
            /rate limit/i.test(bodyText)));

      return {
        ok: false,
        status: response.status,
        data: null,
        rateLimited,
        retryAfterSeconds,
        rateLimitResetAt,
      };
    }
    try {
      const data = await response.json();
      return {
        ok: true,
        status: response.status,
        data,
        rateLimited: false,
        retryAfterSeconds,
        rateLimitResetAt,
      };
    } catch {
      return {
        ok: false,
        status: response.status,
        data: null,
        rateLimited: false,
        retryAfterSeconds,
        rateLimitResetAt,
        invalidPayload: true,
      };
    }
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      rateLimited: false,
      retryAfterSeconds: null,
      rateLimitResetAt: null,
    };
  }
}

function classifyPublicHttpFailure(res: FetchPublicJsonResult): PublicGitHubFailureReason {
  if (res.rateLimited) return "rate_limited";
  if (res.status === 0 || res.status >= 500 || res.invalidPayload) return "unavailable";
  if (res.status === 401 || res.status === 403) return "private_or_inaccessible";
  if (res.status === 404) return "not_found";
  return "unavailable";
}

export async function fetchPublicGitHubRepoMetadata(
  fullName: string,
  fetcher: typeof fetch = fetch,
  options?: { bypassCache?: boolean },
): Promise<PublicGitHubRepoMetadataResult> {
  const repoPath = encodeGitHubRepoPath(fullName);
  if (!repoPath) {
    return {
      ok: false,
      reason: "not_found",
      status: 404,
      retryAfterSeconds: null,
      rateLimitResetAt: null,
    };
  }

  const useSharedCache = fetcher === fetch;
  const cacheKey = repoPath.normalizedFullName.toLowerCase();
  if (useSharedCache && !options?.bypassCache) {
    const cachedSnapshot = getCachedEntry(listCache, cacheKey);
    if (cachedSnapshot?.repo?.private === false) {
      return { ok: true, repo: cachedSnapshot.repo };
    }
    const cachedMeta = getCachedEntry(repoMetaCache, cacheKey);
    if (cachedMeta?.private === false) {
      return { ok: true, repo: cachedMeta };
    }
  }

  const repoRes = await fetchPublicJson(`/repos/${repoPath.encodedPath}`, fetcher);
  if (!repoRes.ok) {
    const reason = classifyPublicHttpFailure(repoRes);
    if (useSharedCache && (reason === "private_or_inaccessible" || reason === "not_found")) {
      evictPublicRepoCaches(cacheKey);
    }
    return {
      ok: false,
      reason,
      status: repoRes.status,
      retryAfterSeconds: repoRes.retryAfterSeconds,
      rateLimitResetAt: repoRes.rateLimitResetAt,
    };
  }

  const repoParsed = publicRepoSchema.safeParse(repoRes.data);
  if (!repoParsed.success) {
    return {
      ok: false,
      reason: "unavailable",
      status: repoRes.status,
      retryAfterSeconds: null,
      rateLimitResetAt: null,
    };
  }

  // Fail closed: never expose issue/label/milestone data unless GitHub explicitly confirms private === false.
  if (repoParsed.data.private !== false) {
    if (useSharedCache) {
      evictPublicRepoCaches(cacheKey);
    }
    return {
      ok: false,
      reason: "private_or_inaccessible",
      status: 403,
      retryAfterSeconds: null,
      rateLimitResetAt: null,
    };
  }

  if (useSharedCache) {
    setCachedEntry(repoMetaCache, cacheKey, repoParsed.data);
  }

  return { ok: true, repo: repoParsed.data };
}

export async function fetchPublicGitHubRepoSnapshot(
  fullName: string,
  fetcher: typeof fetch = fetch,
): Promise<PublicGitHubRepoSnapshot> {
  const repoPath = encodeGitHubRepoPath(fullName);
  if (!repoPath) {
    return {
      ok: false,
      complete: false,
      repo: null,
      issues: [],
      labels: [],
      milestones: [],
      fetchedAt: new Date().toISOString(),
      rateLimited: false,
      failureReason: "not_found",
      retryAfterSeconds: null,
      rateLimitResetAt: null,
    };
  }

  const useSharedCache = fetcher === fetch;
  const cacheKey = repoPath.normalizedFullName.toLowerCase();
  if (useSharedCache) {
    const cached = getCachedEntry(listCache, cacheKey);
    if (cached && cached.repo?.private === false) {
      return cached;
    }
  }

  const metaResult = await fetchPublicGitHubRepoMetadata(repoPath.normalizedFullName, fetcher);

  // Fail closed: never expose issue/label/milestone data unless GitHub explicitly confirms private === false.
  if (!metaResult.ok) {
    return {
      ok: false,
      complete: false,
      repo: null,
      issues: [],
      labels: [],
      milestones: [],
      fetchedAt: new Date().toISOString(),
      rateLimited: metaResult.reason === "rate_limited",
      failureReason: metaResult.reason,
      retryAfterSeconds: metaResult.retryAfterSeconds,
      rateLimitResetAt: metaResult.rateLimitResetAt,
    };
  }

  const [labelsRes, milestonesRes] = await Promise.all([
    fetchPublicJson(`/repos/${repoPath.encodedPath}/labels?per_page=100`, fetcher),
    fetchPublicJson(`/repos/${repoPath.encodedPath}/milestones?state=all&per_page=50`, fetcher),
  ]);

  // Follow GitHub issue pagination so older open work is not omitted by a fixed 2-page cap.
  const maxIssuePages = 20;
  const rawIssues: unknown[] = [];
  let rateLimited = false;
  let issuesFetchOk = true;
  let issuesComplete = false;
  let failureReason: PublicGitHubFailureReason | undefined;
  let retryAfterSeconds: number | null = null;
  let rateLimitResetAt: string | null = null;

  for (let page = 1; page <= maxIssuePages; page += 1) {
    const pageRes = await fetchPublicJson(
      `/repos/${repoPath.encodedPath}/issues?state=all&per_page=100&page=${page}&sort=updated&direction=desc`,
      fetcher,
    );
    if (pageRes.rateLimited) {
      rateLimited = true;
      issuesFetchOk = false;
      issuesComplete = false;
      failureReason = "rate_limited";
      retryAfterSeconds = pageRes.retryAfterSeconds;
      rateLimitResetAt = pageRes.rateLimitResetAt;
      break;
    }
    if (!pageRes.ok || !Array.isArray(pageRes.data)) {
      issuesFetchOk = false;
      issuesComplete = false;
      failureReason = classifyPublicHttpFailure(pageRes);
      retryAfterSeconds = pageRes.retryAfterSeconds;
      rateLimitResetAt = pageRes.rateLimitResetAt;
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
    repo: metaResult.repo,
    issues,
    labels,
    milestones,
    fetchedAt: new Date().toISOString(),
    rateLimited,
    ...(issuesFetchOk ? {} : { failureReason, retryAfterSeconds, rateLimitResetAt }),
  };

  if (useSharedCache && !rateLimited && issuesFetchOk) {
    setCachedEntry(listCache, cacheKey, snapshot);
  }

  return snapshot;
}

export async function fetchPublicGitHubPullRequests(
  fullName: string,
  fetcher: typeof fetch = fetch,
): Promise<PublicGitHubPullRequestsSnapshot> {
  const repoPath = encodeGitHubRepoPath(fullName);
  if (!repoPath) {
    return {
      ok: false,
      complete: false,
      pullRequests: [],
      fetchedAt: new Date().toISOString(),
      rateLimited: false,
    };
  }

  const useSharedCache = fetcher === fetch;
  const cacheKey = repoPath.normalizedFullName.toLowerCase();
  if (useSharedCache) {
    const cached = getCachedEntry(pullRequestCache, cacheKey);
    if (cached) {
      return cached;
    }
  }

  const metaResult = await fetchPublicGitHubRepoMetadata(repoPath.normalizedFullName, fetcher);
  let rateLimited = !metaResult.ok && metaResult.reason === "rate_limited";

  // Fail closed: never expose pull request data unless GitHub explicitly confirms private === false.
  if (!metaResult.ok) {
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
      `/repos/${repoPath.encodedPath}/pulls?state=open&per_page=100&page=${page}&sort=updated&direction=desc`,
      fetcher,
    );
    if (pageRes.rateLimited) {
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
      `/repos/${repoPath.encodedPath}/pulls?state=closed&per_page=100&page=1&sort=updated&direction=desc`,
      fetcher,
    );
    if (closedRes.rateLimited) {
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

  if (useSharedCache && !rateLimited && pullsFetchOk) {
    setCachedEntry(pullRequestCache, cacheKey, snapshot);
  }

  return snapshot;
}

export async function fetchPublicGitHubIssueDetailWithStatus(
  fullName: string,
  issueNumber: number,
  fetcher: typeof fetch = fetch,
): Promise<PublicGitHubIssueDetailResult> {
  const repoPath = encodeGitHubRepoPath(fullName);
  if (!repoPath) {
    return {
      ok: false,
      reason: "not_found",
      scope: "repository",
      status: 404,
      retryAfterSeconds: null,
      rateLimitResetAt: null,
    };
  }

  if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
    return {
      ok: false,
      reason: "not_found",
      scope: "issue",
      status: 404,
      retryAfterSeconds: null,
      rateLimitResetAt: null,
    };
  }

  const useSharedCache = fetcher === fetch;
  const cacheKey = `${repoPath.normalizedFullName.toLowerCase()}#${issueNumber}`;
  if (useSharedCache) {
    const cached = getCachedEntry(detailCache, cacheKey);
    if (cached) {
      return { ok: true, detail: cached };
    }
  }

  // Revalidate live repository visibility against GitHub before fetching issue body or comments;
  // cached public metadata must never authorize exposing a repository that became private.
  const repoMetaResult = await fetchPublicGitHubRepoMetadata(repoPath.normalizedFullName, fetcher, {
    bypassCache: true,
  });
  if (!repoMetaResult.ok) {
    return {
      ok: false,
      reason: repoMetaResult.reason,
      ...(repoMetaResult.reason === "not_found" ? { scope: "repository" as const } : {}),
      status: repoMetaResult.status,
      retryAfterSeconds: repoMetaResult.retryAfterSeconds,
      rateLimitResetAt: repoMetaResult.rateLimitResetAt,
    };
  }

  const issueRes = await fetchPublicJson(
    `/repos/${repoPath.encodedPath}/issues/${issueNumber}`,
    fetcher,
  );
  if (!issueRes.ok || !issueRes.data) {
    const reason = classifyPublicHttpFailure(issueRes);
    return {
      ok: false,
      reason,
      ...(reason === "not_found" ? { scope: "issue" as const } : {}),
      status: issueRes.status,
      retryAfterSeconds: issueRes.retryAfterSeconds,
      rateLimitResetAt: issueRes.rateLimitResetAt,
    };
  }

  if (
    typeof issueRes.data === "object" &&
    issueRes.data !== null &&
    "pull_request" in issueRes.data &&
    (issueRes.data as { pull_request?: unknown }).pull_request !== undefined &&
    (issueRes.data as { pull_request?: unknown }).pull_request !== null
  ) {
    return {
      ok: false,
      reason: "not_found",
      scope: "pull_request",
      status: 404,
      retryAfterSeconds: null,
      rateLimitResetAt: null,
    };
  }

  const parsedIssue = githubIssueResponseSchema.safeParse(issueRes.data);
  if (!parsedIssue.success) {
    return {
      ok: false,
      reason: "unavailable",
      status: issueRes.status,
      retryAfterSeconds: null,
      rateLimitResetAt: null,
    };
  }

  const explicitCommentCount =
    typeof issueRes.data === "object" &&
    issueRes.data !== null &&
    "comments" in issueRes.data &&
    typeof (issueRes.data as { comments?: unknown }).comments === "number"
      ? (issueRes.data as { comments: number }).comments
      : null;
  const commentCount = explicitCommentCount ?? 0;

  // Follow GitHub comment pagination so threads with >100 comments are not truncated.
  const comments: PublicGitHubComment[] = [];
  const maxCommentPages = 20;
  let commentsComplete = explicitCommentCount === 0;
  if (explicitCommentCount !== 0) {
    for (let page = 1; page <= maxCommentPages; page += 1) {
      const pagePath =
        page === 1
          ? `/repos/${repoPath.encodedPath}/issues/${issueNumber}/comments?per_page=100`
          : `/repos/${repoPath.encodedPath}/issues/${issueNumber}/comments?per_page=100&page=${page}`;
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
  }

  const result: PublicGitHubIssueWithComments = {
    repoId: repoMetaResult.repo.id,
    issue: { ...parsedIssue.data, comments: commentCount },
    comments,
    commentsComplete,
  };

  if (useSharedCache && commentsComplete) {
    setCachedEntry(detailCache, cacheKey, result);
  }

  return { ok: true, detail: result };
}

export async function fetchPublicGitHubIssueDetail(
  fullName: string,
  issueNumber: number,
  fetcher: typeof fetch = fetch,
): Promise<PublicGitHubIssueWithComments | null> {
  const result = await fetchPublicGitHubIssueDetailWithStatus(fullName, issueNumber, fetcher);
  return result.ok ? result.detail : null;
}
