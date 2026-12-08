import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { runRepositoryAutomations } from "@/lib/issues/automation-engine";
import {
  classifyGitHubHttpFailure,
  computeExponentialBackoffSeconds,
  mapGitHubIssueStatus,
} from "./issue-sync-client";
import {
  confirmGitHubRepositoryCurrentlyPublic,
  ingestRepositoryIssueWebhook,
  parseReconciliationCursor,
  processPendingGitHubSyncJobs,
  resolveInboundConflict,
  resolveWorkflowStatusForGitHubState,
  shouldReconcileGitHubStatusFromStaleIssue,
} from "./sync-processor";
import { buildGitHubAppUserAuthorizeUrl } from "./user-app-auth";

describe("GitHub issue sync reliability & conflict rules", () => {
  it("preserves GitHub issue Status values and never infers a status from issue state", () => {
    expect(mapGitHubIssueStatus({ id: 3, name: "Todo", category: "planned" })).toEqual({
      github_status: "Todo",
      github_status_category: "planned",
    });
    expect(mapGitHubIssueStatus(null)).toEqual({
      github_status: null,
      github_status_category: null,
    });
  });

  it("does not apply stale webhook status, but allows a fresh reconciliation to refresh it", () => {
    const incoming = {
      hasStatusField: true,
      checkedAt: "2026-12-08T14:00:00Z",
      currentStatus: "In review",
      currentCategory: "started",
      incomingStatus: "Todo",
      incomingCategory: "planned",
    };

    expect(
      shouldReconcileGitHubStatusFromStaleIssue({ ...incoming, source: "webhook" }),
    ).toBe(false);
    expect(
      shouldReconcileGitHubStatusFromStaleIssue({ ...incoming, source: "reconciliation" }),
    ).toBe(true);
    expect(
      shouldReconcileGitHubStatusFromStaleIssue({
        ...incoming,
        source: "reconciliation",
        currentStatus: "Todo",
        currentCategory: "planned",
      }),
    ).toBe(false);
    expect(
      shouldReconcileGitHubStatusFromStaleIssue({ ...incoming, source: "reconciliation", hasStatusField: false }),
    ).toBe(false);
  });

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

  it("confirms repository public visibility only when GitHub returns matching numeric id and private=false", async () => {
    const okPublicFetch = vi.fn(async () =>
      new Response(JSON.stringify({ id: 12345, private: false }), { status: 200 }),
    );
    expect(await confirmGitHubRepositoryCurrentlyPublic("org/repo", 12345, okPublicFetch)).toBe(true);

    // Mismatched repository ID (renamed/recreated repo squatting the same full_name) must fail closed
    const mismatchedIdFetch = vi.fn(async () =>
      new Response(JSON.stringify({ id: 99999, private: false }), { status: 200 }),
    );
    expect(await confirmGitHubRepositoryCurrentlyPublic("org/repo", 12345, mismatchedIdFetch)).toBe(false);

    // Private repo returns 404 to unauthenticated public check
    const private404Fetch = vi.fn(async () => new Response("Not Found", { status: 404 }));
    expect(await confirmGitHubRepositoryCurrentlyPublic("org/repo", 12345, private404Fetch)).toBe(false);

    // Explicit private=true fails closed
    const explicitPrivateFetch = vi.fn(async () =>
      new Response(JSON.stringify({ id: 12345, private: true }), { status: 200 }),
    );
    expect(await confirmGitHubRepositoryCurrentlyPublic("org/repo", 12345, explicitPrivateFetch)).toBe(false);
  });

  it("refuses to downgrade is_private from true to false on a replayed webhook unless GitHub confirms public", async () => {
    const updatedRepoPayloads: Array<Record<string, unknown>> = [];
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }));

    try {
      const mockSupabase = {
        from(table: string) {
          if (table === "project_repositories") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: "repo-1",
                        project_id: "proj-1",
                        full_name: "org/secret-repo",
                        sync_enabled: true,
                        is_private: true,
                        is_archived: false,
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
              update: (payload: Record<string, unknown>) => {
                updatedRepoPayloads.push(payload);
                return {
                  eq: async () => ({ error: null }),
                };
              },
            };
          }
          return {
            update: () => ({
              eq: async () => ({ error: null }),
            }),
          };
        },
      } as unknown as SupabaseClient;

      await ingestRepositoryIssueWebhook(mockSupabase, {
        deliveryId: "deliv-replay-1",
        eventName: "repository",
        isReplay: true,
        payload: {
          action: "edited",
          repository: {
            id: 777,
            full_name: "org/secret-repo",
            private: false,
            archived: false,
          },
        },
      });

      expect(updatedRepoPayloads.length).toBeGreaterThan(0);
      for (const payload of updatedRepoPayloads) {
        expect(payload.is_private).not.toBe(false);
      }
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("resolves automation sync actor via github_user_authorizations and skips cross-repo labels", async () => {
    const queriedTables: string[] = [];
    const insertedSyncJobs: Array<Record<string, unknown>> = [];
    const upsertedLabelLinks: Array<Record<string, unknown>> = [];

    const mockSupabase = {
      from(table: string) {
        queriedTables.push(table);
        if (table === "issue_automation_rules") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    order: async () => ({
                      data: [
                        {
                          id: "rule-1",
                          name: "Auto triage",
                          conditions: { issue_type: "bug" },
                          actions: [
                            { type: "add_label", label_id: "foreign-label-id" },
                            { type: "assign_user", user_id: "unauth-assignee" },
                          ],
                          stop_processing: false,
                        },
                      ],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "project_repositories") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { sync_enabled: true },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "issue_labels") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "issue_label_links") {
          return {
            upsert: async (row: Record<string, unknown>) => {
              upsertedLabelLinks.push(row);
              return { error: null };
            },
          };
        }
        if (table === "issues") {
          return {
            update: () => ({
              eq: async () => ({ error: null }),
            }),
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    project_id: "proj-1",
                    github_issue_id: 5001,
                    is_confidential: false,
                    sync_state: "synced",
                    reporter_user_id: "reporter-1",
                    assignee_user_id: "unauth-assignee",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "github_accounts") {
          return {
            select: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: async () => ({ data: { username: "dev-assignee" }, error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { github_handle: "dev-assignee" }, error: null }),
              }),
            }),
          };
        }
        if (table === "project_members") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  in: async () => ({
                    data: [{ user_id: "maintainer-authorized" }],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "github_user_authorizations") {
          return {
            select: () => ({
              in: () => ({
                eq: () => ({
                  is: async () => ({
                    data: [{ user_id: "maintainer-authorized" }],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "github_sync_jobs") {
          return {
            insert: async (row: Record<string, unknown>) => {
              insertedSyncJobs.push(row);
              return { error: null };
            },
          };
        }
        return {
          insert: async () => ({ error: null }),
        };
      },
    } as unknown as SupabaseClient;

    await runRepositoryAutomations(mockSupabase, {
      repositoryId: "repo-1",
      issueId: "issue-1",
      triggerEvent: "issue_created",
      correlationId: "corr-test-1",
      issueSnapshot: {
        issue_type: "bug",
        priority: "high",
        severity: "major",
        status_key: "triage",
      },
    });

    expect(queriedTables).toContain("github_user_authorizations");
    expect(queriedTables).not.toContain("github_app_user_tokens");
    // Foreign label not belonging to repositoryId must not be linked
    expect(upsertedLabelLinks).toHaveLength(0);
    // Outbound sync job falls back to authorized maintainer when assignee/reporter have no active GitHub authorization
    expect(insertedSyncJobs).toHaveLength(1);
    expect(insertedSyncJobs[0]?.actor_user_id).toBe("maintainer-authorized");
  });

  it("stops claiming queued sync jobs when remaining cron deadline is within the safety margin", async () => {
    const selectJobsCalled = vi.fn();
    const mockSupabase = {
      from(table: string) {
        if (table === "github_sync_jobs") {
          return {
            update: () => ({
              eq: () => ({
                lt: async () => ({ error: null }),
              }),
            }),
            select: () => {
              selectJobsCalled();
              return {
                in: () => ({
                  lte: () => ({
                    order: () => ({
                      limit: async () => ({ data: [{ id: "job-1" }], error: null }),
                    }),
                  }),
                }),
              };
            },
          };
        }
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
        };
      },
    } as unknown as SupabaseClient;

    // Only 10s left before deadline (< 30s claim cutoff): must skip claiming work completely
    const summary = await processPendingGitHubSyncJobs(mockSupabase, 30, {
      deadlineMs: Date.now() + 10_000,
    });
    expect(summary).toEqual({ processed: 0, succeeded: 0, failed: 0 });
    expect(selectJobsCalled).not.toHaveBeenCalled();
  });
});
