import { z } from "zod";

const apiBaseUrl = "https://api.github.com";
const githubApiVersion = "2022-11-28";

export class GitHubSyncWriteError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number | null = null,
    readonly retryable: boolean = false,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "GitHubSyncWriteError";
  }
}

export type GitHubIssueStatus = {
  id?: number;
  name: string;
  category?: string;
} | null | undefined;

export function mapGitHubIssueStatus(status: GitHubIssueStatus): {
  github_status: string | null;
  github_status_category: string | null;
} {
  const name = status?.name.trim();
  return {
    github_status: name || null,
    github_status_category: name ? status?.category?.trim() || null : null,
  };
}

export const githubIssueResponseSchema = z.object({
  id: z.number().int().positive(),
  node_id: z.string().optional(),
  number: z.number().int().positive(),
  title: z.string(),
  body: z.string().nullable().optional(),
  html_url: z.string().url(),
  state: z.enum(["open", "closed"]),
  state_reason: z.string().nullable().optional(),
  status: z
    .object({
      id: z.number().int().optional(),
      name: z.string(),
      category: z.string().optional(),
    })
    .nullable()
    .optional(),
  locked: z.boolean().optional(),
  user: z.object({ login: z.string() }).nullable().optional(),
  assignees: z.array(z.object({ login: z.string() })).optional(),
  labels: z.array(z.object({ id: z.number().optional(), name: z.string(), color: z.string().optional() })).optional(),
  milestone: z.object({
    id: z.number().int().positive(),
    number: z.number().int().positive(),
    title: z.string(),
    description: z.string().nullable().optional(),
    state: z.enum(["open", "closed"]),
    due_on: z.string().nullable().optional(),
  }).nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
  closed_at: z.string().nullable().optional(),
  pull_request: z.unknown().optional(),
}).passthrough();

export const githubCommentResponseSchema = z.object({
  id: z.number().int().positive(),
  body: z.string(),
  user: z.object({ login: z.string() }).nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
}).passthrough();

export const githubLabelResponseSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  color: z.string(),
  description: z.string().nullable().optional(),
}).passthrough();

export const githubMilestoneResponseSchema = z.object({
  id: z.number().int().positive(),
  number: z.number().int().positive(),
  title: z.string(),
  description: z.string().nullable().optional(),
  state: z.enum(["open", "closed"]),
  due_on: z.string().nullable().optional(),
  closed_at: z.string().nullable().optional(),
  open_issues: z.number().int().nonnegative().optional(),
  closed_issues: z.number().int().nonnegative().optional(),
}).passthrough();

export function classifyGitHubHttpFailure(status: number, bodyText: string, retryAfterHeader: string | null): {
  code: string;
  retryable: boolean;
  retryAfterSeconds: number | null;
} {
  const retryAfter = retryAfterHeader ? Number(retryAfterHeader) : Number.NaN;
  const retryAfterSeconds = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : null;

  if (status === 429 || (status === 403 && (/rate limit/i.test(bodyText) || retryAfterSeconds !== null))) {
    return { code: "rate_limited", retryable: true, retryAfterSeconds: retryAfterSeconds ?? 60 };
  }
  if (status === 401) {
    return { code: "unauthorized", retryable: false, retryAfterSeconds: null };
  }
  if (status === 403) {
    return { code: "forbidden", retryable: false, retryAfterSeconds: null };
  }
  if (status === 404) {
    return { code: "not_found", retryable: false, retryAfterSeconds: null };
  }
  if (status === 422) {
    return { code: "validation_failed", retryable: false, retryAfterSeconds: null };
  }
  if (status >= 500) {
    return { code: "github_server_error", retryable: true, retryAfterSeconds: 30 };
  }
  return { code: "github_http_error", retryable: false, retryAfterSeconds: null };
}

export function computeExponentialBackoffSeconds(attempts: number, explicitRetryAfter?: number | null): number {
  if (explicitRetryAfter && explicitRetryAfter > 0) {
    return Math.min(explicitRetryAfter, 3600);
  }
  const base = 15 * 2 ** Math.max(0, attempts - 1);
  return Math.min(base, 3600);
}

