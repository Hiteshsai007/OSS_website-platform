import { describe, expect, it } from "vitest";
import {
  parseSkillsInput,
  participationRoleLabel,
  participationStatusLabel,
  participationStatusTone,
  reviewProjectParticipationRequestSchema,
  submitProjectParticipationRequestSchema,
  withdrawProjectParticipationRequestSchema,
} from "./project-participation";

const PROJECT_ID = "78100000-0000-4000-8000-000000000001";
const REQUEST_ID = "78200000-0000-4000-8000-000000000001";

describe("project participation validation", () => {
  it("parses and deduplicates comma-separated skills case-insensitively", () => {
    expect(
      parseSkillsInput(" TypeScript, postgresql , typescript, , React "),
    ).toEqual(["TypeScript", "postgresql", "React"]);
  });

  it("accepts a valid participation submission payload", () => {
    const parsed = submitProjectParticipationRequestSchema.safeParse({
      projectId: PROJECT_ID,
      desiredRole: "contributor",
      motivation:
        "I have experience with Next.js and PostgreSQL and want to help build tests.",
      skills: ["TypeScript", "PostgreSQL"],
      availability: "5 hours/week",
      portfolioUrl: "https://github.com/example-dev",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.portfolioUrl).toBe("https://github.com/example-dev");
    }
  });

  it("rejects short motivation and non-https portfolio links", () => {
    const shortRes = submitProjectParticipationRequestSchema.safeParse({
      projectId: PROJECT_ID,
      desiredRole: "contributor",
      motivation: "Too short",
      skills: [],
      availability: "",
      portfolioUrl: "",
    });
    expect(shortRes.success).toBe(false);

    const jsUrlRes = submitProjectParticipationRequestSchema.safeParse({
      projectId: PROJECT_ID,
      desiredRole: "contributor",
      motivation:
        "This motivation is well over twenty characters long for testing.",
      skills: [],
      availability: "",
      portfolioUrl: "javascript:alert(1)",
    });
    expect(jsUrlRes.success).toBe(false);

    const httpUrlRes = submitProjectParticipationRequestSchema.safeParse({
      projectId: PROJECT_ID,
      desiredRole: "contributor",
      motivation:
        "This motivation is well over twenty characters long for testing.",
      skills: [],
      availability: "",
      portfolioUrl: "http://example.com",
    });
    expect(httpUrlRes.success).toBe(false);
  });

  it("validates withdrawal payload with optimistic version", () => {
    expect(
      withdrawProjectParticipationRequestSchema.safeParse({
        requestId: REQUEST_ID,
        expectedVersion: 1,
        reason: "Schedule changed",
      }).success,
    ).toBe(true);

    expect(
      withdrawProjectParticipationRequestSchema.safeParse({
        requestId: REQUEST_ID,
        expectedVersion: 0,
      }).success,
    ).toBe(false);
  });

  it("enforces mandatory feedback on rejection but allows optional notes on approval", () => {
    const rejectMissingNotes = reviewProjectParticipationRequestSchema.safeParse({
      requestId: REQUEST_ID,
      decision: "rejected",
      expectedVersion: 1,
      reviewNotes: "  no  ",
      assignedRole: null,
    });
    expect(rejectMissingNotes.success).toBe(false);

    const rejectWithNotes = reviewProjectParticipationRequestSchema.safeParse({
      requestId: REQUEST_ID,
      decision: "rejected",
      expectedVersion: 1,
      reviewNotes: "Please complete a starter issue first.",
      assignedRole: null,
    });
    expect(rejectWithNotes.success).toBe(true);

    const approveNoNotes = reviewProjectParticipationRequestSchema.safeParse({
      requestId: REQUEST_ID,
      decision: "approved",
      expectedVersion: 2,
      reviewNotes: "",
      assignedRole: "maintainer",
    });
    expect(approveNoNotes.success).toBe(true);
    if (approveNoNotes.success) {
      expect(approveNoNotes.data.reviewNotes).toBeNull();
      expect(approveNoNotes.data.assignedRole).toBe("maintainer");
    }
  });

  it("maps status labels, tones, and role labels", () => {
    expect(participationStatusLabel("under_review")).toBe("Under review");
    expect(participationStatusTone("approved")).toBe("success");
    expect(participationStatusTone("rejected")).toBe("danger");
    expect(participationRoleLabel("lead")).toBe("Project lead");
    expect(participationRoleLabel("maintainer")).toBe("Maintainer");
    expect(participationRoleLabel("contributor")).toBe("Contributor");
  });
});
