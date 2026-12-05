import { redirect } from "next/navigation";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export async function requireProjectParticipationReviewer(projectId: string) {
  const supabase = await requireVerifiedUser();

  const { data: canReview, error: canReviewError } = await supabase.rpc(
    "can_review_project_participation",
    { p_project_id: projectId },
  );

  if (canReviewError) {
    throw canReviewError;
  }

  if (canReview) {
    const { data: canAssignMaintainer } = await supabase.rpc(
      "can_assign_project_maintainer_role",
      { p_project_id: projectId },
    );
    return {
      supabase,
      canAssignMaintainer: Boolean(canAssignMaintainer),
    };
  }

  // Check if user holds a reviewer role (lead/maintainer/projects.manage) without AAL2 MFA
  const { data: hasRole } = await supabase.rpc(
    "has_project_participation_review_role",
    { p_project_id: projectId },
  );

  if (hasRole) {
    const nextPath = `/dashboard/projects/${projectId}/requests`;
    redirect(`/dashboard/security/mfa?next=${encodeURIComponent(nextPath)}`);
  }

  redirect("/dashboard/projects");
}
