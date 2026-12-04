import { describe, expect, it } from "vitest";
import { classifyGitHubHttpFailure, computeExponentialBackoffSeconds } from "./issue-sync-client";
import {
  parseReconciliationCursor,
  resolveInboundConflict,
  resolveWorkflowStatusForGitHubState,
} from "./sync-processor";
import { buildGitHubAppUserAuthorizeUrl } from "./user-app-auth";

describe("GitHub issue sync reliability & conflict rules", () => {
  it("classifies transient vs permanent GitHub API failures", () => {
    expect(classifyGitHubHttpFailure(429, "rate limit", "45")).toEqual({
      code: "rate_limited",
      retryable: true,
      retryAfterSeconds: 45,
    });
    expect(classifyGitHubHttpFailure(503, "unavailable", null).retryable).toBe(true);
    expect(classifyGitHubHttpFailure(401, "bad credentials", null).retryable).toBe(false);
    expect(classifyGitHubHttpFailure(422, "validation failed", null).retryable).toBe(false);
    expect(computeExponentialBackoffSeconds(3)).toBe(60);
  });

  it("handles timestamp conflict resolution between GitHub webhooks and local unsynced edits", () => {
    expect(
      resolveInboundConflict({
        localSyncState: "synced",
        localUpdatedAt: "2026-12-01T10:00:00Z",
        localGithubUpdatedAt: "2026-12-01T10:00:00Z",
        inboundUpdatedAt: "2026-12-01T09:00:00Z",
      }),
    ).toBe("skip_stale");

    expect(
      resolveInboundConflict({
        localSyncState: "pending_update",
        localUpdatedAt: "2026-12-01T12:00:00Z",
        localGithubUpdatedAt: "2026-12-01T10:00:00Z",
        inboundUpdatedAt: "2026-12-01T11:00:00Z",
      }),
    ).toBe("mark_conflict");

    expect(
      resolveInboundConflict({
        localSyncState: "synced",
        localUpdatedAt: "2026-12-01T10:00:00Z",
        localGithubUpdatedAt: "2026-12-01T10:00:00Z",
        inboundUpdatedAt: "2026-12-01T11:00:00Z",
      }),
    ).toBe("apply_inbound");
  });

  it("builds separate GitHub App user authorization URL", () => {
    const url = buildGitHubAppUserAuthorizeUrl({
      clientId: "Iv1.123456",
      redirectUri: "https://ossclub.example/api/github/app/callback",
      state: "signed.state",
    });
    expect(url).toContain("https://github.com/login/oauth/authorize");
    expect(url).toContain("client_id=Iv1.123456");
    expect(url).toContain("%2Fapi%2Fgithub%2Fapp%2Fcallback");
  });

  it("preserves nextItemIndex, pullStartedAt, forceFull, and pending comment backfills in reconciliation cursors", () => {
    const serialized = JSON.stringify({
      nextPage: 4,
      nextItemIndex: 37,
      pullStartedAt: "2026-12-01T00:00:00Z",
      forceFull: true,
      pendingCommentBackfills: [{ issueId: "iss-1", issueNumber: 42 }],
    });
    expect(parseReconciliationCursor(serialized, "2026-12-04T00:00:00Z", false)).toEqual({
      nextPage: 4,
      nextItemIndex: 37,
      pullStartedAt: "2026-12-01T00:00:00Z",
      forceFull: true,
      pendingCommentBackfills: [{ issueId: "iss-1", issueNumber: 42 }],
    });

    // Legacy numeric cursor string still parses cleanly
    expect(parseReconciliationCursor("3", "2026-12-04T00:00:00Z", false)).toEqual({
      nextPage: 3,
      nextItemIndex: 0,
      pullStartedAt: "2026-12-04T00:00:00Z",
      forceFull: false,
      pendingCommentBackfills: [],
    });
  });

  it("preserves custom closed/open workflow statuses when GitHub state matches and falls back to configured statuses", () => {
    const customWorkflow = [
      { id: "st-backlog", key: "backlog", github_state: "open" as const, is_initial: true, is_terminal: false, position: 0 },
      { id: "st-qa", key: "qa_done", github_state: "closed" as const, is_initial: false, is_terminal: true, position: 1 },
      { id: "st-shipped", key: "shipped", github_state: "closed" as const, is_initial: false, is_terminal: true, position: 2 },
    ];

    // Custom closed status `qa_done` is preserved on returning closed webhook
    expect(
      resolveWorkflowStatusForGitHubState({
        existingStatusId: "st-qa",
        existingStatusKey: "qa_done",
        githubState: "closed",
        stateReason: "completed",
        workflowStatuses: customWorkflow,
      }),
    ).toEqual({ statusId: "st-qa", statusKey: "qa_done" });

    // Closing an open issue when default resolved/closed keys were removed selects configured closed status (non-null statusId)
    expect(
      resolveWorkflowStatusForGitHubState({
        existingStatusId: "st-backlog",
        existingStatusKey: "backlog",
        githubState: "closed",
        stateReason: "completed",
        workflowStatuses: customWorkflow,
      }),
    ).toEqual({ statusId: "st-qa", statusKey: "qa_done" });

    // Reopening a closed issue selects the configured initial open status
    expect(
      resolveWorkflowStatusForGitHubState({
        existingStatusId: "st-qa",
        existingStatusKey: "qa_done",
        githubState: "open",
        stateReason: "reopened",
        workflowStatuses: customWorkflow,
      }),
    ).toEqual({ statusId: "st-backlog", statusKey: "backlog" });
  });
});
