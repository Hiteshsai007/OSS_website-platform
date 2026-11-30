"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireProjectManager } from "@/lib/auth/require-project-manager";

const reviewDecisionSchema = z.enum(["under_review", "approved", "rejected"]);
const reviewNotesSchema = z.string().trim().max(4000, "Reviewer notes must be 4,000 characters or fewer.");

export type ProposalReviewActionState = {
  error?: string;
};

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function reviewProjectProposalAction(
  proposalId: string,
  _previousState: ProposalReviewActionState,
  formData: FormData,
): Promise<ProposalReviewActionState> {
  if (!z.string().uuid().safeParse(proposalId).success) {
    return { error: "Invalid proposal identifier." };
  }

  const decision = reviewDecisionSchema.safeParse(formString(formData, "decision"));
  if (!decision.success) {
    return { error: "Choose a valid proposal review action." };
  }

  const parsedNotes = reviewNotesSchema.safeParse(formString(formData, "review_notes"));
  if (!parsedNotes.success) {
    return { error: parsedNotes.error.issues[0]?.message ?? "Check the reviewer notes and try again." };
  }
  const notes = parsedNotes.data;
  if (decision.data === "rejected" && !notes) {
    return { error: "Add review feedback before rejecting a proposal." };
  }

  const supabase = await requireProjectManager();
  const { data, error } = await supabase.rpc("review_project_proposal", {
    target_proposal_id: proposalId,
    decision: decision.data,
    decision_notes: notes || null,
  });

  if (error) {
    if (error.code === "42501") {
      return { error: "Project-management permission is required to review proposals." };
    }
    if (error.code === "22023") {
      return { error: error.message };
    }
    throw new Error(`Unable to review project proposal: ${error.message}`);
  }

  revalidatePath("/admin/projects/proposals");
  revalidatePath("/dashboard/projects/proposals");

  if (decision.data === "approved") {
    if (typeof data !== "string") {
      throw new Error("Proposal approval did not return the created project identifier.");
    }
    revalidatePath("/projects");
    revalidatePath("/admin/projects");
    redirect(`/admin/projects/${data}?saved=proposal`);
  }

  if (decision.data === "rejected") {
    redirect("/admin/projects/proposals?updated=rejected");
  }

  redirect(`/admin/projects/proposals/${proposalId}?updated=review`);
}
