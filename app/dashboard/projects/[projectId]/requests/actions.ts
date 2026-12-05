"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  reviewProjectParticipationRequestSchema,
  type ProjectParticipationDecision,
  type ProjectParticipationRole,
} from "@/lib/validation/project-participation";

const projectIdSchema = z.string().uuid("Invalid project identifier.");

export interface ReviewActionResult {
  status: "success" | "error";
  message: string;
}

export async function reviewProjectParticipationRequestAction(input: {
  projectId: string;
  projectSlug?: string;
  requestId: string;
  decision: ProjectParticipationDecision;
  expectedVersion: number;
  reviewNotes?: string | null;
  assignedRole?: ProjectParticipationRole | null;
}): Promise<ReviewActionResult> {
  const validProjectId = projectIdSchema.safeParse(input.projectId);
  if (!validProjectId.success) {
    return {
      status: "error",
      message: "Invalid project identifier.",
    };
  }

  const parsed = reviewProjectParticipationRequestSchema.safeParse({
    requestId: input.requestId,
    decision: input.decision,
    expectedVersion: input.expectedVersion,
    reviewNotes: input.reviewNotes ?? null,
    assignedRole: input.assignedRole ?? null,
  });

  if (!parsed.success) {
    return {
      status: "error",
      message:
        parsed.error.issues[0]?.message ?? "Check review details and try again.",
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      status: "error",
      message: "Supabase is not configured in this environment.",
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return {
      status: "error",
      message: "Sign in to review participation requests.",
    };
  }

  const { error } = await supabase.rpc("review_project_participation_request", {
    p_request_id: parsed.data.requestId,
    p_decision: parsed.data.decision,
    p_expected_version: parsed.data.expectedVersion,
    p_review_notes: parsed.data.reviewNotes,
    p_assigned_role: parsed.data.assignedRole,
  });

  if (error) {
    if (error.code === "40001") {
      return {
        status: "error",
        message:
          "This request was updated by someone else. Refresh the queue and try again.",
      };
    }
    if (error.code === "42501") {
      return {
        status: "error",
        message:
          error.message ||
          "MFA-verified reviewer permissions are required for this decision.",
      };
    }
    return {
      status: "error",
      message: error.message || "Unable to save participation decision.",
    };
  }

  revalidatePath(`/dashboard/projects/${input.projectId}/requests`);
  revalidatePath("/dashboard/projects");
  revalidatePath(`/admin/projects/${input.projectId}`);
  revalidatePath(`/admin/projects/${input.projectId}/members`);
  if (input.projectSlug) {
    revalidatePath(`/projects/${input.projectSlug}`);
  }

  const label =
    parsed.data.decision === "approved"
      ? "Participation request approved and contributor added to the project team."
      : parsed.data.decision === "rejected"
        ? "Participation request rejected with feedback sent to the applicant."
        : "Participation request marked under review.";

  return {
    status: "success",
    message: label,
  };
}
