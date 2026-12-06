"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  recruitmentCycleSchema,
  recruitmentEvaluationSchema,
  recruitmentStatusSchema,
} from "@/lib/recruitment-schema";
import {
  requireRecruitmentDecisionMaker,
  requireRecruitmentManager,
} from "@/lib/auth/require-recruitment-manager";

export type RecruitmentAdminActionState = {
  error?: string;
  success?: string;
};

const uuidSchema = z.string().uuid();

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function expectedRpcError(error: { code: string; message: string }): string | null {
  if (error.code === "42501" || error.code === "22023") {
    return error.message;
  }
  return null;
}

export async function createRecruitmentCycleAction(
  _previousState: RecruitmentAdminActionState,
  formData: FormData,
): Promise<RecruitmentAdminActionState> {
  const parsed = recruitmentCycleSchema.safeParse({
    name: formString(formData, "name"),
    opens_on: formString(formData, "opens_on"),
    closes_on: formString(formData, "closes_on"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the recruitment cycle details." };
  }

  const supabase = await requireRecruitmentManager();
  const { data, error } = await supabase.rpc("create_recruitment_cycle", {
    target_name: parsed.data.name,
    target_opens_on: parsed.data.opens_on,
    target_closes_on: parsed.data.closes_on,
  });
  if (error) {
    const expectedError = expectedRpcError(error);
    if (expectedError) return { error: expectedError };
    throw new Error(`Unable to create recruitment cycle: ${error.message}`);
  }
  if (typeof data !== "string" || !uuidSchema.safeParse(data).success) {
    throw new Error("Recruitment cycle creation did not return a cycle identifier.");
  }

  revalidatePath("/admin/recruitment");
  revalidatePath("/recruitment");
  return { success: "Recruitment cycle created." };
}

export async function setRecruitmentCycleStatusAction(
  cycleId: string,
  _previousState: RecruitmentAdminActionState,
  formData: FormData,
): Promise<RecruitmentAdminActionState> {
  if (!uuidSchema.safeParse(cycleId).success) {
    return { error: "Invalid recruitment cycle." };
  }
  const status = z.enum(["open", "closed"]).safeParse(formString(formData, "status"));
  if (!status.success) {
    return { error: "Choose whether to open or close the cycle." };
  }

  const supabase = await requireRecruitmentManager();
  const { data, error } = await supabase.rpc("set_recruitment_cycle_status", {
    target_cycle_id: cycleId,
    target_status: status.data,
  });
  if (error) {
    const expectedError = expectedRpcError(error);
    if (expectedError) return { error: expectedError };
    throw new Error(`Unable to update recruitment cycle: ${error.message}`);
  }
  if (data !== true) {
    throw new Error("Recruitment cycle status was not updated.");
  }

  revalidatePath("/admin/recruitment");
  revalidatePath("/recruitment");
  return { success: `Recruitment cycle ${status.data}.` };
}

export async function assignRecruitmentReviewerAction(
  applicationId: string,
  _previousState: RecruitmentAdminActionState,
  formData: FormData,
): Promise<RecruitmentAdminActionState> {
  if (!uuidSchema.safeParse(applicationId).success) {
    return { error: "Invalid recruitment application." };
  }
  const reviewerId = formString(formData, "reviewer_id");
  if (reviewerId && !uuidSchema.safeParse(reviewerId).success) {
    return { error: "Choose a valid reviewer." };
  }
  const note = z.string().trim().max(2000).safeParse(formString(formData, "note"));
  if (!note.success) {
    return { error: "Assignment notes must be 2,000 characters or fewer." };
  }

  const supabase = await requireRecruitmentManager();
  const { data, error } = await supabase.rpc("assign_recruitment_reviewer", {
    target_application_id: applicationId,
    target_reviewer_id: reviewerId || null,
    target_note: note.data,
  });
  if (error) {
    const expectedError = expectedRpcError(error);
    if (expectedError) return { error: expectedError };
    throw new Error(`Unable to assign recruitment reviewer: ${error.message}`);
  }
  if (data !== true) {
    throw new Error("Recruitment reviewer assignment was not saved.");
  }

  revalidatePath("/admin/recruitment");
  revalidatePath("/dashboard/notifications");
  return { success: "Reviewer assignment saved." };
}

export async function submitRecruitmentEvaluationAction(
  applicationId: string,
  _previousState: RecruitmentAdminActionState,
  formData: FormData,
): Promise<RecruitmentAdminActionState> {
  if (!uuidSchema.safeParse(applicationId).success) {
    return { error: "Invalid recruitment application." };
  }
  const parsed = recruitmentEvaluationSchema.safeParse({
    technical_score: formString(formData, "technical_score"),
    problem_solving_score: formString(formData, "problem_solving_score"),
    communication_score: formString(formData, "communication_score"),
    teamwork_score: formString(formData, "teamwork_score"),
    initiative_score: formString(formData, "initiative_score"),
    availability_score: formString(formData, "availability_score"),
    notes: formString(formData, "notes"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Enter a valid evaluation." };
  }

  const supabase = await requireRecruitmentManager();
  const { data, error } = await supabase.rpc("submit_recruitment_evaluation", {
    target_application_id: applicationId,
    target_technical_score: parsed.data.technical_score,
    target_problem_solving_score: parsed.data.problem_solving_score,
    target_communication_score: parsed.data.communication_score,
    target_teamwork_score: parsed.data.teamwork_score,
    target_initiative_score: parsed.data.initiative_score,
    target_availability_score: parsed.data.availability_score,
    target_notes: parsed.data.notes,
  });
  if (error) {
    const expectedError = expectedRpcError(error);
    if (expectedError) return { error: expectedError };
    throw new Error(`Unable to submit recruitment evaluation: ${error.message}`);
  }
  if (data !== true) {
    throw new Error("Recruitment evaluation was not saved.");
  }

  revalidatePath("/admin/recruitment");
  return { success: "Evaluation saved." };
}

export async function reviewRecruitmentApplicationAction(
  applicationId: string,
  _previousState: RecruitmentAdminActionState,
  formData: FormData,
): Promise<RecruitmentAdminActionState> {
  if (!uuidSchema.safeParse(applicationId).success) {
    return { error: "Invalid recruitment application." };
  }
  const status = recruitmentStatusSchema.safeParse(formString(formData, "status"));
  if (!status.success || status.data === "submitted") {
    return { error: "Choose a valid next recruitment status." };
  }
  const note = z.string().trim().max(2000).safeParse(formString(formData, "note"));
  if (!note.success) {
    return { error: "Review notes must be 2,000 characters or fewer." };
  }

  let interviewAt: string | null = null;
  let interviewDetails: string | null = null;
  if (status.data === "interview_scheduled") {
    const localDateTime = formString(formData, "interview_at");
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localDateTime)) {
      return { error: "Enter the interview time in UTC." };
    }
    const parsedDateTime = new Date(`${localDateTime}:00Z`);
    if (
      Number.isNaN(parsedDateTime.getTime())
      || parsedDateTime.toISOString().slice(0, 16) !== localDateTime
      || parsedDateTime.getTime() <= Date.now()
    ) {
      return { error: "Interview time must be in the future." };
    }
    interviewAt = parsedDateTime.toISOString();

    const parsedDetails = z.string().trim().min(1).max(2000).safeParse(
      formString(formData, "interview_details"),
    );
    if (!parsedDetails.success) {
      return { error: "Provide interview details of 1 to 2,000 characters." };
    }
    interviewDetails = parsedDetails.data;
  }

  const isFinalDecision = status.data === "selected" || status.data === "rejected";
  const supabase = isFinalDecision
    ? await requireRecruitmentDecisionMaker()
    : await requireRecruitmentManager();
  const expiration = formString(formData, "membership_expiration_date");
  if (status.data === "selected") {
    const date = new Date(`${expiration}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiration) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== expiration) {
      return { error: "Choose a valid membership expiration date." };
    }
  }
  const { data, error } = status.data === "selected"
    ? await supabase.rpc("approve_recruitment_membership", {
      target_application_id: applicationId,
      target_expiration_date: expiration,
      target_note: note.data,
    })
    : await supabase.rpc("review_recruitment_application", {
      target_application_id: applicationId,
      target_status: status.data,
      target_interview_at: interviewAt,
      target_interview_details: interviewDetails,
      target_note: note.data,
    });
  if (error) {
    const expectedError = expectedRpcError(error);
    if (expectedError) return { error: expectedError };
    throw new Error(`Unable to update recruitment application: ${error.message}`);
  }
  if (data !== true) {
    throw new Error("Recruitment application status was not updated.");
  }

  revalidatePath("/admin/recruitment");
  revalidatePath("/recruitment");
  revalidatePath("/dashboard/notifications");
  revalidatePath("/dashboard/membership");
  return { success: "Application status updated." };
}

export async function permitMembershipReapplicationAction(applicationId: string, _previousState: RecruitmentAdminActionState): Promise<RecruitmentAdminActionState> {
  void _previousState;
  if (!uuidSchema.safeParse(applicationId).success) return { error: "Invalid recruitment application." };
  const supabase = await requireRecruitmentDecisionMaker();
  const { data, error } = await supabase.rpc("allow_membership_reapplication", { target_application_id: applicationId });
  if (error) {
    const expected = expectedRpcError(error);
    if (expected) return { error: expected };
    throw new Error(`Unable to permit reapplication: ${error.message}`);
  }
  if (data !== true) throw new Error("Reapplication permission was not saved.");
  revalidatePath("/admin/recruitment");
  revalidatePath("/recruitment");
  return { success: "The applicant may submit one new application." };
}
