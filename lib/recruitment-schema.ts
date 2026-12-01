import { z } from "zod";

const optionalHttpsUrlSchema = z.string().trim().max(2048).refine((value) => {
  if (!value) return true;

  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}, "Enter a valid HTTPS URL.");

const dateOnlySchema = z.string().refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(date.getTime())
    && date.toISOString().slice(0, 10) === value;
}, "Choose a valid date.");

export const recruitmentCycleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  opens_on: dateOnlySchema,
  closes_on: dateOnlySchema,
}).refine((cycle) => cycle.closes_on >= cycle.opens_on, {
  message: "The closing date must be on or after the opening date.",
  path: ["closes_on"],
});

export const recruitmentApplicationSchema = z.object({
  applicant_name: z.string().trim().min(2).max(120),
  applicant_type: z.enum(["svit_student", "external"]),
  student_id: z.string().trim().max(60),
  branch: z.string().trim().max(120),
  academic_year: z.string().trim().max(40),
  semester: z.string().trim().max(40),
  phone: z.string().trim().regex(/^\+?[0-9(). -]{7,30}$/, "Enter a valid phone number."),
  github_url: optionalHttpsUrlSchema,
  linkedin_url: optionalHttpsUrlSchema,
  skills: z.string().trim().min(1).max(2000),
  interests: z.string().trim().min(1).max(2000),
  projects: z.string().trim().min(1).max(4000),
  experience: z.string().trim().min(1).max(4000),
  reason_for_joining: z.string().trim().min(10).max(4000),
  intended_contribution: z.string().trim().min(10).max(4000),
  preferred_team: z.string().trim().min(1).max(120),
  availability: z.string().trim().min(1).max(2000),
}).superRefine((application, context) => {
  if (application.applicant_type !== "svit_student") return;

  for (const [field, label] of [
    ["student_id", "USN/student ID"],
    ["branch", "branch"],
    ["academic_year", "academic year"],
    ["semester", "semester"],
  ] as const) {
    if (!application[field]) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${label} is required for SVIT students.`,
        path: [field],
      });
    }
  }
});

export const recruitmentStatusSchema = z.enum([
  "submitted",
  "initial_screening",
  "shortlisted",
  "interview_scheduled",
  "interview_completed",
  "selected",
  "rejected",
]);

export const recruitmentEvaluationSchema = z.object({
  technical_score: z.coerce.number().int().min(1).max(5),
  problem_solving_score: z.coerce.number().int().min(1).max(5),
  communication_score: z.coerce.number().int().min(1).max(5),
  teamwork_score: z.coerce.number().int().min(1).max(5),
  initiative_score: z.coerce.number().int().min(1).max(5),
  availability_score: z.coerce.number().int().min(1).max(5),
  notes: z.string().trim().max(2000),
});
