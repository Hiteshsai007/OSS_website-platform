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

export const DEFAULT_RECRUITMENT_RUBRIC = [
  { dimension_key: "technical", label: "Technical knowledge", position: 1 },
  { dimension_key: "problem_solving", label: "Problem-solving", position: 2 },
  { dimension_key: "communication", label: "Communication", position: 3 },
  { dimension_key: "teamwork", label: "Teamwork", position: 4 },
  { dimension_key: "initiative", label: "Initiative and learning", position: 5 },
  { dimension_key: "availability", label: "Availability", position: 6 },
] as const;

export const recruitmentRubricDimensionSchema = z.object({
  dimension_key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: z.string().trim().min(1).max(120),
  position: z.number().int().min(1).max(20),
});

export const recruitmentRecommendations = [
  "strongly_recommended",
  "recommended",
  "neutral",
  "not_recommended",
] as const;

export const recruitmentRecommendationLabels: Record<
  (typeof recruitmentRecommendations)[number],
  string
> = {
  strongly_recommended: "Strongly recommended",
  recommended: "Recommended",
  neutral: "Neutral",
  not_recommended: "Not recommended",
};

export const recruitmentEvaluationInputSchema = z.object({
  scores: z
    .record(z.string(), z.coerce.number().int().min(1).max(5))
    .refine((scores) => Object.keys(scores).length > 0, {
      message: "Score every rubric dimension before submitting the evaluation.",
    }),
  recommendation: z.enum(recruitmentRecommendations).nullable().default(null),
  notes: z.string().trim().max(2000),
});

export const recruitmentFormFieldSchema = z.object({
  field_key: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{0,39}$/, "Question keys are lowercase identifiers."),
  label: z
    .string()
    .trim()
    .min(1, "Add a question label.")
    .max(120, "Question labels must be 120 characters or fewer."),
  field_type: z.enum(["text", "textarea"]),
  required: z.boolean(),
  position: z.number().int().min(1).max(20),
});

export type RecruitmentFormField = z.infer<typeof recruitmentFormFieldSchema>;

export const recruitmentCustomAnswersSchema = z.record(
  z.string(),
  z
    .string()
    .max(2000, "Custom application answers must be text within the allowed length."),
);
