import { describe, expect, it } from "vitest";
import { getPatchOperationType, isIssueSyncJobSuperseded, stripSupersededPatchFields } from "./api-guards";
import { matchesAutomationConditions } from "./automation-engine";
import { extractMentionUsernames } from "./notifications";
import { buildRepositoryReportSummary, sanitizeCsvCell, serializeIssuesToCsv } from "./reports";
import {
  composeStructuredGitHubIssueBody,
  parseStructuredGitHubIssueBody,
  savedFilterInputSchema,
} from "./schemas";
import {
  validateCustomFieldValue,
  validateWorkflowTransition,
  wouldCreateRelationshipCycle,
  type WorkflowStatusNode,
  type WorkflowTransitionRule,
} from "./workflow-engine";

const statuses: WorkflowStatusNode[] = [
  { id: "s1", key: "open", label: "Open", category: "open", github_state: "open", color: "#2563eb", position: 0, is_initial: true, is_terminal: false },
  { id: "s2", key: "in_progress", label: "In Progress", category: "in_progress", github_state: "open", color: "#d97706", position: 1, is_initial: false, is_terminal: false },
  { id: "s3", key: "resolved", label: "Resolved", category: "resolved", github_state: "closed", color: "#059669", position: 2, is_initial: false, is_terminal: true },
];

const transitions: WorkflowTransitionRule[] = [
  { id: "t1", from_status_id: "s1", to_status_id: "s2", name: "Start", requires_resolution: false, requires_comment: false, allowed_roles: ["lead", "maintainer", "contributor"] },
  { id: "t2", from_status_id: "s2", to_status_id: "s3", name: "Resolve", requires_resolution: true, requires_comment: false, allowed_roles: ["lead", "maintainer"] },
];

