"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ContributionRequestStatus } from "@/lib/contribution-schema";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export type ContributionActionState = {
  error?: string;
};

const githubUsernameSchema = z.string()
  .trim()
  .min(1, "Enter your GitHub username.")
  .max(39, "GitHub usernames can be at most 39 characters.")
  .regex(/^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/, "Enter a valid GitHub username.");
const requestMessageSchema = z.string().trim().max(2000, "Request details must be 2,000 characters or fewer.");
const reviewNotesSchema = z.string().trim().max(4000, "Review notes must be 4,000 characters or fewer.");
const reviewDecisionSchema = z.enum(["under_review", "approved", "rejected", "expired"]);

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function validationError(error: { issues: Array<{ message: string }> }): ContributionActionState {
  return { error: error.issues[0]?.message ?? "Check the contribution request and try again." };
}

function getDatabaseError(
  error: { code: string; message: string },
  context: "submit" | "review" | "withdraw",
): ContributionActionState | null {
  if (error.code === "23505" && error.message.includes("contribution_requests_one_approval_per_issue_idx")) {
    return { error: "Another request for this issue has already been approved." };
  }
  if (error.code === "23505" && context === "submit") {
    return { error: "You already have an active request for this issue." };
  }
  if (error.code === "42501") {
    return {
      error: context === "submit"
        ? "Verify your email address and sign in before requesting an issue."
        : context === "withdraw"
          ? "Only you can withdraw your own contribution request."
          : "Only active project leads or maintainers with MFA can review this request.",
    };
  }
  if (error.code === "22023") {
    return { error: error.message };
  }
  return null;
}

function revalidateContributionRoutes() {
  revalidatePath("/contribute");
  revalidatePath("/dashboard/contributions");
  revalidatePath("/dashboard/contributions/review");
}

export async function submitContributionRequestAction(
  _previousState: ContributionActionState,
  formData: FormData,
): Promise<ContributionActionState> {
  const parsed = z.object({
    project_id: z.string().uuid("Choose a valid project."),
    github_item_id: z.coerce.number().safe().int().positive("Choose a valid issue."),
    github_username: githubUsernameSchema,
    request_message: requestMessageSchema,
  }).safeParse({
    project_id: formString(formData, "project_id"),
    github_item_id: formString(formData, "github_item_id"),
    github_username: formString(formData, "github_username"),
    request_message: formString(formData, "request_message"),
  });

  if (!parsed.success) {
    return validationError(parsed.error);
  }

  const supabase = await requireVerifiedUser();
  const { data, error } = await supabase.rpc("submit_contribution_request", {
    target_project_id: parsed.data.project_id,
    target_github_item_id: parsed.data.github_item_id,
    contributor_github_username: parsed.data.github_username,
    request_details: parsed.data.request_message,
  });

  if (error) {
    const expectedError = getDatabaseError(error, "submit");
    if (expectedError) return expectedError;
    throw new Error(`Unable to submit contribution request: ${error.message}`);
  }
  if (typeof data !== "string") {
    throw new Error("Contribution request submission did not return its identifier.");
  }

  revalidateContributionRoutes();
  redirect("/dashboard/contributions?updated=submitted");
}

async function transitionContributionRequest(
  requestId: string,
  status: ContributionRequestStatus,
  note: string | null,
  context: "review" | "withdraw",
): Promise<ContributionActionState> {
  if (!z.string().uuid().safeParse(requestId).success) {
    return { error: "Invalid contribution request identifier." };
  }

  const supabase = await requireVerifiedUser();
  const { error } = await supabase.rpc("transition_contribution_request", {
    target_request_id: requestId,
    requested_status: status,
    transition_note: note,
  });

  if (error) {
    const expectedError = getDatabaseError(error, context);
    if (expectedError) return expectedError;
    throw new Error(`Unable to update contribution request: ${error.message}`);
  }

  revalidateContributionRoutes();
  if (context === "withdraw") {
    redirect("/dashboard/contributions?updated=withdrawn");
  }
  redirect(`/dashboard/contributions/review?updated=${status}`);
}

export async function reviewContributionRequestAction(
  requestId: string,
  _previousState: ContributionActionState,
  formData: FormData,
): Promise<ContributionActionState> {
  const decision = reviewDecisionSchema.safeParse(formString(formData, "decision"));
  if (!decision.success) {
    return { error: "Choose a valid contribution-request action." };
  }

  const notes = reviewNotesSchema.safeParse(formString(formData, "review_notes"));
  if (!notes.success) {
    return validationError(notes.error);
  }

  return transitionContributionRequest(requestId, decision.data, notes.data || null, "review");
}

export async function withdrawContributionRequestAction(
  requestId: string,
  _previousState: ContributionActionState,
  _formData: FormData,
): Promise<ContributionActionState> {
  void _previousState;
  void _formData;
  return transitionContributionRequest(requestId, "withdrawn", null, "withdraw");
}