async function githubUserRequest<T>(
  accessToken: string,
  method: "POST" | "PATCH" | "DELETE" | "GET",
  path: string,
  body?: Record<string, unknown>,
  schema?: z.ZodType<T>,
  fetcher: typeof fetch = fetch,
  timeoutMs = 20_000,
): Promise<{ data: T | null; status: number }> {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new GitHubSyncWriteError("Invalid GitHub API path.", "invalid_path");
  }

  const effectiveTimeoutMs = Math.max(1_000, Math.min(20_000, Math.floor(timeoutMs)));
  let response: Response;
  try {
    response = await fetcher(`${apiBaseUrl}${path}`, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${accessToken}`,
        "X-GitHub-Api-Version": githubApiVersion,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(effectiveTimeoutMs),
    });
  } catch {
    throw new GitHubSyncWriteError("GitHub network request timed out or failed.", "network_error", null, true, 15);
  }

  if (response.status === 204) {
    return { data: null, status: 204 };
  }

  const text = await response.text();
  if (!response.ok) {
    const classified = classifyGitHubHttpFailure(response.status, text, response.headers.get("retry-after"));
    throw new GitHubSyncWriteError(
      `GitHub API responded with HTTP ${response.status}`,
      classified.code,
      response.status,
      classified.retryable,
      classified.retryAfterSeconds,
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = text ? JSON.parse(text) : null;
  } catch {
    throw new GitHubSyncWriteError("GitHub returned malformed JSON.", "invalid_json", response.status, false);
  }

  if (!schema) {
    return { data: parsedJson as T, status: response.status };
  }

  const validated = schema.safeParse(parsedJson);
  if (!validated.success) {
    throw new GitHubSyncWriteError("GitHub payload failed schema validation.", "invalid_schema", response.status, false);
  }

  return { data: validated.data, status: response.status };
}

export function createUserGitHubWriter(
  accessToken: string,
  fetcher: typeof fetch = fetch,
  requestTimeoutMs = 20_000,
) {
  return {
    async createIssue(
      repoFullName: string,
      input: {
        title: string;
        body: string;
        labels?: string[];
        assignees?: string[];
        milestone?: number | null;
      },
    ) {
      const payload: Record<string, unknown> = {
        title: input.title,
        body: input.body,
      };
      if (input.labels && input.labels.length > 0) payload.labels = input.labels;
      if (input.assignees && input.assignees.length > 0) payload.assignees = input.assignees;
      if (input.milestone) payload.milestone = input.milestone;

      return githubUserRequest(
        accessToken,
        "POST",
        `/repos/${repoFullName}/issues`,
        payload,
        githubIssueResponseSchema,
        fetcher,
        requestTimeoutMs,
      );
    },

    async updateIssue(
      repoFullName: string,
      issueNumber: number,
      input: {
        title?: string;
        body?: string;
        state?: "open" | "closed";
        state_reason?: "completed" | "not_planned" | "reopened" | null;
        labels?: string[];
        assignees?: string[];
        milestone?: number | null;
      },
    ) {
      const payload: Record<string, unknown> = {};
      if (input.title !== undefined) payload.title = input.title;
      if (input.body !== undefined) payload.body = input.body;
      if (input.state !== undefined) payload.state = input.state;
      if (input.state_reason !== undefined) payload.state_reason = input.state_reason;
      if (input.labels !== undefined) payload.labels = input.labels;
      if (input.assignees !== undefined) payload.assignees = input.assignees;
      if (input.milestone !== undefined) payload.milestone = input.milestone;

      return githubUserRequest(
        accessToken,
        "PATCH",
        `/repos/${repoFullName}/issues/${issueNumber}`,
        payload,
        githubIssueResponseSchema,
        fetcher,
        requestTimeoutMs,
      );
    },

    async createComment(repoFullName: string, issueNumber: number, body: string) {
      return githubUserRequest(
        accessToken,
        "POST",
        `/repos/${repoFullName}/issues/${issueNumber}/comments`,
        { body },
        githubCommentResponseSchema,
        fetcher,
        requestTimeoutMs,
      );
    },

    async updateComment(repoFullName: string, commentId: number, body: string) {
      return githubUserRequest(
        accessToken,
        "PATCH",
        `/repos/${repoFullName}/issues/comments/${commentId}`,
        { body },
        githubCommentResponseSchema,
        fetcher,
        requestTimeoutMs,
      );
    },

    async deleteComment(repoFullName: string, commentId: number) {
      return githubUserRequest(
        accessToken,
        "DELETE",
        `/repos/${repoFullName}/issues/comments/${commentId}`,
        undefined,
        undefined,
        fetcher,
        requestTimeoutMs,
      );
    },

    async createLabel(repoFullName: string, input: { name: string; color: string; description?: string }) {
      return githubUserRequest(
        accessToken,
        "POST",
        `/repos/${repoFullName}/labels`,
        {
          name: input.name,
          color: input.color.replace(/^#/, ""),
          description: input.description ?? "",
        },
        githubLabelResponseSchema,
        fetcher,
        requestTimeoutMs,
      );
    },

    async createMilestone(
      repoFullName: string,
      input: { title: string; description?: string; state?: "open" | "closed"; due_on?: string | null },
    ) {
      return githubUserRequest(
        accessToken,
        "POST",
        `/repos/${repoFullName}/milestones`,
        {
          title: input.title,
          description: input.description ?? "",
          state: input.state ?? "open",
          ...(input.due_on ? { due_on: input.due_on } : {}),
        },
        githubMilestoneResponseSchema,
        fetcher,
        requestTimeoutMs,
      );
    },

    async updateMilestone(
      repoFullName: string,
      milestoneNumber: number,
      input: { title?: string; description?: string; state?: "open" | "closed"; due_on?: string | null },
    ) {
      return githubUserRequest(
        accessToken,
        "PATCH",
        `/repos/${repoFullName}/milestones/${milestoneNumber}`,
        input,
        githubMilestoneResponseSchema,
        fetcher,
        requestTimeoutMs,
      );
    },
  };
}
