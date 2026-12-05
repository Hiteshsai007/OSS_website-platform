import { describe, expect, it } from "vitest";
import {
  communityAppealReviewSchema,
  communityAppealSubmitSchema,
  communityChannelSchema,
  communityModerationActionSchema,
  communityPostSchema,
  communityReportSchema,
  extractMentionUsernames,
} from "@/lib/validation/community";

const VALID_UUID = "11111111-1111-4111-8111-111111111111";

describe("community validation schemas", () => {
  it("validates channel creation payloads and rejects uppercase/invalid slugs", () => {
    const ok = communityChannelSchema.safeParse({
      slug: "linux-qa",
      title: "Linux Q&A",
      description: "Ask kernel and distro questions.",
      visibility: "public",
      channelKind: "qa",
      editWindowMinutes: 60,
      isLocked: false,
      isArchived: false,
      displayOrder: 2,
    });
    expect(ok.success).toBe(true);

    const bad = communityChannelSchema.safeParse({
      slug: "bad slug!",
      title: "Invalid",
      description: "",
      visibility: "members",
      channelKind: "discussion",
      editWindowMinutes: 30,
      isLocked: false,
      isArchived: false,
      displayOrder: 0,
    });
    expect(bad.success).toBe(false);

    const reserved = communityChannelSchema.safeParse({
      slug: "appeals",
      title: "Appeals Channel",
      description: "",
      visibility: "public",
      channelKind: "discussion",
      editWindowMinutes: 30,
      isLocked: false,
      isArchived: false,
      displayOrder: 0,
    });
    expect(reserved.success).toBe(false);
  });

  it("validates community posts and reports", () => {
    expect(
      communityPostSchema.safeParse({
        channelId: VALID_UUID,
        postType: "question",
        title: "How do I squash commits safely?",
        bodyMarkdown: "Looking for advice from @alex.",
      }).success,
    ).toBe(true);

    expect(
      communityReportSchema.safeParse({
        targetType: "post",
        targetId: VALID_UUID,
        category: "harassment",
        details: "Too short",
      }).success,
    ).toBe(false);

    expect(
      communityReportSchema.safeParse({
        targetType: "comment",
        targetId: VALID_UUID,
        category: "impersonation",
        details: "This account is impersonating an organizer and sharing fake links.",
      }).success,
    ).toBe(true);
  });

  it("enforces muteHours when actionType is mute_user", () => {
    const missingHours = communityModerationActionSchema.safeParse({
      targetType: "user",
      targetId: VALID_UUID,
      actionType: "mute_user",
      reason: "Repeated spam across channels",
      userNotice: "Your posting access is muted for 24 hours.",
    });
    expect(missingHours.success).toBe(false);

    const withHours = communityModerationActionSchema.safeParse({
      targetType: "user",
      targetId: VALID_UUID,
      actionType: "mute_user",
      reason: "Repeated spam across channels",
      userNotice: "Your posting access is muted for 24 hours.",
      muteHours: 24,
    });
    expect(withHours.success).toBe(true);
  });

  it("validates appeal submission and moderator review payloads", () => {
    expect(
      communityAppealSubmitSchema.safeParse({
        moderationActionId: VALID_UUID,
        appealStatement:
          "The linked benchmark was official upstream documentation, not misinformation.",
      }).success,
    ).toBe(true);

    expect(
      communityAppealReviewSchema.safeParse({
        appealId: VALID_UUID,
        decision: "overturned",
        reviewDecisionNotes: "Verified upstream docs link; restored post.",
      }).success,
    ).toBe(true);
  });
});

describe("extractMentionUsernames", () => {
  it("extracts unique lowercase usernames while ignoring email addresses", () => {
    const text =
      "Thanks @Alice and @bob_dev! Also check with @alice and contact help@example.com or (@charlie-1).";
    expect(extractMentionUsernames(text)).toEqual([
      "alice",
      "bob_dev",
      "charlie-1",
    ]);
  });

  it("caps extracted mentions at 15 unique handles", () => {
    const many = Array.from({ length: 20 }, (_, i) => `@user${i + 1}`).join(" ");
    expect(extractMentionUsernames(many)).toHaveLength(15);
  });
});
