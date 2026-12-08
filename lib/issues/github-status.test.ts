import { describe, expect, it } from "vitest";
import { buildGitHubStatusBoardColumns, getGitHubStatusColumnKey, missingGitHubStatusKey } from "./github-status";

describe("GitHub issue status board columns", () => {
  it("uses actual GitHub status names and category order without mapping them to local workflow names", () => {
    const columns = buildGitHubStatusBoardColumns([
      { github_status: "In review", github_status_category: "started" },
      { github_status: "Todo", github_status_category: "planned" },
      { github_status: "Backlog", github_status_category: "backlog" },
      { github_status: "Done", github_status_category: "completed" },
      { github_status: "In review", github_status_category: "started" },
    ]);

    expect(columns.map(({ label, github_status_category }) => [label, github_status_category])).toEqual([
      ["Backlog", "backlog"],
      ["Todo", "planned"],
      ["In review", "started"],
      ["Done", "completed"],
    ]);
    expect(columns.map(({ id }) => id)).toEqual([
      "github-status:Backlog",
      "github-status:Todo",
      "github-status:In review",
      "github-status:Done",
    ]);
  });

  it("keeps custom statuses and puts issues without a GitHub status in an explicit column", () => {
    const columns = buildGitHubStatusBoardColumns([
      { github_status: "Needs triage", github_status_category: "custom" },
      { github_status: null, github_status_category: null },
    ]);

    expect(columns.map(({ label }) => label)).toEqual(["Needs triage", "No GitHub status"]);
    expect(getGitHubStatusColumnKey({ github_status: "Needs triage" })).toBe("github-status:Needs triage");
    expect(getGitHubStatusColumnKey({ github_status: null })).toBe(missingGitHubStatusKey);
  });

  it("keeps a real status named missing separate from the no-status column", () => {
    const columns = buildGitHubStatusBoardColumns([
      { github_status: "missing", github_status_category: "custom" },
      { github_status: null, github_status_category: null },
    ]);

    expect(columns.map(({ id, label }) => [id, label])).toEqual([
      ["github-status:missing", "missing"],
      [missingGitHubStatusKey, "No GitHub status"],
    ]);
    expect(new Set(columns.map(({ id }) => id)).size).toBe(2);
    expect(getGitHubStatusColumnKey({ github_status: "missing" })).not.toBe(
      getGitHubStatusColumnKey({ github_status: null }),
    );
  });

  it("shows a no-status column for an empty board instead of fabricating workflow states", () => {
    expect(buildGitHubStatusBoardColumns([]).map(({ label }) => label)).toEqual(["No GitHub status"]);
  });
});
