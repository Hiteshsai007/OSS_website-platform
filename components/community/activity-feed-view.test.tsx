// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ActivityFeedView } from "@/components/community/activity-feed-view";

const AUTHOR_ID = "11111111-1111-4111-8111-111111111111";

describe("ActivityFeedView", () => {
  it("renders category filters, timeline entries, attributed and anonymized actors, and pagination", () => {
    render(
      <ActivityFeedView
        activeCategory="all"
        items={[
          {
            itemId: "collab:1",
            category: "collaboration",
            visibility: "public",
            title: "Seeking Rust CLI co-maintainers",
            summary: "Pair on upcoming release automation.",
            href: "/community/collaboration/1",
            actorUserId: AUTHOR_ID,
            actorDisplayName: "Ada Contributor",
            actorUsername: "ada",
            badgeLabel: "Collaboration request",
            occurredAt: "2026-12-04T09:00:00.000Z",
          },
          {
            itemId: "post:2",
            category: "discussions",
            visibility: "registered",
            title: "Sprint planning thread",
            summary: "Coordinating contributor triage.",
            href: "/community/contributors/2",
            actorUserId: null,
            actorDisplayName: "Community member",
            actorUsername: null,
            badgeLabel: "Contributors",
            occurredAt: "2026-12-04T08:00:00.000Z",
          },
        ]}
        pagination={{ page: 1, pageSize: 20, totalCount: 25, totalPages: 2 }}
        viewerTier="registered"
      />,
    );

    expect(
      screen.getByRole("link", { name: "All activity" }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      screen.getByRole("link", { name: "Seeking Rust CLI co-maintainers" }),
    ).toHaveAttribute("href", "/community/collaboration/1");
    expect(
      screen.getByRole("link", { name: "Ada Contributor" }),
    ).toHaveAttribute("href", `/contributors/${AUTHOR_ID}`);
    expect(screen.getByText("By Community member")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute(
      "href",
      "/community/activity?page=2",
    );
  });

  it("renders anonymous notice, error alert, and empty state cleanly", () => {
    render(
      <ActivityFeedView
        activeCategory="milestones"
        items={[]}
        loadError="Unable to load community activity right now."
        pagination={{ page: 1, pageSize: 20, totalCount: 0, totalPages: 1 }}
        viewerTier="anon"
      />,
    );

    expect(
      screen.getByText("Viewing public community activity"),
    ).toBeInTheDocument();
    expect(screen.getByText("Activity feed unavailable")).toBeInTheDocument();
    expect(screen.getByText("No community activity yet")).toBeInTheDocument();
  });
});
