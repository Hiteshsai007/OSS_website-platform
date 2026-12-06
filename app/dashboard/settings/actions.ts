"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { notificationCategorySchema } from "@/lib/notification-schema";

const preferenceSchema = z.object({
  category: notificationCategorySchema,
  email_enabled: z.boolean(),
  in_app_enabled: z.boolean(),
}).refine(
  (preference) => preference.category !== "security" || (preference.email_enabled && preference.in_app_enabled),
  "Security notifications must remain enabled.",
);

export async function updateNotificationPreferenceAction(formData: FormData) {
  const parsed = preferenceSchema.safeParse({
    category: formData.get("category"),
    email_enabled: formData.get("email_enabled") === "on",
    in_app_enabled: formData.get("in_app_enabled") === "on",
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "The notification preference is invalid.");
  }

  const supabase = await requireVerifiedUser();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) {
    throw userError;
  }
  if (!userData.user) {
    throw new Error("The authenticated user could not be loaded.");
  }

  const { error } = await supabase
    .from("notification_preferences")
    .update({
      email_enabled: parsed.data.email_enabled,
      in_app_enabled: parsed.data.in_app_enabled,
    })
    .eq("user_id", userData.user.id)
    .eq("category", parsed.data.category);

  if (error) {
    throw new Error(`Unable to update notification preferences: ${error.message}`);
  }

  revalidatePath("/dashboard/settings");
  redirect(`/dashboard/settings?saved=${parsed.data.category}`);
}

export async function updateOutreachConsentAction(formData: FormData) {
  const supabase = await requireVerifiedUser();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!userData.user) throw new Error("The authenticated user could not be loaded.");

  const { error } = await supabase.from("notification_outreach_consent").upsert({
    user_id: userData.user.id,
    public_events: formData.get("public_events") === "on",
    public_announcements: formData.get("public_announcements") === "on",
    membership_opportunities: formData.get("membership_opportunities") === "on",
  });
  if (error) throw new Error(`Unable to update outreach preferences: ${error.message}`);
  revalidatePath("/dashboard/settings");
  redirect("/dashboard/settings?outreach=saved");
}
