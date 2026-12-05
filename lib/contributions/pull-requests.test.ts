import { describe, expect, it } from "vitest";
import {
  contributorPrRecognitionLabel,
  contributorPrStatusLabel,
  contributorPrStatusTone,
  summarizeContributorPullRequests,
  type ContributorPullRequest,
} from "./pull-requests";

function makePr(overrides: Partial<ContributorPullRequest> = {}): ContributorPullRequest {
  return {
    github_item_id: 1001,
    item_number: 42,
    title: "Add contributor PR tracker",
    html_url: "https://github.com/oss-club/platform/pull/42",
    repository_full_name: "oss-club/platform",
    is_private_repository: false,
    project_id: "11111111-1111-4111-8111-111111111111",
    project_slug: "oss-platform",
    project_title: "OSS Platform",
    pr_status: "open",
    is_draft: false,
    author_login: "ada-gh",
    latest_review_state: null,
    latest_reviewer_login: null,
    latest_reviewed_at: null,
    review_count: 0,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-02T10:00:00Z",
    merged_at: null,
    closed_at: null,
    linked_request_id: null,
    linked_issue_number: null,
    linked_issue_title: null,
    linked_issue_url: null,
    linked_request_status: null,
    recognition_counted: false,
    recognition_points: 0,
    recognition_cap_reason: null,
    recognition_status: "not_merged",
    ...overrides,
  };
}

describe("contributor pull request helpers", () => {
  it("maps all 6 PR states to human labels and semantic tones", () => {
    expect(contributorPrStatusLabel("open")).toBe("Open");
    expect(contributorPrStatusLabel("in_review")).toBe("In review");
    expect(contributorPrStatusLabel("changes_requested")).toBe("Changes requested");
    expect(contributorPrStatusLabel("approved")).toBe("Approved");
    expect(contributorPrStatusLabel("merged")).toBe("Merged");
    expect(contributorPrStatusLabel("closed")).toBe("Closed");

    expect(contributorPrStatusTone("changes_requested")).toBe("warning");
    expect(contributorPrStatusTone("approved")).toBe("success");
    expect(contributorPrStatusTone("merged")).toBe("success");
    expect(contributorPrStatusTone("in_review")).toBe("accent");
    expect(contributorPrStatusTone("closed")).toBe("danger");
  });

  it("explains contribution recognition linkage accurately for every state", () => {
    expect(
      contributorPrRecognitionLabel(
        makePr({
          pr_status: "merged",
          recognition_counted: true,
          recognition_points: 30,
          recognition_status: "counted",
        }),
      ),
    ).toEqual({
      label: "Counted toward recognition (+30 pts)",
      tone: "success",
    });

    expect(
      contributorPrRecognitionLabel(
        makePr({ pr_status: "merged", recognition_status: "capped" }),
      ).label,
    ).toContain("daily PR point cap");

    expect(
      contributorPrRecognitionLabel(
        makePr({ pr_status: "merged", recognition_status: "pending_recalculation" }),
      ).label,
    ).toContain("pending next recognition sync");

    expect(
      contributorPrRecognitionLabel(
        makePr({
          pr_status: "merged",
          is_private_repository: true,
          recognition_status: "private_repo_ineligible",
        }),
      ).label,
    ).toContain("Private repository");

    expect(
      contributorPrRecognitionLabel(makePr({ pr_status: "closed", recognition_status: "not_merged" }))
        .label,
    ).toBe("Closed without merge");
  });

  it("summarizes counts across all PR states and scored merges", () => {
    const summary = summarizeContributorPullRequests([
      makePr({ github_item_id: 1, pr_status: "open" }),
      makePr({ github_item_id: 2, pr_status: "in_review" }),
      makePr({ github_item_id: 3, pr_status: "changes_requested" }),
      makePr({ github_item_id: 4, pr_status: "approved" }),
      makePr({
        github_item_id: 5,
        pr_status: "merged",
        recognition_counted: true,
        recognition_points: 30,
        recognition_status: "counted",
      }),
      makePr({
        github_item_id: 6,
        pr_status: "merged",
        recognition_counted: false,
        recognition_status: "pending_recalculation",
      }),
      makePr({ github_item_id: 7, pr_status: "closed" }),
    ]);

    expect(summary).toEqual({
      total: 7,
      openCount: 1,
      inReviewCount: 1,
      changesRequestedCount: 1,
      approvedCount: 1,
      mergedCount: 2,
      closedCount: 1,
      countedMergedCount: 1,
    });
  });
});
