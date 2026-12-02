import { type NextRequest } from "next/server";
import { getVerifiedAccountContext } from "@/lib/auth/account-guard";
import { parseJsonBody } from "@/lib/auth/route-helpers";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { profileEditorSchema } from "@/lib/profile-schema";

const PROTECTED_PROFILE_FIELDS = new Set([
  "id",
  "account_status",
  "student_verified",
  "student_verified_at",
  "github_verified_at",
  "role",
  "roles",
  "permissions",
  "created_at",
]);

export async function GET() {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const { data, error } = await guard.supabase
    .from("profiles")
    .select(
      "display_name, username, avatar_url, bio, linkedin_url, portfolio_url, profile_visibility, leaderboard_visible, skills, account_status, student_verified, student_verified_at, github_verified_at",
    )
    .eq("id", guard.user.id)
    .single();

  if (error || !data) {
    return apiError("PROFILE_NOT_FOUND", "Profile record could not be loaded.", 404);
  }

  return apiSuccess({ profile: data });
}

export async function PATCH(request: NextRequest) {
  const guard = await getVerifiedAccountContext();
  if (!guard.ok) {
    return apiError(guard.code, guard.message, guard.status);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  if (parsedBody.body && typeof parsedBody.body === "object" && !Array.isArray(parsedBody.body)) {
    const forbiddenKey = Object.keys(parsedBody.body).find((key) =>
      PROTECTED_PROFILE_FIELDS.has(key),
    );
    if (forbiddenKey) {
      return apiError(
        "FORBIDDEN_FIELD",
        `Field '${forbiddenKey}' cannot be modified from user profile settings.`,
        403,
      );
    }
  }

  const validated = profileEditorSchema.safeParse(parsedBody.body);
  if (!validated.success) {
    return apiError(
      "VALIDATION_ERROR",
      validated.error.issues[0]?.message ?? "Check your profile details.",
      400,
    );
  }

  const updates = {
    display_name: validated.data.display_name,
    bio: validated.data.bio,
    linkedin_url: validated.data.linkedin_url,
    portfolio_url: validated.data.portfolio_url,
    profile_visibility: validated.data.profile_visibility,
    leaderboard_visible: validated.data.leaderboard_visible,
    skills: validated.data.skills,
    ...(validated.data.username !== undefined ? { username: validated.data.username } : {}),
    ...(validated.data.avatar_url !== undefined ? { avatar_url: validated.data.avatar_url } : {}),
  };

  const { data, error } = await guard.supabase
    .from("profiles")
    .update(updates)
    .eq("id", guard.user.id)
    .select(
      "display_name, username, avatar_url, bio, linkedin_url, portfolio_url, profile_visibility, leaderboard_visible, skills, account_status, student_verified, student_verified_at, github_verified_at",
    )
    .single();

  if (error) {
    if (error.code === "23505") {
      return apiError("USERNAME_TAKEN", "That username is already in use.", 409);
    }
    if (error.code === "23514") {
      return apiError(
        "VALIDATION_ERROR",
        "Check your profile details and username format.",
        400,
      );
    }
    console.error("Profile update failed", { userId: guard.user.id, code: error.code });
    return apiError("PROFILE_UPDATE_FAILED", "Could not update your profile.", 400);
  }

  return apiSuccess({ profile: data });
}
