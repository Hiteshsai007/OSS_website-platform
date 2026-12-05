import { z } from "zod";

export const PROJECT_PARTICIPATION_STATUSES = [
  "submitted",
  "under_review",
  "approved",
  "rejected",
  "withdrawn",
] as const;

export type ProjectParticipationStatus =
  (typeof PROJECT_PARTICIPATION_STATUSES)[number];

export const PROJECT_PARTICIPATION_ROLES = [
  "contributor",
  "maintainer",
] as const;

export type ProjectParticipationRole =
  (typeof PROJECT_PARTICIPATION_ROLES)[number];

export const PROJECT_PARTICIPATION_DECISIONS = [
  "under_review",
  "approved",
  "rejected",
] as const;

export type ProjectParticipationDecision =
  (typeof PROJECT_PARTICIPATION_DECISIONS)[number];

const HTTPS_URL_PATTERN = /^https:\/\/[^\s/]+(\/[^\s]*)?$/;

export function parseSkillsInput(raw: string): string[] {
  const seen = new Set<string>();
  const skills: string[] = [];
  for (const part of raw.split(",")) {
    const cleaned = part.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    skills.push(cleaned);
  }
  return skills;
}

export const submitProjectParticipationRequestSchema = z.object({
  projectId: z.string().uuid("Invalid project identifier."),
  desiredRole: z.enum(PROJECT_PARTICIPATION_ROLES).default("contributor"),
  motivation: z
    .string()
    .trim()
    .min(20, "Share at least 20 characters about why you want to join and how you can help.")
    .max(2000, "Motivation must be 2,000 characters or fewer."),
  skills: z
    .array(
      z
        .string()
        .trim()
        .min(1, "Skills cannot be blank.")
        .max(40, "Each skill must be 40 characters or fewer."),
    )
    .max(15, "List at most 15 skills.")
    .default([]),
  availability: z
    .string()
    .trim()
    .max(300, "Availability must be 300 characters or fewer.")
    .default(""),
  portfolioUrl: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((val) => {
      if (typeof val !== "string") return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine(
      (val) => val === null || (val.length <= 500 && HTTPS_URL_PATTERN.test(val)),
      "Portfolio URL must be a valid https:// link (up to 500 characters).",
    ),
});

export const withdrawProjectParticipationRequestSchema = z.object({
  requestId: z.string().uuid("Invalid participation request identifier."),
  expectedVersion: z.coerce.number().int().min(1, "Request version is required."),
  reason: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((val) => {
      if (typeof val !== "string") return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine(
      (val) => val === null || val.length <= 500,
      "Withdrawal note must be 500 characters or fewer.",
    ),
});

export const reviewProjectParticipationRequestSchema = z
  .object({
    requestId: z.string().uuid("Invalid participation request identifier."),
    decision: z.enum(PROJECT_PARTICIPATION_DECISIONS),
    expectedVersion: z.coerce.number().int().min(1, "Request version is required."),
    reviewNotes: z
      .union([z.string(), z.null(), z.undefined()])
      .transform((val) => {
        if (typeof val !== "string") return null;
        const trimmed = val.trim();
        return trimmed.length > 0 ? trimmed : null;
      })
      .refine(
        (val) => val === null || val.length <= 2000,
        "Review notes must be 2,000 characters or fewer.",
      ),
    assignedRole: z
      .union([z.enum(PROJECT_PARTICIPATION_ROLES), z.null(), z.undefined()])
      .transform((val) => val ?? null),
  })
  .superRefine((data, ctx) => {
    if (
      data.decision === "rejected" &&
      (!data.reviewNotes || data.reviewNotes.length < 5)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reviewNotes"],
        message: "Provide at least 5 characters of review feedback when rejecting a request.",
      });
    }
  });

export function participationStatusLabel(
  status: ProjectParticipationStatus,
): string {
  switch (status) {
    case "submitted":
      return "Submitted";
    case "under_review":
      return "Under review";
    case "approved":
      return "Approved";
    case "rejected":
      return "Rejected";
    case "withdrawn":
      return "Withdrawn";
  }
}

export function participationStatusTone(
  status: ProjectParticipationStatus,
): "neutral" | "accent" | "success" | "warning" | "danger" {
  switch (status) {
    case "submitted":
      return "accent";
    case "under_review":
      return "warning";
    case "approved":
      return "success";
    case "rejected":
      return "danger";
    case "withdrawn":
      return "neutral";
  }
}

export function participationRoleLabel(role: string): string {
  switch (role) {
    case "lead":
      return "Project lead";
    case "maintainer":
      return "Maintainer";
    default:
      return "Contributor";
  }
}
