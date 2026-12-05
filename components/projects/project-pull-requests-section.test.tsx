import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProjectPullRequestsSection } from "./project-pull-requests-section";
import type { ProjectGithubWorkItem } from "@/lib/project-schema";

const samplePullRequests: ProjectGithubWorkItem[] = [
  {
    github_item_id: 9001,
    item_number: 45,
    item_type: "pull_request",
    title: "Implement repository pull request feed",
    html_url: "https://github.com/OSS-SVIT/platform/pull/45",
    state: "open",
    author_login: "ananya",
    labels: ["feature", "ui"],
    is_draft: false,
    is_merged: false,
    merged_at: null,
    created_at: "2026-12-03T10:00:00Z",
    updated_at: "2026-12-04T08:00:00Z",
  },
  {
    github_item_id: 9002,
    item_number: 44,
    item_type: "pull_request",
    title: "Fix footer auth link visibility",
    html_url: "https://github.com/OSS-SVIT/platform/pull/44",
    state: "closed",
    author_login: "rohan",
    labels: ["bug"],
    is_draft: false,
    is_merged: true,
    merged_at: "2026-12-02T14:30:00Z",
    created_at: "2026-12-01T09:00:00Z",
    updated_at: "2026-12-02T14:30:00Z",
  },
  {
    github_item_id: 9003,
    item_number: 43,
    item_type: "pull_request",
    title: "Experimental dark mode prototype",
    html_url: "https://github.com/OSS-SVIT/platform/pull/43",
    state: "closed",
    author_login: "meera",
    labels: [],
    is_draft: false,
    is_merged: false,
    merged_at: null,
    created_at: "2026-11-28T11:00:00Z",
    updated_at: "2026-11-29T16:00:00Z",
  },
];

describe("ProjectPullRequestsSection", () => {
  it("renders PR title, number, author, status, creation date, labels, and GitHub links", () => {
    render(
      <ProjectPullRequestsSection
        error={null}
        hasRepository
        pullRequests={samplePullRequests}
        repositoryUrl="https://github.com/OSS-SVIT/platform"
        syncedAt="2026-12-04T09:00:00Z"
      />,
    );

    expect(screen.getByRole("heading", { name: "Pull requests" })).toBeInTheDocument();

    const openPrLink = screen.getByRole("link", {
      name: /Implement repository pull request feed/i,
    });
    expect(openPrLink).toHaveAttribute("href", "https://github.com/OSS-SVIT/platform/pull/45");
    expect(openPrLink).toHaveAttribute("target", "_blank");
    expect(openPrLink).toHaveAttribute("rel", "noopener noreferrer");

    expect(screen.getByText(/#45 · @ananya/)).toBeInTheDocument();
    expect(screen.getByText(/#44 · @rohan/)).toBeInTheDocument();
    expect(screen.getByText(/#43 · @meera/)).toBeInTheDocument();

    expect(screen.getByText("Dec 3, 2026")).toBeInTheDocument();
    expect(screen.getByText("Dec 1, 2026")).toBeInTheDocument();
    expect(screen.getByText("Nov 28, 2026")).toBeInTheDocument();

    expect(screen.getByText("feature")).toBeInTheDocument();
    expect(screen.getByText("bug")).toBeInTheDocument();
  });

  it("filters pull requests by Open, Merged, and Closed status", () => {
    render(
      <ProjectPullRequestsSection
        error={null}
        hasRepository
        pullRequests={samplePullRequests}
        repositoryUrl="https://github.com/OSS-SVIT/platform"
        syncedAt={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Merged/i }));
    expect(screen.getByRole("link", { name: /Fix footer auth link visibility/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Implement repository pull request feed/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Experimental dark mode prototype/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Closed/i }));
    expect(
      screen.getByRole("link", { name: /Experimental dark mode prototype/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Fix footer auth link visibility/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Open/i }));
    expect(
      screen.getByRole("link", { name: /Implement repository pull request feed/i }),
    ).toBeInTheDocument();
  });

  it("renders empty, unavailable, and error states cleanly", () => {
    const { rerender } = render(
      <ProjectPullRequestsSection
        error={null}
        hasRepository={false}
        pullRequests={[]}
        repositoryUrl={null}
        syncedAt={null}
      />,
    );
    expect(
      screen.getByText("GitHub pull requests are not available for this project."),
    ).toBeInTheDocument();

    rerender(
      <ProjectPullRequestsSection
        error={null}
        hasRepository
        pullRequests={[]}
        repositoryUrl="https://github.com/OSS-SVIT/empty-repo"
        syncedAt={null}
      />,
    );
    expect(
      screen.getByText("No pull requests found for this repository."),
    ).toBeInTheDocument();

    rerender(
      <ProjectPullRequestsSection
        error="GitHub API rate limit reached while loading pull requests."
        hasRepository
        pullRequests={[]}
        repositoryUrl="https://github.com/OSS-SVIT/platform.git"
        syncedAt={null}
      />,
    );
    expect(screen.getByText("Could not load pull requests")).toBeInTheDocument();
    expect(
      screen.getByText("GitHub API rate limit reached while loading pull requests."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open pull requests on GitHub/i })).toHaveAttribute(
      "href",
      "https://github.com/OSS-SVIT/platform/pulls",
    );
  });
});
