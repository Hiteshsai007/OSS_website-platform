"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";

const notificationIdSchema = z.string().uuid();

export async function markNotificationReadAction(formData: FormData) {
  const parsedId = notificationIdSchema.safeParse(formData.get("notification_id"));
  if (!parsedId.success) {
    throw new Error("The notification identifier is invalid.");
  }

  const supabase = await requireVerifiedUser();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", parsedId.data)
    .is("read_at", null);

  if (error) {
    throw new Error(`Unable to mark the notification as read: ${error.message}`);
  }

  revalidatePath("/dashboard/notifications");
  revalidatePath("/dashboard");
}

export async function markAllNotificationsReadAction() {
  const supabase = await requireVerifiedUser();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null);

  if (error) {
    throw new Error(`Unable to mark notifications as read: ${error.message}`);
  }

  revalidatePath("/dashboard/notifications");
  revalidatePath("/dashboard");
}
