"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  parseSkillsInput,
  submitProjectParticipationRequestSchema,
  withdrawProjectParticipationRequestSchema,
} from "@/lib/validation/project-participation";

export interface ParticipationActionResult {
  status: "idle" | "success" | "error";
  message?: string;
  requestId?: string;
}

function mapParticipationRpcError(error: {
  code?: string;
  message?: string;
}): string {
  switch (error.code) {
    case "42501":
      return error.message || "You are not authorized to perform this action.";
    case "23505":
      return (
        error.message ||
        "You already have an active membership or open participation request for this project."
      );
    case "40001":
      return "This request was updated elsewhere. Refresh and try again.";
    case "P0002":
      return "This project is not currently accepting participation requests.";
    case "22023":
      return error.message || "Please check your submission details and try again.";
    default:
      return error.message || "Unable to process your participation request.";
  }
}

export async function submitProjectParticipationRequestAction(
  _prevState: ParticipationActionResult,
  formData: FormData,
): Promise<ParticipationActionResult> {
  const rawSkills = String(formData.get("skills") ?? "");
  const slug = String(formData.get("projectSlug") ?? "").trim();

  const parsed = submitProjectParticipationRequestSchema.safeParse({
    projectId: formData.get("projectId"),
    desiredRole: formData.get("desiredRole") || "contributor",
    motivation: formData.get("motivation") ?? "",
    skills: parseSkillsInput(rawSkills),
    availability: formData.get("availability") ?? "",
    portfolioUrl: formData.get("portfolioUrl") ?? "",
  });

  if (!parsed.success) {
    return {
      status: "error",
      message:
        parsed.error.issues[0]?.message ??
        "Check your participation request details.",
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
      message: "Sign in to submit a project participation request.",
    };
  }
  if (!user.email_confirmed_at) {
    return {
      status: "error",
      message: "Verify your email address before requesting to join a project.",
    };
  }

  const { data, error } = await supabase.rpc(
    "submit_project_participation_request",
    {
      p_project_id: parsed.data.projectId,
      p_desired_role: parsed.data.desiredRole,
      p_motivation: parsed.data.motivation,
      p_skills: parsed.data.skills,
      p_availability: parsed.data.availability,
      p_portfolio_url: parsed.data.portfolioUrl,
    },
  );

  if (error) {
    return {
      status: "error",
      message: mapParticipationRpcError(error),
    };
  }

  if (slug) {
    revalidatePath(`/projects/${slug}`);
  }
  revalidatePath("/dashboard/projects");
  revalidatePath(`/dashboard/projects/${parsed.data.projectId}/requests`);

  return {
    status: "success",
    requestId: typeof data === "string" ? data : undefined,
    message:
      "Participation request submitted. Project maintainers have been notified.",
  };
}

export async function withdrawProjectParticipationRequestAction(input: {
  requestId: string;
  expectedVersion: number;
  projectId?: string;
  projectSlug?: string;
  reason?: string | null;
}): Promise<ParticipationActionResult> {
  const parsed = withdrawProjectParticipationRequestSchema.safeParse({
    requestId: input.requestId,
    expectedVersion: input.expectedVersion,
    reason: input.reason ?? null,
  });

  if (!parsed.success) {
    return {
      status: "error",
      message:
        parsed.error.issues[0]?.message ?? "Invalid withdrawal request.",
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
      message: "Sign in to manage your participation requests.",
    };
  }

  const { error } = await supabase.rpc(
    "withdraw_project_participation_request",
    {
      p_request_id: parsed.data.requestId,
      p_expected_version: parsed.data.expectedVersion,
      p_reason: parsed.data.reason,
    },
  );

  if (error) {
    return {
      status: "error",
      message: mapParticipationRpcError(error),
    };
  }

  if (input.projectSlug) {
    revalidatePath(`/projects/${input.projectSlug}`);
  }
  if (input.projectId) {
    revalidatePath(`/dashboard/projects/${input.projectId}/requests`);
  }
  revalidatePath("/dashboard/projects");

  return {
    status: "success",
    message: "Participation request withdrawn.",
  };
}
