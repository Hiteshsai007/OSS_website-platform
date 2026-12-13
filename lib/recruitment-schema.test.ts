import { describe, expect, it } from "vitest";
import {
  recruitmentApplicationSchema,
  recruitmentCycleSchema,
  recruitmentEvaluationInputSchema,
  recruitmentFormFieldSchema,
} from "./recruitment-schema";

const validApplication = {
  applicant_name: "Test Applicant",
  applicant_type: "svit_student",
  student_id: "1SV23CS001",
  branch: "Computer Science",
  academic_year: "Third year",
  semester: "Fifth semester",
  phone: "+91 98765 43210",
  github_url: "https://github.com/applicant",
  linkedin_url: "",
  skills: "TypeScript, React",
  interests: "Developer tooling",
  projects: "Built a small web application.",
  experience: "Contributed to a student project.",
  reason_for_joining: "I want to learn and contribute to open source.",
  intended_contribution: "I can help with frontend features and documentation.",
  preferred_team: "Web development",
  availability: "Weekday evenings",
};

describe("recruitmentApplicationSchema", () => {
  it("accepts a complete SVIT applicant profile", () => {
    expect(recruitmentApplicationSchema.safeParse(validApplication).success).toBe(true);
  });

  it("allows external applicants without SVIT-only fields", () => {
    const parsed = recruitmentApplicationSchema.safeParse({
      ...validApplication,
      applicant_type: "external",
      student_id: "",
      branch: "",
      academic_year: "",
      semester: "",
    });

    expect(parsed.success).toBe(true);
  });

  it("requires academic details for SVIT students and HTTPS for resume links", () => {
    expect(recruitmentApplicationSchema.safeParse({
      ...validApplication,
      student_id: "",
    }).success).toBe(false);
    expect(recruitmentApplicationSchema.safeParse({
      ...validApplication,
      github_url: "http://github.com/applicant",
    }).success).toBe(false);
  });
});

describe("recruitmentCycleSchema", () => {
  it("rejects a cycle whose closing date precedes its opening date", () => {
    expect(recruitmentCycleSchema.safeParse({
      name: "Winter intake",
      opens_on: "2026-12-10",
      closes_on: "2026-12-09",
    }).success).toBe(false);
  });
});

describe("recruitmentEvaluationInputSchema", () => {
  it("enforces rubric scores in the one-to-five range", () => {
    expect(recruitmentEvaluationInputSchema.safeParse({
      scores: { technical: "5", problem_solving: "4", teamwork: "3" },
      recommendation: "recommended",
      notes: "",
    }).success).toBe(true);
    expect(recruitmentEvaluationInputSchema.safeParse({
      scores: { technical: "6", problem_solving: "4" },
      notes: "",
    }).success).toBe(false);
  });

  it("rejects empty score sets and unsupported recommendations", () => {
    expect(recruitmentEvaluationInputSchema.safeParse({
      scores: {},
      notes: "",
    }).success).toBe(false);
    expect(recruitmentEvaluationInputSchema.safeParse({
      scores: { technical: 5 },
      recommendation: "maybe",
      notes: "",
    }).success).toBe(false);
    expect(recruitmentEvaluationInputSchema.safeParse({
      scores: { technical: 5 },
      notes: "",
    }).success).toBe(true);
  });
});

describe("recruitmentFormFieldSchema", () => {
  it("accepts configured questions with lowercase keys", () => {
    expect(recruitmentFormFieldSchema.safeParse({
      field_key: "portfolio_link",
      label: "Portfolio link",
      field_type: "text",
      required: false,
      position: 1,
    }).success).toBe(true);
  });

  it("rejects malformed keys and unsupported types", () => {
    expect(recruitmentFormFieldSchema.safeParse({
      field_key: "Portfolio Link!",
      label: "Portfolio link",
      field_type: "text",
      required: false,
      position: 1,
    }).success).toBe(false);
    expect(recruitmentFormFieldSchema.safeParse({
      field_key: "portfolio_link",
      label: "Portfolio link",
      field_type: "select",
      required: false,
      position: 1,
    }).success).toBe(false);
    expect(recruitmentFormFieldSchema.safeParse({
      field_key: "portfolio_link",
      label: "Portfolio link",
      field_type: "text",
      required: false,
      position: 21,
    }).success).toBe(false);
  });
});
