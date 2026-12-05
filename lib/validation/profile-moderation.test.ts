import { describe, expect, it } from "vitest";
import { profileEditorSchema } from "@/lib/profile-schema";
import {
  parseEvidenceUrlsInput,
  profileAppealReviewSchema,
  profileAppealSubmitSchema,
  profileModerationActionSchema,
  profileReportSchema,
  profileReportStatusUpdateSchema,
} from "@/lib/validation/profile-moderation";

const VALID_UUID = "11111111-1111-4111-8111-111111111111";

describe("profile moderation validation schemas", () => {
  it("validates profile reports with https:// evidence links and rejects http:// or >5 links", () => {
    expect(
      profileReportSchema.safeParse({
        targetUserId: VALID_UUID,
        category: "impersonation",
        details: "Profile claims to be the club faculty coordinator without verification.",
        evidenceUrls: ["https://github.com/example/proof"],
      }).success,
    ).toBe(true);

    expect(
      profileReportSchema.safeParse({
        targetUserId: VALID_UUID,
        category: "misleading_information",
        details: "Insecure evidence link should fail validation.",
        evidenceUrls: ["http://insecure.example.com/proof"],
      }).success,
    ).toBe(false);

    expect(
      profileReportSchema.safeParse({
        targetUserId: VALID_UUID,
        category: "inappropriate_content",
        details: "Too many evidence URLs attached.",
        evidenceUrls: [
          "https://a.example.org/1",
          "https://a.example.org/2",
          "https://a.example.org/3",
          "https://a.example.org/4",
          "https://a.example.org/5",
          "https://a.example.org/6",
        ],
      }).success,
    ).toBe(false);
  });

  it("parses newline-separated evidence URLs cleanly", () => {
    expect(
      parseEvidenceUrlsInput(
        "  https://github.com/oss-club \n\n https://example.org/evidence  ",
      ),
    ).toEqual(["https://github.com/oss-club", "https://example.org/evidence"]);
  });

  it("enforces redactedFields requirements and duration bounds on profile moderation actions", () => {
    expect(
      profileModerationActionSchema.safeParse({
        targetUserId: VALID_UUID,
        actionType: "redact_fields",
        reason: "Unverified promotional link in bio.",
        userNotice: "Your bio and links have been redacted for 48 hours.",
        redactedFields: ["bio", "links"],
        durationHours: 48,
      }).success,
    ).toBe(true);

    expect(
      profileModerationActionSchema.safeParse({
        targetUserId: VALID_UUID,
        actionType: "redact_fields",
        reason: "Missing fields selection.",
        userNotice: "Your profile was moderated.",
        redactedFields: [],
      }).success,
    ).toBe(false);

    expect(
      profileModerationActionSchema.safeParse({
        targetUserId: VALID_UUID,
        actionType: "hide_profile",
        reason: "Excessive duration check.",
        userNotice: "Profile temporarily hidden.",
        durationHours: 5000,
      }).success,
    ).toBe(false);

    expect(
      profileModerationActionSchema.safeParse({
        targetUserId: VALID_UUID,
        actionType: "suppress_directory",
        reason: "Temporary directory suppression for off-topic promotional bio.",
        userNotice: "Your profile has been temporarily suppressed from the directory.",
        durationHours: 48,
      }).success,
    ).toBe(true);
  });

  it("requires resolution summaries when closing a profile report", () => {
    expect(
      profileReportStatusUpdateSchema.safeParse({
        reportId: VALID_UUID,
        status: "dismissed",
        resolutionSummary: "",
      }).success,
    ).toBe(false);

    expect(
      profileReportStatusUpdateSchema.safeParse({
        reportId: VALID_UUID,
        status: "resolved_action_taken",
        resolutionSummary: "Applied 72-hour members-only visibility limit.",
      }).success,
    ).toBe(true);
  });

  it("validates appeal submission, appeal review, and reserved public handles", () => {
    expect(
      profileAppealSubmitSchema.safeParse({
        moderationActionId: VALID_UUID,
        appealStatement: "Please review the attached GitHub ownership proof.",
      }).success,
    ).toBe(true);

    expect(
      profileAppealReviewSchema.safeParse({
        appealId: VALID_UUID,
        decision: "overturned",
        reviewNotes: "Verified contributor ownership; reversing restriction.",
      }).success,
    ).toBe(true);

    const reservedHandle = profileEditorSchema.safeParse({
      display_name: "Ada",
      username: "admin",
      bio: "",
      linkedin_url: "",
      portfolio_url: "",
      profile_visibility: "public",
      leaderboard_visible: true,
      skills: [],
    });
    expect(reservedHandle.success).toBe(false);
  });
});
