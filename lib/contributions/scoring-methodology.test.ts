import { describe, expect, it } from "vitest";
import {
  achievementDefinitionFormSchema,
  buildRankedLeaderboardEntries,
  evaluateVerifiedActivityEvents,
  formatUtcPeriodKeys,
  manualAchievementAwardSchema,
  revokeAchievementSchema,
  SCORE_RULE_MAP,
  type ContributorVisibilityProfile,
  type ScoreActivityCandidate,
} from "./scoring-methodology";

describe("contribution scoring methodology & anti-manipulation rules", () => {
  it("scores verified activities and ignores raw commits and self-reviews", () => {
    const candidates: ScoreActivityCandidate[] = [
      {
        userId: "user-a",
        sourceType: "merged_pr",
        sourceRef: "gh_pr:101",
        occurredAt: "2026-12-01T10:00:00Z",
        authorLogin: "alice",
      },
      // Raw commit must never earn points
      {
        userId: "user-a",
        sourceType: "merged_pr",
        sourceRef: "commit:abc",
        occurredAt: "2026-12-01T10:05:00Z",
        isRawCommit: true,
      },
      // Self-review (case-insensitive) must be rejected
      {
        userId: "user-a",
        sourceType: "pr_review",
        sourceRef: "gh_review:101:alice",
        occurredAt: "2026-12-01T11:00:00Z",
        authorLogin: "Alice",
        reviewerLogin: "alice",
      },
      // Peer review earns points
      {
        userId: "user-b",
        sourceType: "pr_review",
        sourceRef: "gh_review:101:bob",
        occurredAt: "2026-12-01T11:10:00Z",
        authorLogin: "alice",
        reviewerLogin: "bob",
      },
      {
        userId: "user-b",
        sourceType: "event_attendance",
        sourceRef: "event_att:1",
        occurredAt: "2026-12-02T14:00:00Z",
      },
    ];

    const evaluated = evaluateVerifiedActivityEvents(candidates);
    expect(evaluated).toHaveLength(3);
    expect(evaluated[0]).toMatchObject({
      userId: "user-a",
      sourceType: "merged_pr",
      pointsAwarded: SCORE_RULE_MAP.merged_pr.basePoints,
      capReason: null,
    });
    expect(evaluated[1]).toMatchObject({
      userId: "user-b",
      sourceType: "pr_review",
      pointsAwarded: SCORE_RULE_MAP.pr_review.basePoints,
      capReason: null,
    });
    expect(evaluated[2]).toMatchObject({
      userId: "user-b",
      sourceType: "event_attendance",
      pointsAwarded: SCORE_RULE_MAP.event_attendance.basePoints,
      capReason: null,
    });
  });

  it("deduplicates globally by (sourceType, sourceRef) so identity changes never double-count", () => {
    const firstRun = evaluateVerifiedActivityEvents([
      {
        userId: "user-a",
        sourceType: "merged_pr",
        sourceRef: "gh_pr:500",
        occurredAt: "2026-12-01T10:00:00Z",
      },
    ]);
    const existingKeys = new Set(firstRun.map((e) => `${e.sourceType}:${e.sourceRef}`));

    // Re-run after GitHub username transfer to user-b must NOT re-score gh_pr:500
    const secondRun = evaluateVerifiedActivityEvents(
      [
        {
          userId: "user-b",
          sourceType: "merged_pr",
          sourceRef: "gh_pr:500",
          occurredAt: "2026-12-01T10:00:00Z",
        },
        {
          userId: "user-b",
          sourceType: "merged_pr",
          sourceRef: "gh_pr:501",
          occurredAt: "2026-12-03T10:00:00Z",
        },
      ],
      existingKeys,
    );

    expect(secondRun).toHaveLength(1);
    expect(secondRun[0]?.sourceRef).toBe("gh_pr:501");
    expect(secondRun[0]?.userId).toBe("user-b");
  });

  it("enforces daily UTC category velocity caps transparently", () => {
    const candidates: ScoreActivityCandidate[] = [
      // 4 merged PRs on the same UTC day (cap is 3/day)
      ...[1, 2, 3, 4].map((num) => ({
        userId: "user-a",
        sourceType: "merged_pr" as const,
        sourceRef: `gh_pr:${num}`,
        occurredAt: `2026-12-04T0${num}:00:00Z`,
      })),
      // 5th merged PR on the next UTC day earns full points again
      {
        userId: "user-a",
        sourceType: "merged_pr",
        sourceRef: "gh_pr:5",
        occurredAt: "2026-12-05T01:00:00Z",
      },
    ];

    const evaluated = evaluateVerifiedActivityEvents(candidates);
    expect(evaluated.map((e) => e.pointsAwarded)).toEqual([30, 30, 30, 0, 30]);
    expect(evaluated[3]?.capReason).toBe("daily_category_cap");
    expect(evaluated[4]?.capReason).toBeNull();
  });

  it("excludes opted-out and private contributors from public rankings while preserving private totals", () => {
    const events = evaluateVerifiedActivityEvents([
      {
        userId: "opted-out-user",
        sourceType: "merged_pr",
        sourceRef: "gh_pr:10",
        occurredAt: "2026-12-01T10:00:00Z",
      },
      {
        userId: "opted-out-user",
        sourceType: "merged_pr",
        sourceRef: "gh_pr:11",
        occurredAt: "2026-12-01T11:00:00Z",
      },
      {
        userId: "public-user",
        sourceType: "merged_pr",
        sourceRef: "gh_pr:12",
        occurredAt: "2026-12-01T12:00:00Z",
      },
      {
        userId: "member-only-user",
        sourceType: "approved_contribution_request",
        sourceRef: "contrib_req:1",
        occurredAt: "2026-12-01T13:00:00Z",
      },
      {
        userId: "suspended-user",
        sourceType: "merged_pr",
        sourceRef: "gh_pr:13",
        occurredAt: "2026-12-01T14:00:00Z",
      },
    ]);

    const profiles: ContributorVisibilityProfile[] = [
      {
        userId: "opted-out-user",
        displayName: "Opted Out",
        accountStatus: "active",
        leaderboardVisible: false,
        profileVisibility: "public",
      },
      {
        userId: "public-user",
        displayName: "Public Dev",
        accountStatus: "active",
        leaderboardVisible: true,
        profileVisibility: "public",
      },
      {
        userId: "member-only-user",
        displayName: "Member Dev",
        accountStatus: "active",
        leaderboardVisible: true,
        profileVisibility: "members",
      },
      {
        userId: "suspended-user",
        displayName: "Suspended",
        accountStatus: "suspended",
        leaderboardVisible: true,
        profileVisibility: "public",
      },
    ];

    const entries = buildRankedLeaderboardEntries(events, profiles);
    expect(entries.find((e) => e.userId === "suspended-user")).toBeUndefined();

    const publicEntry = entries.find((e) => e.userId === "public-user");
    const memberEntry = entries.find((e) => e.userId === "member-only-user");
    const optedOutEntry = entries.find((e) => e.userId === "opted-out-user");

    expect(publicEntry).toMatchObject({
      rank: 1,
      isPubliclyRanked: true,
      entryVisibility: "public",
      totalPoints: 30,
    });
    expect(memberEntry).toMatchObject({
      rank: 2,
      isPubliclyRanked: true,
      entryVisibility: "members",
      totalPoints: 15,
    });
    expect(optedOutEntry).toMatchObject({
      rank: null,
      isPubliclyRanked: false,
      entryVisibility: "private",
      totalPoints: 60,
    });
  });

  it("formats UTC snapshot period keys consistently", () => {
    expect(formatUtcPeriodKeys(new Date("2026-03-01T00:15:00Z"))).toEqual({
      allTimeKey: "all-time",
      monthKey: "2026-03",
      yearKey: "2026",
    });
  });

  it("validates achievement definition, manual award, and revocation schemas", () => {
    const missingThreshold = achievementDefinitionFormSchema.safeParse({
      slug: "bad-auto",
      title: "Bad Auto",
      description: "Automated without threshold",
      category: "code",
      awardSource: "automated",
      criteriaSummary: "Must fail validation",
      ruleMetric: "merged_pr_count",
      ruleThreshold: null,
    });
    expect(missingThreshold.success).toBe(false);

    const validManual = achievementDefinitionFormSchema.safeParse({
      slug: "community-mentor",
      title: "Community Mentor",
      description: "Recognizes sustained peer mentorship.",
      category: "leadership",
      awardSource: "manual",
      criteriaSummary: "Awarded by club leadership for mentorship.",
    });
    expect(validManual.success).toBe(true);

    const nonHttpsEvidence = manualAchievementAwardSchema.safeParse({
      achievementId: "11111111-1111-4111-8111-111111111111",
      targetUserId: "22222222-2222-4222-8222-222222222222",
      description: "Mentored five contributors.",
      evidenceUrl: "http://insecure.example.com/pr/1",
      visibility: "public",
    });
    expect(nonHttpsEvidence.success).toBe(false);

    const malformedHttpsEvidence = manualAchievementAwardSchema.safeParse({
      achievementId: "11111111-1111-4111-8111-111111111111",
      targetUserId: "22222222-2222-4222-8222-222222222222",
      description: "Mentored five contributors.",
      evidenceUrl: "https://[",
      visibility: "public",
    });
    expect(malformedHttpsEvidence.success).toBe(false);

    const shortReason = revokeAchievementSchema.safeParse({
      awardId: "11111111-1111-4111-8111-111111111111",
      reason: "no",
    });
    expect(shortReason.success).toBe(false);
  });

  it("enforces daily category caps across incremental runs when prior counts are provided", () => {
    const existingDailyCounts = new Map<string, number>([["user-a:merged_pr:2026-12-04", 3]]);
    const evaluated = evaluateVerifiedActivityEvents(
      [
        {
          userId: "user-a",
          sourceType: "merged_pr",
          sourceRef: "gh_pr:99",
          occurredAt: "2026-12-04T20:00:00Z",
        },
      ],
      new Set(),
      existingDailyCounts,
    );
    expect(evaluated[0]).toMatchObject({
      pointsAwarded: 0,
      capReason: "daily_category_cap",
    });
  });
});
