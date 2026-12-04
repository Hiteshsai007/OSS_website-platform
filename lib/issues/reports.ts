import type { SupabaseClient } from "@supabase/supabase-js";
import type { IssueSummaryRow } from "@/lib/issues/repository-service";

export type RepositoryReportSummary = {
  totals: {
    total: number;
    open: number;
    closed: number;
    unassigned: number;
    staleOver14Days: number;
    syncIssuesCount: number;
    avgResolutionHours: number | null;
  };
  byStatus: Array<{ key: string; count: number }>;
  byType: Array<{ key: string; count: number }>;
  byPriority: Array<{ key: string; count: number }>;
  bySeverity: Array<{ key: string; count: number }>;
  byAgingBucket: Array<{ bucket: string; count: number }>;
  topContributors: Array<{ actor: string; count: number }>;
  milestoneProgress: Array<{
    id: string;
    title: string;
    state: string;
    dueOn: string | null;
    openCount: number;
    closedCount: number;
    completionPercent: number;
  }>;
  syncHealth: {
    synced: number;
    pending: number;
    failed: number;
    conflict: number;
    localOnly: number;
  };
};

export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replaceAll('"', '""')}"`;
  }
  return formulaSafe;
}

export function serializeIssuesToCsv(issues: IssueSummaryRow[]): string {
  const headers = [
    "Issue Number",
    "Title",
    "Type",
    "Status",
    "GitHub State",
    "Priority",
    "Severity",
    "Resolution",
    "Reporter",
    "Assignees",
    "Labels",
    "Story Points",
    "Due Date",
    "Sync State",
    "Created At",
    "Updated At",
    "Closed At",
    "GitHub URL",
  ];

  const lines = [headers.map(sanitizeCsvCell).join(",")];
  for (const issue of issues) {
    lines.push(
      [
        `#${issue.issue_number}`,
        issue.title,
        issue.issue_type,
        issue.status_key,
        issue.github_state,
        issue.priority,
        issue.severity,
        issue.resolution ?? "",
        issue.reporter_github_login ?? issue.reporter_user_id ?? "",
        issue.assignee_github_logins.join("; "),
        issue.labels.map((l) => l.name).join("; "),
        issue.story_points ?? "",
        issue.due_date ?? "",
        issue.sync_state,
        issue.created_at,
        issue.updated_at,
        issue.closed_at ?? "",
        issue.github_html_url ?? "",
      ]
        .map(sanitizeCsvCell)
        .join(","),
    );
  }

  return `${lines.join("\r\n")}\r\n`;
}

