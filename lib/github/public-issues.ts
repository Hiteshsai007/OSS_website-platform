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

export type PublicGitHubLabel = z.infer<typeof githubLabelResponseSchema>;
export type PublicGitHubMilestone = z.infer<typeof githubMilestoneResponseSchema>;
export type PublicGitHubComment = z.infer<typeof githubCommentResponseSchema>;

export type PublicGitHubRepoSnapshot = {
  repo: z.infer<typeof publicRepoSchema> | null;
  issues: PublicGitHubIssueItem[];
  labels: PublicGitHubLabel[];
  milestones: PublicGitHubMilestone[];
  fetchedAt: string;
  rateLimited: boolean;
};

export type PublicGitHubIssueWithComments = {
  issue: PublicGitHubIssueItem;
  comments: PublicGitHubComment[];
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
      repo: null,
      issues: [],
      labels: [],
      milestones: [],
      fetchedAt: new Date().toISOString(),
      rateLimited: repoRateLimited,
    };
  }

  const [labelsRes, milestonesRes, page1Res, page2Res] = await Promise.all([
    fetchPublicJson(`/repos/${fullName}/labels?per_page=100`, fetcher),
    fetchPublicJson(`/repos/${fullName}/milestones?state=all&per_page=50`, fetcher),
    fetchPublicJson(`/repos/${fullName}/issues?state=all&per_page=100&page=1&sort=updated&direction=desc`, fetcher),
    fetchPublicJson(`/repos/${fullName}/issues?state=all&per_page=100&page=2&sort=updated&direction=desc`, fetcher),
  ]);

  const rateLimited =
    repoRateLimited ||
    page1Res.status === 403 ||
    page1Res.status === 429;

  const rawIssues = [
    ...(Array.isArray(page1Res.data) ? page1Res.data : []),
    ...(Array.isArray(page2Res.data) ? page2Res.data : []),
  ];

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
    repo: repoParsed.data,
    issues,
    labels,
    milestones,
    fetchedAt: new Date().toISOString(),
    rateLimited,
  };

  if (!rateLimited && page1Res.ok) {
    listCache.set(cacheKey, {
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

  const [issueRes, commentsRes] = await Promise.all([
    fetchPublicJson(`/repos/${fullName}/issues/${issueNumber}`, fetcher),
    fetchPublicJson(`/repos/${fullName}/issues/${issueNumber}/comments?per_page=100`, fetcher),
  ]);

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

  const comments = (Array.isArray(commentsRes.data) ? commentsRes.data : [])
    .map((c) => githubCommentResponseSchema.safeParse(c))
    .filter((r) => r.success)
    .map((r) => r.data);

  const result: PublicGitHubIssueWithComments = {
    issue: { ...parsedIssue.data, comments: commentCount },
    comments,
  };

  detailCache.set(cacheKey, {
    value: result,
    expiresAt: Date.now() + cacheTtlMs,
  });

  return result;
}