describe("issue tracker workflow & validation domain", () => {
  it("enforces role permissions and required resolution during workflow transitions", () => {
    const startOk = validateWorkflowTransition({
      statuses,
      transitions,
      fromStatusKey: "open",
      toStatusKey: "in_progress",
      actorRoles: ["contributor"],
    });
    expect(startOk.ok).toBe(true);

    const resolveForbidden = validateWorkflowTransition({
      statuses,
      transitions,
      fromStatusKey: "in_progress",
      toStatusKey: "resolved",
      actorRoles: ["contributor"],
      resolution: "fixed",
    });
    expect(resolveForbidden).toMatchObject({ ok: false, code: "TRANSITION_ROLE_FORBIDDEN" });

    const missingResolution = validateWorkflowTransition({
      statuses,
      transitions,
      fromStatusKey: "in_progress",
      toStatusKey: "resolved",
      actorRoles: ["maintainer"],
    });
    expect(missingResolution).toMatchObject({ ok: false, code: "RESOLUTION_REQUIRED" });

    const resolveOk = validateWorkflowTransition({
      statuses,
      transitions,
      fromStatusKey: "in_progress",
      toStatusKey: "resolved",
      actorRoles: ["maintainer"],
      resolution: "fixed",
    });
    expect(resolveOk).toMatchObject({ ok: true, githubState: "closed", stateReason: "completed" });
  });

  it("detects transitive cycles for directed acyclic issue relationships", () => {
    const edges = [
      { source_issue_id: "A", target_issue_id: "B", relationship_type: "blocks" as const },
      { source_issue_id: "B", target_issue_id: "C", relationship_type: "blocks" as const },
    ];
    expect(wouldCreateRelationshipCycle(edges, "C", "A", "blocks")).toBe(true);
    expect(wouldCreateRelationshipCycle(edges, "A", "D", "blocks")).toBe(false);
    expect(wouldCreateRelationshipCycle(edges, "C", "A", "relates_to")).toBe(false);
  });

  it("validates repository custom field types cleanly", () => {
    expect(
      validateCustomFieldValue(
        { field_key: "env_url", label: "Env URL", field_type: "url", options: [], is_required: true },
        "javascript:alert(1)",
      ).ok,
    ).toBe(false);

    expect(
      validateCustomFieldValue(
        { field_key: "target_env", label: "Target Env", field_type: "select", options: ["staging", "prod"], is_required: true },
        "staging",
      ),
    ).toEqual({ ok: true, normalized: "staging" });
  });

  it("matches automation conditions and extracts @mentions outside code blocks", () => {
    expect(
      matchesAutomationConditions(
        { issue_type: "bug", severity: "critical" },
        { issue_type: "bug", severity: "critical", priority: "P0", status_key: "open" },
      ),
    ).toBe(true);

    const mentions = extractMentionUsernames(
      "Hi @alice, please ignore `@bob` and ```@charlie``` but ping @david_oss.",
    );
    expect(mentions).toEqual(["alice", "david_oss"]);
  });

  it("sanitizes CSV cells against spreadsheet formula injection and summarizes reports", () => {
    expect(sanitizeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(sanitizeCsvCell('+1-555, "test"')).toBe('"\'+1-555, ""test"""');

    const now = Date.now();
    const oldDate = new Date(now - 20 * 86_400_000).toISOString();
    const recentDate = new Date(now - 2 * 86_400_000).toISOString();
    const mockIssues = [
      {
        id: "1",
        project_id: "p",
        repository_id: "r",
        issue_number: 10,
        github_issue_id: 100,
        github_html_url: "https://github.com/org/repo/issues/10",
        title: "Stale bug",
        body: "",
        issue_type: "bug",
        status_id: null,
        status_key: "open",
        github_state: "open" as const,
        severity: "high",
        priority: "P1",
        resolution: null,
        component_id: null,
        affected_version_id: null,
        target_version_id: null,
        milestone_id: "m1",
        parent_issue_id: null,
        epic_issue_id: null,
        reporter_user_id: null,
        reporter_github_login: "alice",
        assignee_user_id: null,
        assignee_github_logins: [],
        story_points: 3,
        due_date: null,
        is_locked: false,
        is_confidential: false,
        sync_state: "synced",
        sync_error: null,
        created_at: oldDate,
        updated_at: oldDate,
        closed_at: null,
        labels: [],
      },
      {
        id: "2",
        project_id: "p",
        repository_id: "r",
        issue_number: 11,
        github_issue_id: 101,
        github_html_url: "https://github.com/org/repo/issues/11",
        title: "=Formula Title",
        body: "",
        issue_type: "task",
        status_id: null,
        status_key: "resolved",
        github_state: "closed" as const,
        severity: "low",
        priority: "P2",
        resolution: "fixed",
        component_id: null,
        affected_version_id: null,
        target_version_id: null,
        milestone_id: "m1",
        parent_issue_id: null,
        epic_issue_id: null,
        reporter_user_id: null,
        reporter_github_login: "bob",
        assignee_user_id: "u1",
        assignee_github_logins: ["bob"],
        story_points: 2,
        due_date: null,
        is_locked: false,
        is_confidential: false,
        sync_state: "synced",
        sync_error: null,
        created_at: oldDate,
        updated_at: recentDate,
        closed_at: recentDate,
        labels: [],
      },
    ];

    const report = buildRepositoryReportSummary(
      mockIssues,
      [{ id: "m1", title: "v1.0", state: "open", due_on: null }],
      now,
    );
    expect(report.totals.open).toBe(1);
    expect(report.totals.closed).toBe(1);
    expect(report.totals.staleOver14Days).toBe(1);
    expect(report.milestoneProgress[0]?.completionPercent).toBe(50);

    const csv = serializeIssuesToCsv(mockIssues);
    expect(csv).toContain("'=Formula Title");

    const markdown = composeStructuredGitHubIssueBody({
      body: "Crash on login",
      issueType: "bug",
      severity: "high",
      priority: "P1",
      environment: "Node 22",
      reproductionSteps: "1. Submit form",
    });
    expect(markdown).toContain("### Steps to Reproduce");
    expect(markdown).toContain("<!-- oss-club-meta: type=bug severity=high priority=P1 -->");
  });

  it("preserves user text appended after OSS sections markers during round-trip parsing", () => {
    const composed = composeStructuredGitHubIssueBody({
      body: "Initial summary",
      issueType: "bug",
      severity: "high",
      priority: "P1",
      environment: "Linux",
      reproductionSteps: "Run pnpm dev",
    });
    const editedOnGitHub = `${composed}\n\nAdditional context added directly on GitHub.`;
    const parsed = parseStructuredGitHubIssueBody(editedOnGitHub);

    expect(parsed.body).toContain("Initial summary");
    expect(parsed.body).toContain("Additional context added directly on GitHub.");
    expect(parsed.body).not.toContain("<!-- oss-club-meta:");
    expect(parsed.environment).toBe("Linux");
    expect(parsed.reproductionSteps).toBe("Run pnpm dev");
    expect(parsed.hasManagedSections).toBe(true);

    // Removing a generated section in a managed body reports null with hasManagedSections = true
    const removedSections = parseStructuredGitHubIssueBody(
      "Updated summary\n\n<!-- oss-club-meta: type=bug severity=high priority=P1 -->",
    );
    expect(removedSections.hasManagedSections).toBe(true);
    expect(removedSections.environment).toBeNull();
    expect(removedSections.reproductionSteps).toBeNull();

    // Plain unmanaged GitHub body reports hasManagedSections = false
    const plain = parseStructuredGitHubIssueBody("Plain issue written directly on GitHub");
    expect(plain.hasManagedSections).toBe(false);
  });

  it("strips superseded fields from partially overlapping queued sync jobs", () => {
    expect(getPatchOperationType({ title: "New title" })).toBe("issue.update");
    expect(getPatchOperationType({ state: "closed", state_reason: "completed" })).toBe("issue.transition");

    expect(
      isIssueSyncJobSuperseded(
        { title: "Old title", labels: ["bug"] },
        new Set(["title"]),
      ),
    ).toBe(false);

    const trimmed = stripSupersededPatchFields(
      { issueNumber: 42, title: "Old title", body: "Old body", assignees: ["alice"] },
      new Set(["title", "body"]),
    );
    expect(trimmed).toEqual({
      changed: true,
      remainingFieldCount: 1,
      remainingPayload: { issueNumber: 42, assignees: ["alice"] },
    });

    const fullySuperseded = stripSupersededPatchFields(
      { issueNumber: 42, title: "Old title", body: "Old body" },
      new Set(["title", "body", "labels"]),
    );
    expect(fullySuperseded.changed).toBe(true);
    expect(fullySuperseded.remainingFieldCount).toBe(0);
  });

  it("validates multi_select custom fields with string arrays", () => {
    const def = {
      field_key: "platforms",
      label: "Platforms",
      field_type: "multi_select" as const,
      options: ["web", "ios", "android"],
      is_required: true,
    };

    expect(validateCustomFieldValue(def, ["web", "ios"])).toEqual({
      ok: true,
      normalized: ["web", "ios"],
    });
    expect(validateCustomFieldValue(def, "web").ok).toBe(false);
    expect(validateCustomFieldValue(def, ["web", "desktop"]).ok).toBe(false);
  });

  it("accepts comments as a saved query sort field", () => {
    const parsed = savedFilterInputSchema.safeParse({
      name: "Most discussed",
      visibility: "private",
      filter_spec: { status: "open_state" },
      sort_spec: { field: "comments", direction: "desc" },
    });
    expect(parsed.success).toBe(true);
  });
});
