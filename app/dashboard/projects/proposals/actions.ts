"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  projectProposalDraftFormSchema,
  projectProposalSubmissionSchema,
} from "@/lib/project-proposal-schema";

export type ProjectProposalActionState = {
  error?: string;
};

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function lines(formData: FormData, key: string): string[] {
  return formString(formData, key)
    .split(/\r?\n/)
    .map((value) => value.trim())
    .filter(Boolean);
}

function list(formData: FormData, key: string): string[] {
  return formString(formData, key)
    .split(/[,\r\n]/)
    .map((value) => value.trim())
    .filter(Boolean);
}

function readForm(formData: FormData) {
  return {
    title: formString(formData, "title"),
    short_description: formString(formData, "short_description"),
    problem_statement: formString(formData, "problem_statement"),
    proposed_solution: formString(formData, "proposed_solution"),
    objectives: lines(formData, "objectives"),
    expected_outcomes: formString(formData, "expected_outcomes"),
    technologies: list(formData, "technologies"),
    domain: formString(formData, "domain"),
    timeline: formString(formData, "timeline"),
    milestones: lines(formData, "milestones"),
    required_skills: lines(formData, "required_skills"),
    proposed_team: lines(formData, "proposed_team"),
    repository_url: formString(formData, "repository_url"),
    supporting_documentation_url: formString(formData, "supporting_documentation_url"),
    visibility: formString(formData, "visibility"),
    proposed_project_lead: formString(formData, "proposed_project_lead"),
    submission_rationale: formString(formData, "submission_rationale"),
  };
}

function validationError(error: { issues: Array<{ message: string }> }): ProjectProposalActionState {
  return { error: error.issues[0]?.message ?? "Check the proposal details and try again." };
}

function databaseError(error: { code: string; message: string }): ProjectProposalActionState | null {
  if (error.code === "23514") {
    return { error: "Complete every required proposal field before submitting." };
  }
  if (error.code === "42501") {
    return { error: "Only your own draft proposals can be edited." };
  }
  return null;
}

async function saveProposal(
  proposalId: string | null,
  formData: FormData,
): Promise<ProjectProposalActionState> {
  const intent = formString(formData, "intent") === "submit" ? "submit" : "draft";
  const input = readForm(formData);
  const parsed = intent === "submit"
    ? projectProposalSubmissionSchema.safeParse(input)
    : projectProposalDraftFormSchema.safeParse(input);

  if (!parsed.success) {
    return validationError(parsed.error);
  }

  const supabase = await requireVerifiedUser();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) {
    throw userError;
  }
  if (!userData.user) {
    throw new Error("Verified user session was not available.");
  }

  const proposal = {
    ...parsed.data,
    domain: parsed.data.domain || "other",
    status: intent === "submit" ? "submitted" : "draft",
  };

  const result = proposalId
    ? await supabase
      .from("project_proposals")
      .update(proposal)
      .eq("id", proposalId)
      .eq("proposer_id", userData.user.id)
      .eq("status", "draft")
      .select("id")
      .maybeSingle()
    : await supabase
      .from("project_proposals")
      .insert({ ...proposal, proposer_id: userData.user.id })
      .select("id")
      .single();

  if (result.error) {
    const expectedError = databaseError(result.error);
    if (expectedError) return expectedError;
    throw new Error(`Unable to save project proposal: ${result.error.message}`);
  }
  if (!result.data) {
    return { error: "This proposal is no longer an editable draft." };
  }

  revalidatePath("/dashboard/projects/proposals");
  revalidatePath("/admin/projects/proposals");

  if (intent === "draft") {
    redirect(`/dashboard/projects/proposals/${result.data.id}?saved=draft`);
  }
  redirect(`/dashboard/projects/proposals/${result.data.id}?saved=submitted`);
}

export async function createProjectProposalAction(
  _previousState: ProjectProposalActionState,
  formData: FormData,
): Promise<ProjectProposalActionState> {
  return saveProposal(null, formData);
}

export async function updateProjectProposalAction(
  proposalId: string,
  _previousState: ProjectProposalActionState,
  formData: FormData,
): Promise<ProjectProposalActionState> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(proposalId)) {
    return { error: "Invalid proposal identifier." };
  }
  return saveProposal(proposalId, formData);
}
