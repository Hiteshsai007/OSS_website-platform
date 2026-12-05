// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MemberDirectoryView } from "@/components/community/member-directory-view";

const MEMBER_1 = "11111111-1111-4111-8111-111111111111";
const MEMBER_2 = "22222222-2222-4222-8222-222222222222";

describe("MemberDirectoryView", () => {
  it("renders visible contributors, independent badges, skill chips, and pagination", () => {
    render(
      <MemberDirectoryView
        activeBadge="all"
        activeQuery=""
        activeSkill=""
        members={[
          {
            userId: MEMBER_1,
            displayName: "Ada Contributor",
            username: "ada",
            bio: "Rust and Postgres maintainer.",
            avatarUrl: null,
            skills: ["Rust", "PostgreSQL"],
            effectiveVisibility: "public",
            isOssClubMember: true,
            isAlumni: false,
            isGithubVerified: true,
            githubUsername: "ada-gh",
            leadershipRoleName: "Tech Lead",
            joinedAt: "2026-11-01T00:00:00.000Z",
          },
          {
            userId: MEMBER_2,
            displayName: "Grace Member",
            username: "grace",
            bio: "Kubernetes specialist.",
            avatarUrl: null,
            skills: ["Kubernetes"],
            effectiveVisibility: "members",
            isOssClubMember: false,
            isAlumni: true,
            isGithubVerified: false,
            githubUsername: null,
            leadershipRoleName: null,
            joinedAt: "2026-10-01T00:00:00.000Z",
          },
        ]}
        pagination={{ page: 1, pageSize: 24, totalCount: 30, totalPages: 2 }}
        skills={[
          { skill: "Rust", memberCount: 5 },
          { skill: "Kubernetes", memberCount: 2 },
        ]}
        viewerTier="member"
      />,
    );

    expect(
      screen.getByRole("link", { name: "Ada Contributor" }),
    ).toHaveAttribute("href", `/contributors/${MEMBER_1}`);
    expect(screen.getByText("Tech Lead")).toBeInTheDocument();
    expect(screen.getAllByText("OSS Club Member").length).toBeGreaterThan(0);
    expect(screen.getAllByText("GitHub Verified").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Alumni").length).toBeGreaterThan(0);
    expect(screen.getByText("Members Only")).toBeInTheDocument();
    expect(screen.getByText("30 contributors")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute(
      "href",
      "/community/members?page=2",
    );
  });

  it("shows anonymous visibility notice, reset link, and empty state when filters return no matches", () => {
    render(
      <MemberDirectoryView
        activeBadge="alumni"
        activeQuery="nonexistent"
        activeSkill="Rust"
        members={[]}
        pagination={{ page: 1, pageSize: 24, totalCount: 0, totalPages: 1 }}
        skills={[]}
        viewerTier="anon"
      />,
    );

    expect(
      screen.getByText("Showing public contributor profiles"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("No matching contributors found"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reset" })).toHaveAttribute(
      "href",
      "/community/members",
    );
  });
});
