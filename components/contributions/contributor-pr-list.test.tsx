import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ContributorPullRequest } from "@/lib/contributions/pull-requests";
import { ContributorPullRequestList } from "./contributor-pr-list";

const samplePrs: ContributorPullRequest[] = [
  {
    github_item_id: 2001,
    item_number: 88,
    title: "Fix sidebar keyboard focus trap",
    html_url: "https://github.com/oss-club/platform/pull/88",
    repository_full_name: "oss-club/platform",
    is_private_repository: false,
    project_id: "11111111-1111-4111-8111-111111111111",
    project_slug: "oss-platform",
    project_title: "OSS Platform",
    pr_status: "changes_requested",
    is_draft: false,
    author_login: "ada-gh",
    latest_review_state: "changes_requested",
    latest_reviewer_login: "maintainer-sam",
    latest_reviewed_at: "2026-12-03T15:30:00Z",
    review_count: 1,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-03T15:35:00Z",
    merged_at: null,
    closed_at: null,
    linked_request_id: "22222222-2222-4222-8222-222222222222",
    linked_issue_number: 12,
    linked_issue_title: "Keyboard trap in nav",
    linked_issue_url: "https://github.com/oss-club/platform/issues/12",
    linked_request_status: "approved",
    recognition_counted: false,
    recognition_points: 0,
    recognition_cap_reason: null,
    recognition_status: "not_merged",
  },
  {
    github_item_id: 2002,
    item_number: 91,
    title: "Add badge verification unit tests",
    html_url: "https://github.com/oss-club/platform/pull/91",
    repository_full_name: "oss-club/platform",
    is_private_repository: false,
    project_id: "11111111-1111-4111-8111-111111111111",
    project_slug: "oss-platform",
    project_title: "OSS Platform",
    pr_status: "merged",
    is_draft: false,
    author_login: "ada-gh",
    latest_review_state: "approved",
    latest_reviewer_login: "lead-maya",
    latest_reviewed_at: "2026-12-02T11:00:00Z",
    review_count: 1,
    created_at: "2026-12-01T09:00:00Z",
    updated_at: "2026-12-02T12:00:00Z",
    merged_at: "2026-12-02T12:00:00Z",
    closed_at: "2026-12-02T12:00:00Z",
    linked_request_id: null,
    linked_issue_number: null,
    linked_issue_title: null,
    linked_issue_url: null,
    linked_request_status: null,
    recognition_counted: true,
    recognition_points: 30,
    recognition_cap_reason: null,
    recognition_status: "counted",
  },
];

describe("ContributorPullRequestList", () => {
  it("prompts contributors to connect GitHub when no account is verified", () => {
    render(
      <ContributorPullRequestList pullRequests={[]} verifiedGithubUsername={null} />,
    );

    expect(
      screen.getByText(/Connect GitHub to track your pull requests/i),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: /Connect GitHub account/i })).toBeTruthy();
  });

  it("renders empty state when GitHub is connected but no PRs are synced", () => {
    render(
      <ContributorPullRequestList pullRequests={[]} verifiedGithubUsername="ada-gh" />,
    );

    expect(screen.getByText(/No pull requests tracked yet/i)).toBeTruthy();
    expect(screen.getByText(/@ada-gh/i)).toBeTruthy();
  });

  it("renders PR states, review metadata, linked issue requests, and recognition badges", () => {
    render(
      <ContributorPullRequestList
        pullRequests={samplePrs}
        verifiedGithubUsername="ada-gh"
      />,
    );

    expect(screen.getByText("2 tracked")).toBeTruthy();
    expect(screen.getByText("1 changes requested")).toBeTruthy();
    expect(screen.getByText("1 merged (1 scored)")).toBeTruthy();

    expect(screen.getByRole("link", { name: /Fix sidebar keyboard focus trap/i })).toBeTruthy();
    expect(screen.getByText("Changes requested")).toBeTruthy();
    expect(screen.getByText(/Last review by @maintainer-sam/i)).toBeTruthy();
    expect(screen.getByText(/Linked issue request:/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: "#12" })).toBeTruthy();

    expect(screen.getByRole("link", { name: /Add badge verification unit tests/i })).toBeTruthy();
    expect(screen.getAllByText("Merged").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Counted toward recognition (+30 pts)")).toBeTruthy();
  });

  it("omits detailed linked issue request rows in compact mode", () => {
    render(
      <ContributorPullRequestList
        compact
        pullRequests={samplePrs}
        verifiedGithubUsername="ada-gh"
      />,
    );

    expect(screen.queryByText(/Linked issue request:/i)).toBeNull();
    expect(screen.getByText("Counted toward recognition (+30 pts)")).toBeTruthy();
  });

  it("still renders historical PRs after GitHub is disconnected", () => {
    render(
      <ContributorPullRequestList
        pullRequests={samplePrs}
        verifiedGithubUsername={null}
      />,
    );

    expect(screen.queryByText(/Connect GitHub to track your pull requests/i)).toBeNull();
    expect(screen.getByRole("link", { name: /Fix sidebar keyboard focus trap/i })).toBeTruthy();
  });
});
