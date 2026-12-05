import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  listHomepagePublicAchievements,
  listHomepagePublicAnnouncements,
  listHomepagePublicLeaderboard,
  listHomepagePublicSponsors,
  selectHomepageEvents,
} from "@/lib/homepage/live-data";

const mockCreateSupabaseServerClient = vi.fn();

vi.mock("next/server", () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: () => mockCreateSupabaseServerClient(),
}));

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";
const UUID_4 = "44444444-4444-4444-8444-444444444444";
const UUID_5 = "55555555-5555-4555-8555-555555555555";

function makeEvent(id: string, slug: string, title: string) {
  return {
    id,
    slug,
    title,
    summary: `Summary for ${title}`,
    description: "",
    starts_at: "2027-01-15T10:00:00.000Z",
    ends_at: "2027-01-15T12:00:00.000Z",
    location: "SVIT Auditorium",
    format: "in_person" as const,
    eligibility: "public" as const,
    capacity: 100,
    waitlist_enabled: false,
    approval_required: false,
    registration_opens_at: "2026-12-01T00:00:00.000Z",
    registration_closes_at: null,
    status: "published" as const,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
  };
}

describe("selectHomepageEvents", () => {
  it("prioritizes CMS-featured upcoming published events, ignores unpublished/missing IDs, and fills remaining slots", () => {
    const events = [
      makeEvent(UUID_1, "event-1", "Event One"),
      makeEvent(UUID_2, "event-2", "Event Two"),
      makeEvent(UUID_3, "event-3", "Event Three"),
      makeEvent(UUID_4, "event-4", "Event Four"),
    ];

    const selected = selectHomepageEvents(
      events,
      [UUID_5, UUID_3, UUID_3, UUID_1],
      3,
    );

    expect(selected.map((e) => [e.id, e.isFeatured])).toEqual([
      [UUID_3, true],
      [UUID_1, true],
      [UUID_2, false],
    ]);
  });

  it("displays all selected featured events up to 6 without hiding the 4th through 6th selections", () => {
    const events = [
      makeEvent(UUID_1, "event-1", "Event One"),
      makeEvent(UUID_2, "event-2", "Event Two"),
      makeEvent(UUID_3, "event-3", "Event Three"),
      makeEvent(UUID_4, "event-4", "Event Four"),
      makeEvent(UUID_5, "event-5", "Event Five"),
    ];

    const selected = selectHomepageEvents(
      events,
      [UUID_4, UUID_2, UUID_5, UUID_1],
      3,
    );

    expect(selected.map((e) => [e.id, e.isFeatured])).toEqual([
      [UUID_4, true],
      [UUID_2, true],
      [UUID_5, true],
      [UUID_1, true],
    ]);
  });
});

describe("homepage public live data loaders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads public announcements via list_homepage_public_announcements RPC", async () => {
    mockCreateSupabaseServerClient.mockResolvedValue({
      rpc: vi.fn().mockResolvedValue({
        data: [
          {
            announcement_id: UUID_1,
            title: "Winter Sprint Kickoff",
            summary: "Public sprint announcement.",
            body: "Full announcement body.",
            pinned: true,
            published_at: "2026-12-04T09:00:00.000Z",
          },
        ],
        error: null,
      }),
    });

    const rows = await listHomepagePublicAnnouncements(3);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.pinned).toBe(true);
    expect(rows[0]?.title).toBe("Winter Sprint Kickoff");
  });

  it("loads public opted-in leaderboard entries via list_homepage_public_leaderboard RPC", async () => {
    mockCreateSupabaseServerClient.mockResolvedValue({
      rpc: vi.fn().mockResolvedValue({
        data: [
          {
            snapshot_id: UUID_1,
            period_label: "All Time",
            generated_at: "2026-12-04T08:00:00.000Z",
            user_id: UUID_2,
            public_rank: 1,
            display_name: "Ada Contributor",
            username: "ada",
            total_points: 320,
            verified_activity_count: 7,
            merged_pr_points: 200,
            pr_review_points: 120,
          },
        ],
        error: null,
      }),
    });

    const rows = await listHomepagePublicLeaderboard(5);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.public_rank).toBe(1);
    expect(rows[0]?.total_points).toBe(320);
  });

  it("sanitizes unsafe sponsor URLs and respects limit", async () => {
    mockCreateSupabaseServerClient.mockResolvedValue({
      rpc: vi.fn().mockResolvedValue({
        data: [
          {
            sponsor_id: UUID_1,
            organization_name: "Safe Partner",
            slug: "safe-partner",
            tier_name: "Gold",
            tier_slug: "gold",
            website_url: "https://partner.example.org",
            logo_url: "https://cdn.example.org/logo.png",
            public_description: "Supports open-source workshops.",
            approved_benefits: ["Workshops"],
          },
          {
            sponsor_id: UUID_2,
            organization_name: "Unsafe Link Sponsor",
            slug: "unsafe-link",
            tier_name: "Silver",
            tier_slug: "silver",
            website_url: "javascript:alert(1)",
            logo_url: "http://insecure.example.org/logo.png",
            public_description: "Links stripped.",
            approved_benefits: [],
          },
        ],
        error: null,
      }),
    });

    const rows = await listHomepagePublicSponsors(6);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.website_url).toBe("https://partner.example.org");
    expect(rows[1]?.website_url).toBe("");
    expect(rows[1]?.logo_url).toBe("");
  });

  it("loads public achievements via list_homepage_public_achievements RPC and degrades gracefully when Supabase is unavailable", async () => {
    mockCreateSupabaseServerClient.mockResolvedValueOnce({
      rpc: vi.fn().mockResolvedValue({
        data: [
          {
            award_id: UUID_1,
            achievement_id: UUID_2,
            achievement_title: "First Merged PR",
            achievement_category: "code",
            badge_icon: "git-pull-request",
            badge_tone: "success",
            award_source: "automated",
            description: "Merged first reviewed pull request.",
            awarded_at: "2026-12-04T09:00:00.000Z",
            recipient_user_id: UUID_3,
            recipient_display_name: "Ada Contributor",
            recipient_username: "ada",
          },
        ],
        error: null,
      }),
    });

    const rows = await listHomepagePublicAchievements(6);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.achievement_title).toBe("First Merged PR");

    mockCreateSupabaseServerClient.mockResolvedValueOnce(null);
    const onSetupIssue = vi.fn();
    const fallbackRows = await listHomepagePublicAchievements(6, {
      onSetupIssue,
    });
    expect(fallbackRows).toEqual([]);
    expect(onSetupIssue).toHaveBeenCalledTimes(1);
  });
});
