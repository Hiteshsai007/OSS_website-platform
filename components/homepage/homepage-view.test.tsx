// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HomepageView } from "@/components/homepage/homepage-view";
import { parsedDefaultHomepageContent } from "@/lib/homepage-content-schema";

vi.mock("@/components/layout/site-header", () => ({
  SiteHeader: () => <header data-testid="site-header" />,
}));

vi.mock("@/components/layout/site-footer", () => ({
  SiteFooter: () => <footer data-testid="site-footer" />,
}));

vi.mock("@/components/team/core-team-section", () => ({
  CoreTeamSection: () => <div data-testid="core-team-section" />,
}));

vi.mock("@/components/motion/homepage-visuals", () => ({
  HeroGridScan: () => <div data-testid="grid-scan" />,
  TerminalBackdrop: () => <div data-testid="faulty-terminal" />,
  ClubIdentityTicker: () => <div data-testid="identity-ticker" />,
}));

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";
const UUID_4 = "44444444-4444-4444-8444-444444444444";

describe("HomepageView", () => {
  it("renders live announcements, leaderboard, sponsors, achievements, and CMS-featured events", () => {
    render(
      <HomepageView
        achievements={[
          {
            award_id: UUID_1,
            achievement_id: UUID_2,
            achievement_title: "Open Source Champion",
            achievement_category: "code",
            badge_icon: "trophy",
            badge_tone: "success",
            award_source: "manual",
            description: "Delivered the v2 release pipeline.",
            awarded_at: "2026-12-04T09:00:00.000Z",
            recipient_user_id: UUID_3,
            recipient_display_name: "Ada Contributor",
            recipient_username: "ada",
          },
        ]}
        announcements={[
          {
            announcement_id: UUID_1,
            title: "Winter Sprint Kickoff",
            summary: "Join the campus-wide open-source sprint.",
            body: "Detailed sprint schedule.",
            pinned: true,
            published_at: "2026-12-04T08:00:00.000Z",
          },
        ]}
        content={{
          ...parsedDefaultHomepageContent,
          featured_event_ids: [UUID_2],
        }}
        featuredProjects={[]}
        githubActivity={[]}
        leaderboardEntries={[
          {
            snapshot_id: UUID_4,
            period_label: "All Time",
            generated_at: "2026-12-04T07:00:00.000Z",
            user_id: UUID_3,
            public_rank: 1,
            display_name: "Ada Contributor",
            username: "ada",
            total_points: 320,
            verified_activity_count: 7,
            merged_pr_points: 200,
            pr_review_points: 120,
          },
        ]}
        sponsors={[
          {
            sponsor_id: UUID_1,
            organization_name: "SVIT Open Tech Partner",
            slug: "svit-open-tech",
            tier_name: "Gold Partner",
            tier_slug: "gold",
            website_url: "https://partner.example.org",
            logo_url: "",
            public_description: "Supports student open-source workshops.",
            approved_benefits: ["Workshop Funding"],
          },
        ]}
        upcomingEvents={[
          {
            id: UUID_1,
            slug: "regular-event",
            title: "Regular Meetup",
            summary: "Weekly meetup.",
            description: "",
            starts_at: "2027-01-10T10:00:00.000Z",
            ends_at: "2027-01-10T12:00:00.000Z",
            location: "Lab 1",
            format: "in_person",
            eligibility: "public",
            capacity: 50,
            waitlist_enabled: false,
            approval_required: false,
            registration_opens_at: "2026-12-01T00:00:00.000Z",
            registration_closes_at: null,
            status: "published",
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
          {
            id: UUID_2,
            slug: "featured-hackathon",
            title: "OSS Campus Hackathon",
            summary: "48-hour open-source build sprint.",
            description: "",
            starts_at: "2027-01-20T10:00:00.000Z",
            ends_at: "2027-01-22T18:00:00.000Z",
            location: "Auditorium",
            format: "in_person",
            eligibility: "public",
            capacity: 200,
            waitlist_enabled: false,
            approval_required: false,
            registration_opens_at: "2026-12-01T00:00:00.000Z",
            registration_closes_at: null,
            status: "published",
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
        ]}
      />,
    );

    expect(screen.getByText("Winter Sprint Kickoff")).toBeInTheDocument();
    expect(screen.getByText("Pinned")).toBeInTheDocument();
    expect(screen.getByText("#1")).toBeInTheDocument();
    expect(screen.getByText("320 pts")).toBeInTheDocument();
    expect(screen.getByText("SVIT Open Tech Partner")).toBeInTheDocument();
    expect(screen.getByText("Gold Partner")).toBeInTheDocument();
    expect(screen.getByText("Open Source Champion")).toBeInTheDocument();
    expect(screen.getByText("OSS Campus Hackathon")).toBeInTheDocument();
    expect(screen.getByLabelText("Featured event")).toBeInTheDocument();
  });

  it("renders graceful empty states when live modules have zero published records and hides disabled sections", () => {
    render(
      <HomepageView
        achievements={[]}
        announcements={[]}
        content={{
          ...parsedDefaultHomepageContent,
          sections: parsedDefaultHomepageContent.sections.map((section) =>
            section.key === "sponsors" ? { ...section, enabled: false } : section,
          ),
        }}
        featuredProjects={[]}
        githubActivity={[]}
        leaderboardEntries={[]}
        sponsors={[]}
        upcomingEvents={[]}
      />,
    );

    expect(screen.getByText("No public announcements yet")).toBeInTheDocument();
    expect(screen.getByText("No featured projects published yet").closest(".magic-bento__cell")).not.toBeNull();
    expect(screen.getByText("No upcoming events published").closest(".magic-bento__cell")).not.toBeNull();
    expect(screen.getByText("No public announcements yet").closest(".magic-bento__cell")).not.toBeNull();
    expect(
      screen.getByText("No public leaderboard rankings yet"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("No public achievements awarded yet"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("No approved sponsors published yet"),
    ).not.toBeInTheDocument();
  });

  it("keeps effect placement, CMS ordering, approved pathways and calls to action", () => {
    const { container } = render(
      <HomepageView
        content={{
          ...parsedDefaultHomepageContent,
          sections: [
            { key: "about", enabled: true, order: 2 },
            { key: "pathways", enabled: true, order: 1 },
          ],
        }}
        featuredProjects={[]}
        githubActivity={[]}
        upcomingEvents={[]}
      />,
    );
    const hero = screen.getByRole("heading", { level: 1 }).closest("section");
    expect(hero).toHaveAttribute("id", "home-hero");
    expect(hero).toHaveAttribute("aria-labelledby", "home-hero-title");
    expect(screen.getByRole("region", { name: /Build in the open.*Grow together/i })).toBe(hero);
    expect(hero).toContainElement(screen.getByTestId("grid-scan"));
    expect(screen.getByTestId("site-header")).not.toContainElement(screen.getByTestId("grid-scan"));
    expect(container.querySelector("[data-opening-backdrop]")).toBeNull();
    expect(container.querySelectorAll('[data-testid="grid-scan"]')).toHaveLength(1);
    expect(hero).not.toContainElement(screen.getByTestId("faulty-terminal"));
    const body = container.querySelector("#homepage-content")!;
    expect(body).toContainElement(screen.getByTestId("faulty-terminal"));
    expect(body.querySelectorAll("section")[0]).toHaveAttribute("aria-labelledby", "pathways-heading");
    expect(container.querySelectorAll(".magic-bento__cell")).toHaveLength(3);
    expect(screen.getByRole("link", { name: "Find an issue to work on" })).toHaveAttribute("href", "/contribute");
    expect(screen.getByRole("link", { name: "Browse the project directory" })).toHaveAttribute("href", "/projects");
    expect(screen.getByRole("link", { name: "Discover the community" })).toHaveAttribute("href", "/community");
    expect(screen.getByTestId("identity-ticker").nextElementSibling).toBeNull();
    expect(screen.getByTestId("site-footer").previousElementSibling).toHaveAttribute("id", "main");
  });

});
