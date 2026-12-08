export const missingGitHubStatusKey = "github-status:missing";

export type GitHubStatusBoardColumn = {
  id: string;
  status_key: string;
  label: string;
  position: number;
  wip_limit: null;
  github_status: string | null;
  github_status_category: string | null;
};

type GitHubStatusIssue = {
  github_status?: string | null;
  github_status_category?: string | null;
};

const categoryOrder = ["backlog", "planned", "started", "completed"];

function categoryRank(category: string | null): number {
  const rank = categoryOrder.indexOf(category?.toLowerCase() ?? "");
  return rank === -1 ? categoryOrder.length : rank;
}

/**
 * Build board columns from status values actually supplied by GitHub. Unknown and missing
 * statuses are never guessed from the issue's open/closed state or local workflow.
 */
export function buildGitHubStatusBoardColumns(issues: readonly GitHubStatusIssue[]): GitHubStatusBoardColumn[] {
  const statuses = new Map<string, { name: string; category: string | null }>();
  let hasMissingStatus = issues.length === 0;

  for (const issue of issues) {
    const name = issue.github_status?.trim();
    if (!name) {
      hasMissingStatus = true;
      continue;
    }
    const category = issue.github_status_category?.trim() || null;
    const existing = statuses.get(name);
    if (!existing || (!existing.category && category)) {
      statuses.set(name, { name, category });
    }
  }

  const orderedStatuses = [...statuses.values()].sort((a, b) => {
    const categoryDifference = categoryRank(a.category) - categoryRank(b.category);
    if (categoryDifference !== 0) return categoryDifference;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });

  const columns: GitHubStatusBoardColumn[] = orderedStatuses.map(({ name, category }, position) => ({
    id: `github-status:${name}`,
    status_key: `github-status:${name}`,
    label: name,
    position,
    wip_limit: null,
    github_status: name,
    github_status_category: category,
  }));

  if (hasMissingStatus) {
    columns.push({
      id: missingGitHubStatusKey,
      status_key: missingGitHubStatusKey,
      label: "No GitHub status",
      position: columns.length,
      wip_limit: null,
      github_status: null,
      github_status_category: null,
    });
  }

  return columns;
}

export function getGitHubStatusColumnKey(issue: GitHubStatusIssue): string {
  const status = issue.github_status?.trim();
  return status ? `github-status:${status}` : missingGitHubStatusKey;
}
