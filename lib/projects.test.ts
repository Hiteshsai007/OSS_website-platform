import { describe, expect, it, vi } from "vitest";
import {
  getProjectPullRequestStatus,
  listProjectGithubActivity,
  parseProjectFilters,
  projectPageHref,
  type Project,
} from "./projects";
import * as publicIssuesModule from "@/lib/github/public-issues";

const sampleProject: Project = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "demo-project",
  title: "Demo Project",
  summary: "Demo project summary",
  description: "Demo project description",
  category: "web",
  technologies: ["TypeScript"],
  status: "active",
  visibility: "public",
  source: "approved_external",
  github_repository_id: null,
  repository_url: "https://github.com/OSS-SVIT/demo-project",
  cover_image_url: null,
  docs_url: null,
  github_stars: 10,
  github_forks: 2,
  github_open_issues: 1,
  github_open_pull_requests: 1,
  github_contributors: 3,
  last_activity_at: null,
  github_synced_at: null,
  featured: false,
  display_order: 1,
  updated_at: "2026-12-03T00:00:00Z",
};

describe("project discovery filters", () => {
  it("trims and bounds search and pagination inputs", () => {
    const filters = parseProjectFilters({
      q: `  ${"x".repeat(120)}  `,
      status: "active",
      page: "2000",
    });

    expect(filters.query).toHaveLength(100);
    expect(filters.status).toBe("active");
    expect(filters.page).toBe(1000);
  });

  it("uses safe defaults for invalid filters", () => {
    const filters = parseProjectFilters({ status: "unexpected", page: "not-a-page" });

    expect(filters.status).toBe("current");
    expect(filters.page).toBe(1);
  });

  it("preserves active filters in pagination links", () => {
    const filters = parseProjectFilters({
      q: "OSS Club",
      category: "web",
      technology: "TypeScript",
      status: "active",
    });
    const href = projectPageHref(filters, 2);
    const params = new URL(href, "https://oss-club.example").searchParams;

    expect(params.get("q")).toBe("OSS Club");
    expect(params.get("category")).toBe("web");
    expect(params.get("technology")).toBe("TypeScript");
    expect(params.get("status")).toBe("active");
    expect(params.get("page")).toBe("2");
  });

  it("classifies pull request status into open, merged, and closed", () => {
    expect(
      getProjectPullRequestStatus({ state: "open", is_merged: false, merged_at: null }),
    ).toBe("open");
    expect(
      getProjectPullRequestStatus({
        state: "closed",
        is_merged: true,
        merged_at: "2026-12-02T10:00:00Z",
      }),
    ).toBe("merged");
    expect(
      getProjectPullRequestStatus({
        state: "closed",
        is_merged: false,
        merged_at: "2026-12-02T10:00:00Z",
      }),
    ).toBe("merged");
    expect(
      getProjectPullRequestStatus({ state: "closed", is_merged: false, merged_at: null }),
    ).toBe("closed");
  });

  it("fetches pull requests via public GitHub API fallback when repository is not synced in DB", async () => {
    const prSpy = vi
      .spyOn(publicIssuesModule, "fetchPublicGitHubPullRequests")
      .mockResolvedValue({
        ok: true,
        complete: true,
        rateLimited: false,
        fetchedAt: "2026-12-04T00:00:00Z",
        pullRequests: [
          {
            id: 5001,
            number: 42,
            title: "Add GitHub PR display",
            html_url: "https://github.com/OSS-SVIT/demo-project/pull/42",
            state: "closed",
            draft: false,
            merged_at: "2026-12-03T12:00:00Z",
            created_at: "2026-12-01T08:00:00Z",
            updated_at: "2026-12-03T12:00:00Z",
            user: { login: "ananya" },
            labels: [{ name: "enhancement" }],
          },
        ],
      });

    const result = await listProjectGithubActivity(sampleProject, "pull_request");
    expect(prSpy).toHaveBeenCalledWith("OSS-SVIT/demo-project");
    expect(result.error).toBeNull();
    expect(result.source).toBe("github_api");
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      item_number: 42,
      item_type: "pull_request",
      title: "Add GitHub PR display",
      author_login: "ananya",
      is_merged: true,
      labels: ["enhancement"],
    });

    prSpy.mockRestore();
  });

  it("returns an actionable error when GitHub API rate-limits pull request loading", async () => {
    const prSpy = vi
      .spyOn(publicIssuesModule, "fetchPublicGitHubPullRequests")
      .mockResolvedValue({
        ok: false,
        complete: false,
        rateLimited: true,
        fetchedAt: "2026-12-04T00:00:00Z",
        pullRequests: [],
      });

    const result = await listProjectGithubActivity(sampleProject, "pull_request");
    expect(result.items).toEqual([]);
    expect(result.rateLimited).toBe(true);
    expect(result.error).toMatch(/rate limit/i);

    prSpy.mockRestore();
  });

  it("retains older open pull requests even when many newer closed or merged pull requests exist", async () => {
    const newerClosedPrs = Array.from({ length: 25 }, (_, index) => ({
      id: 6000 + index,
      number: 100 + index,
      title: `Merged PR #${100 + index}`,
      html_url: `https://github.com/OSS-SVIT/demo-project/pull/${100 + index}`,
      state: "closed" as const,
      draft: false,
      merged_at: "2026-12-03T12:00:00Z",
      created_at: "2026-12-02T08:00:00Z",
      updated_at: "2026-12-03T12:00:00Z",
      user: { login: "contributor" },
      labels: [],
    }));
    const olderOpenPr = {
      id: 7001,
      number: 5,
      title: "Long-running open feature PR",
      html_url: "https://github.com/OSS-SVIT/demo-project/pull/5",
      state: "open" as const,
      draft: false,
      merged_at: null,
      created_at: "2026-10-01T08:00:00Z",
      updated_at: "2026-10-15T08:00:00Z",
      user: { login: "maintainer" },
      labels: [{ name: "feature" }],
    };

    const prSpy = vi
      .spyOn(publicIssuesModule, "fetchPublicGitHubPullRequests")
      .mockResolvedValue({
        ok: true,
        complete: true,
        rateLimited: false,
        fetchedAt: "2026-12-04T00:00:00Z",
        pullRequests: [...newerClosedPrs, olderOpenPr],
      });

    const result = await listProjectGithubActivity(sampleProject, "pull_request", { limit: 20 });
    expect(result.items.some((item) => item.item_number === 5 && item.state === "open")).toBe(true);
    expect(result.items.filter((item) => item.state === "closed")).toHaveLength(20);

    prSpy.mockRestore();
  });
});
