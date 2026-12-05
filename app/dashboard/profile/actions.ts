"use server";

import { revalidatePath } from "next/cache";
import { profileEditorSchema } from "@/lib/profile-schema";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

export type ProfileActionState = {
  error?: string;
  success?: string;
};

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function updateProfileAction(
  _previousState: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const parsedProfile = profileEditorSchema.safeParse({
    display_name: formString(formData, "display_name"),
    username: formString(formData, "username"),
    bio: formString(formData, "bio"),
    linkedin_url: formString(formData, "linkedin_url"),
    portfolio_url: formString(formData, "portfolio_url"),
    profile_visibility: formString(formData, "profile_visibility"),
    leaderboard_visible: formData.get("leaderboard_visible") === "on",
    skills: formString(formData, "skills")
      .split(/\r?\n/)
      .map((skill) => skill.trim())
      .filter(Boolean),
  });

  if (!parsedProfile.success) {
    return {
      error: parsedProfile.error.issues[0]?.message ?? "Check your profile details and try again.",
    };
  }

  const supabase = await requireVerifiedUser();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) {
    throw userError;
  }
  if (!userData.user) {
    throw new Error("The authenticated user could not be loaded.");
  }

  const { error: updateError } = await supabase
    .from("profiles")
    .update(parsedProfile.data)
    .eq("id", userData.user.id);

  if (updateError) {
    if (updateError.code === "23505") {
      return { error: "That public handle is already in use. Choose another handle." };
    }
    if (updateError.code === "42501") {
      return { error: updateError.message };
    }
    throw new Error(`Unable to update your profile: ${updateError.message}`);
  }

  revalidatePath("/dashboard/profile");
  revalidatePath("/leaderboard");
  revalidatePath(`/contributors/${userData.user.id}`);
  if (parsedProfile.data.username) {
    revalidatePath(`/contributors/${parsedProfile.data.username}`);
  }
  return { success: "Profile saved." };
}