export function buildRepositoryReportSummary(
  issues: IssueSummaryRow[],
  milestones: Array<{ id: string; title: string; state: string; due_on: string | null }>,
  nowMs = Date.now(),
): RepositoryReportSummary {
  const statusCounts = new Map<string, number>();
  const typeCounts = new Map<string, number>();
  const priorityCounts = new Map<string, number>();
  const severityCounts = new Map<string, number>();
  const contributorCounts = new Map<string, number>();
  const aging = { lt7d: 0, d7to30: 0, gt30d: 0 };

  let open = 0;
  let closed = 0;
  let unassigned = 0;
  let staleOver14Days = 0;
  let resolutionHoursSum = 0;
  let resolutionCount = 0;

  const syncHealth = {
    synced: 0,
    pending: 0,
    failed: 0,
    conflict: 0,
    localOnly: 0,
  };

  for (const issue of issues) {
    if (issue.github_state === "open") {
      open += 1;
      if (!issue.assignee_user_id && issue.assignee_github_logins.length === 0) {
        unassigned += 1;
      }
      const updatedAgeDays = (nowMs - Date.parse(issue.updated_at)) / 86_400_000;
      if (Number.isFinite(updatedAgeDays) && updatedAgeDays > 14) {
        staleOver14Days += 1;
      }
      const createdAgeDays = (nowMs - Date.parse(issue.created_at)) / 86_400_000;
      if (Number.isFinite(createdAgeDays)) {
        if (createdAgeDays < 7) aging.lt7d += 1;
        else if (createdAgeDays <= 30) aging.d7to30 += 1;
        else aging.gt30d += 1;
      }
    } else {
      closed += 1;
      if (issue.closed_at) {
        const hrs = (Date.parse(issue.closed_at) - Date.parse(issue.created_at)) / 3_600_000;
        if (Number.isFinite(hrs) && hrs >= 0) {
          resolutionHoursSum += hrs;
          resolutionCount += 1;
        }
      }
    }

    statusCounts.set(issue.status_key, (statusCounts.get(issue.status_key) ?? 0) + 1);
    typeCounts.set(issue.issue_type, (typeCounts.get(issue.issue_type) ?? 0) + 1);
    priorityCounts.set(issue.priority, (priorityCounts.get(issue.priority) ?? 0) + 1);
    severityCounts.set(issue.severity, (severityCounts.get(issue.severity) ?? 0) + 1);

    const reporter = issue.reporter_github_login || "platform-member";
    contributorCounts.set(reporter, (contributorCounts.get(reporter) ?? 0) + 1);

    if (issue.sync_state === "synced") syncHealth.synced += 1;
    else if (issue.sync_state === "pending_create" || issue.sync_state === "pending_update") syncHealth.pending += 1;
    else if (issue.sync_state === "sync_failed") syncHealth.failed += 1;
    else if (issue.sync_state === "conflict") syncHealth.conflict += 1;
    else syncHealth.localOnly += 1;
  }

  const toSortedArray = (map: Map<string, number>) =>
    [...map.entries()]
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count);

  const milestoneProgress = milestones.map((milestone) => {
    const scoped = issues.filter((issue) => issue.milestone_id === milestone.id);
    const openCount = scoped.filter((issue) => issue.github_state === "open").length;
    const closedCount = scoped.filter((issue) => issue.github_state === "closed").length;
    const total = openCount + closedCount;
    return {
      id: milestone.id,
      title: milestone.title,
      state: milestone.state,
      dueOn: milestone.due_on,
      openCount,
      closedCount,
      completionPercent: total > 0 ? Math.round((closedCount / total) * 100) : 0,
    };
  });

  return {
    totals: {
      total: issues.length,
      open,
      closed,
      unassigned,
      staleOver14Days,
      syncIssuesCount: syncHealth.failed + syncHealth.conflict,
      avgResolutionHours: resolutionCount > 0 ? Math.round(resolutionHoursSum / resolutionCount) : null,
    },
    byStatus: toSortedArray(statusCounts),
    byType: toSortedArray(typeCounts),
    byPriority: toSortedArray(priorityCounts),
    bySeverity: toSortedArray(severityCounts),
    byAgingBucket: [
      { bucket: "< 7 days", count: aging.lt7d },
      { bucket: "7–30 days", count: aging.d7to30 },
      { bucket: "> 30 days", count: aging.gt30d },
    ],
    topContributors: [...contributorCounts.entries()]
      .map(([actor, count]) => ({ actor, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    milestoneProgress,
    syncHealth,
  };
}

export async function getRepositoryReportData(
  supabase: SupabaseClient | null,
  repositoryId: string,
): Promise<{ issues: IssueSummaryRow[]; report: RepositoryReportSummary }> {
  if (!supabase) {
    return { issues: [], report: buildRepositoryReportSummary([], []) };
  }

  const columns =
    "id, project_id, repository_id, issue_number, github_issue_id, github_html_url, title, body, issue_type, status_id, status_key, github_state, severity, priority, resolution, component_id, affected_version_id, target_version_id, milestone_id, parent_issue_id, epic_issue_id, reporter_user_id, reporter_github_login, assignee_user_id, assignee_github_logins, story_points, due_date, is_locked, is_confidential, sync_state, sync_error, github_created_at, github_updated_at, created_at, updated_at, closed_at";

  const [{ data: milestones }] = await Promise.all([
    supabase
      .from("repository_milestones")
      .select("id, title, state, due_on")
      .eq("repository_id", repositoryId)
      .order("due_on", { ascending: true }),
  ]);

  // Paginate across all issues for the repository so large backlogs are never truncated at 1,000.
  const allRawIssues: Array<
    Omit<IssueSummaryRow, "labels"> & {
      github_created_at?: string | null;
      github_updated_at?: string | null;
    }
  > = [];
  const batchSize = 1000;
  for (let offset = 0; ; offset += batchSize) {
    const { data: batch } = await supabase
      .from("issues")
      .select(columns)
      .eq("repository_id", repositoryId)
      .eq("is_archived", false)
      .order("updated_at", { ascending: false })
      .range(offset, offset + batchSize - 1);
    const rows = (batch ?? []) as typeof allRawIssues;
    allRawIssues.push(...rows);
    if (rows.length < batchSize) break;
  }

  // Load label associations in chunks and paginate within each chunk to avoid the 1,000-row PostgREST cap.
  const labelsByIssueId = new Map<string, Array<{ id: string; name: string; color: string }>>();
  const issueIds = allRawIssues.map((row) => row.id);
  const labelChunkSize = 200;
  const linkBatchSize = 1000;
  for (let i = 0; i < issueIds.length; i += labelChunkSize) {
    const chunk = issueIds.slice(i, i + labelChunkSize);
    for (let offset = 0; ; offset += linkBatchSize) {
      const { data: labelLinks } = await supabase
        .from("issue_label_links")
        .select("issue_id, label_id, label:issue_labels(id, name, color)")
        .in("issue_id", chunk)
        .order("issue_id", { ascending: true })
        .order("label_id", { ascending: true })
        .range(offset, offset + linkBatchSize - 1);

      const links = labelLinks ?? [];
      for (const link of links) {
        const labelData = Array.isArray(link.label) ? link.label[0] : link.label;
        if (!labelData) continue;
        const list = labelsByIssueId.get(link.issue_id) ?? [];
        list.push(labelData as { id: string; name: string; color: string });
        labelsByIssueId.set(link.issue_id, list);
      }
      if (links.length < linkBatchSize) break;
    }
  }

  const issues: IssueSummaryRow[] = allRawIssues.map((row) => {
    const { github_created_at, github_updated_at, ...rest } = row;
    return {
      ...rest,
      created_at: github_created_at ?? row.created_at,
      updated_at: github_updated_at ?? row.updated_at,
      labels: labelsByIssueId.get(row.id) ?? [],
    };
  });

  return {
    issues,
    report: buildRepositoryReportSummary(issues, milestones ?? []),
  };
}
